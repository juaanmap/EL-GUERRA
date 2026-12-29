// src/stores/StockStore.js
import { BaseStore } from './BaseStore.js';
import { calculateDaysLeft, getLocalDateString } from '../utils/date.js';

const INITIAL_STATE = {
  loading: true,
  role: 'sala',
  activeTab: 'apuntar', // 'apuntar' | 'lista' | 'proveedores' | 'frigos'
  products: [],
  locations: [],
  batches: [],
  fridgeStock: [],
  providers: [],
  usage: [], // salidas y conteos de los últimos 28 días
  counts: [], // cada cifra contada en los últimos 28 días, también las que coincidían (solo Dirección)
  orders: [],
  movements: [],
  events: [],
  forecast: null,
  draftOrders: {},
  aiAdvice: null,
  aiLoading: false,
  counting: false,
  openFamily: null, // grupo desplegado en el almacén y en el catálogo
  place: null, // sitio que se mira en el almacén; null = todo
  stockFilter: 'TODOS', // 'TODOS' | 'FALTAN' | 'CADUCAN'
  almacenSearch: '',
  expandedReceiveOrderId: null,
};

class StockStore extends BaseStore {
  constructor() {
    super({ ...INITIAL_STATE });
  }

  get loading() { return this.state.loading; }
  get role() { return this.state.role; }
  get activeTab() { return this.state.activeTab; }
  get products() { return this.state.products; }
  get locations() { return this.state.locations; }
  get batches() { return this.state.batches; }
  get fridgeStock() { return this.state.fridgeStock; }
  get providers() { return this.state.providers; }
  get usage() { return this.state.usage; }
  get counts() { return this.state.counts; }
  get openFamily() { return this.state.openFamily; }
  get place() { return this.state.place; }
  get orders() { return this.state.orders; }
  get movements() { return this.state.movements; }
  get events() { return this.state.events; }
  get forecast() { return this.state.forecast; }
  get draftOrders() { return this.state.draftOrders; }
  get aiAdvice() { return this.state.aiAdvice; }
  get aiLoading() { return this.state.aiLoading; }
  get counting() { return this.state.counting; }
  get stockFilter() { return this.state.stockFilter; }
  get almacenSearch() { return this.state.almacenSearch; }
  get expandedReceiveOrderId() { return this.state.expandedReceiveOrderId; }

  isSuperadmin() {
    return this.state.role === 'superadmin';
  }

  setLoading(loading) {
    this.setState({ loading: Boolean(loading) });
  }

  reset() {
    this.setState({ ...INITIAL_STATE });
  }

  setAllData({
    role, products, locations, batches, fridgeStock,
    providers, orders, movements, usage, counts, events, forecast
  }) {
    const isAdmin = role === 'superadmin';
    const enrichedBatches = (batches || []).map(b => ({
      ...b,
      daysLeft: calculateDaysLeft(b.caducidad),
    }));

    const adminTab = ['lista', 'proveedores'].includes(this.state.activeTab);

    this.setState({
      loading: false,
      role: role || 'sala',
      activeTab: adminTab && !isAdmin ? 'apuntar' : this.state.activeTab,
      products: products || [],
      locations: locations || [],
      batches: enrichedBatches,
      fridgeStock: fridgeStock || [],
      providers: isAdmin ? (providers || []) : [],
      orders: isAdmin ? (orders || []) : [],
      movements: movements || [],
      usage: usage || [],
      counts: isAdmin ? (counts || []) : [],
      events: events || [],
      forecast: forecast || null,
    });
  }

  // ==================== MUTACIONES OPTIMISTAS CON ROLLBACK ====================
  restoreBatches(prevBatches) {
    if (Array.isArray(prevBatches)) {
      this.setState({ batches: prevBatches });
    }
  }

  optimisticQuickOut(productId, ubicacionId, cantidad = 1, allowExpired = false) {
    const pid = Number(productId);
    const uid = Number(ubicacionId);
    const prevBatches = this.state.batches;
    const candidates = prevBatches
      .filter(b => b.producto_id === pid && b.ubicacion_id === uid && b.cantidad > 0 && (allowExpired || b.daysLeft >= 0))
      .sort((a, b) =>
        Number(b.daysLeft < 0) - Number(a.daysLeft < 0) || // merma: lo caducado sale primero
        Number(b.prioridad_barra) - Number(a.prioridad_barra) ||
        a.caducidad.localeCompare(b.caducidad) ||
        a.id - b.id
      );

    let remaining = cantidad;
    const deductMap = new Map();
    for (const b of candidates) {
      if (remaining <= 0) break;
      const take = Math.min(b.cantidad, remaining);
      deductMap.set(b.id, take);
      remaining -= take;
    }

    const deducted = cantidad - remaining;
    if (deducted <= 0) {
      return { ok: false, mensaje: 'Sin stock válido disponible en esta ubicación (puede estar a 0 o caducado).' };
    }

    const nextBatches = prevBatches
      .map(b => (deductMap.has(b.id) ? { ...b, cantidad: b.cantidad - deductMap.get(b.id) } : b))
      .filter(b => b.cantidad > 0);

    this.setState({ batches: nextBatches });
    return { ok: true, deducted, prevBatches };
  }

  optimisticMovePatioToCamara(productId, cantidad = 1) {
    const pid = Number(productId);
    const patio = this.getPatio();
    const cam = this.getMainCamera();
    if (!patio || !cam) {
      return { ok: false, mensaje: 'Falta configurar Patio o Cámara Central.' };
    }

    const prevBatches = this.state.batches;
    const candidates = prevBatches
      .filter(b => b.producto_id === pid && b.ubicacion_id === patio.id && b.cantidad > 0 && b.daysLeft >= 0)
      .sort((a, b) => a.caducidad.localeCompare(b.caducidad) || a.id - b.id);

    let remaining = cantidad;
    const deductMap = new Map();
    const additions = [];

    for (const b of candidates) {
      if (remaining <= 0) break;
      const take = Math.min(b.cantidad, remaining);
      deductMap.set(b.id, take);
      additions.push({ caducidad: b.caducidad, daysLeft: b.daysLeft, qty: take });
      remaining -= take;
    }

    const moved = cantidad - remaining;
    if (moved <= 0) {
      return { ok: false, mensaje: 'No hay stock disponible en Patio para trasladar.' };
    }

    const nextBatches = prevBatches
      .map(b => (deductMap.has(b.id) ? { ...b, cantidad: b.cantidad - deductMap.get(b.id) } : { ...b }))
      .filter(b => b.cantidad > 0);

    for (const add of additions) {
      const dest = nextBatches.find(
        b => b.producto_id === pid && b.ubicacion_id === cam.id && b.caducidad === add.caducidad
      );
      if (dest) {
        dest.cantidad += add.qty;
      } else {
        nextBatches.push({
          id: -Math.floor(Date.now() + Math.random() * 1000),
          producto_id: pid,
          ubicacion_id: cam.id,
          cantidad: add.qty,
          caducidad: add.caducidad,
          prioridad_barra: false,
          daysLeft: add.daysLeft,
        });
      }
    }

    this.setState({ batches: nextBatches });
    return { ok: true, moved, prevBatches };
  }

  optimisticAddBatch(productId, ubicacionId, cantidad, caducidad) {
    const batches = this.state.batches.map(b => ({ ...b }));
    const same = batches.find(b =>
      b.producto_id === Number(productId) && b.ubicacion_id === Number(ubicacionId) && b.caducidad === caducidad);
    if (same) same.cantidad += Number(cantidad);
    else {
      batches.push({
        id: -Math.floor(Date.now() + Math.random() * 1000),
        producto_id: Number(productId),
        ubicacion_id: Number(ubicacionId),
        cantidad: Number(cantidad),
        caducidad,
        prioridad_barra: false,
        daysLeft: calculateDaysLeft(caducidad),
      });
    }
    this.setState({ batches });
    return { ok: true };
  }

  /** Igual que el servidor: el conteo solo toca lo que no está caducado. */
  optimisticSetCount(productId, ubicacionId, cantidad) {
    const valid = this.state.batches.filter(b =>
      b.producto_id === Number(productId) && b.ubicacion_id === Number(ubicacionId) && b.cantidad > 0 && b.daysLeft >= 0);
    const diff = Number(cantidad) - valid.reduce((acc, b) => acc + b.cantidad, 0);
    if (diff < 0) this.optimisticQuickOut(productId, ubicacionId, -diff);
    if (diff > 0) {
      const last = valid.map(b => b.caducidad).sort().at(-1);
      this.optimisticAddBatch(productId, ubicacionId, diff, last || getLocalDateString(180));
    }
    return { ok: true };
  }

  /** Aplica en pantalla un apunte de la cola (ver stock/offlineQueue.js). */
  applyOp({ tipo, datos }) {
    const { producto_id: id, ubicacion_id: loc, cantidad } = datos;
    if (tipo === 'salida') return this.optimisticQuickOut(id, loc, cantidad, datos.motivo === 'merma');
    if (tipo === 'mover') return this.optimisticMovePatioToCamara(id, cantidad);
    if (tipo === 'entrada') return this.optimisticAddBatch(id, loc, cantidad, datos.caducidad);
    return this.optimisticSetCount(id, loc, cantidad);
  }

  optimisticTogglePriority(loteId) {
    const lid = Number(loteId);
    const prevBatches = this.state.batches;
    const nextBatches = prevBatches.map(b =>
      b.id === lid ? { ...b, prioridad_barra: !b.prioridad_barra } : b
    );
    this.setState({ batches: nextBatches });
    return { ok: true, prevBatches };
  }

  setActiveTab(tab) {
    if (!this.isSuperadmin() && (tab === 'lista' || tab === 'proveedores')) return;
    this.setState({ activeTab: tab });
  }

  clearAlmacenFilters() {
    this.setState({ stockFilter: 'TODOS', almacenSearch: '', place: null });
  }

  /** Una bebida recién añadida, cambiada o quitada, sin esperar a recargarlo todo. */
  putProduct(product) {
    const rest = this.state.products.filter(p => p.id !== product.id);
    this.setState({ products: [...rest, product].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) });
  }

  toggleFamily(family) { this.setState({ openFamily: this.state.openFamily === family ? null : family }); }
  setPlace(place) { this.setState({ place }); }
  setStockFilter(stockFilter) { this.setState({ stockFilter }); }
  addCounts(rows) { if (this.isSuperadmin()) this.setState({ counts: [...this.state.counts, ...rows] }); }
  setCounting(counting) { this.setState({ counting: Boolean(counting) }); }
  setAlmacenSearch(almacenSearch) { this.setState({ almacenSearch }); }
  setExpandedReceiveOrderId(expandedReceiveOrderId) { this.setState({ expandedReceiveOrderId }); }
  setAiLoading(aiLoading) { this.setState({ aiLoading }); }
  setAiAdvice(aiAdvice) { this.setState({ aiAdvice, aiLoading: false }); }

  setDraftQty(productId, qty) {
    const val = Math.max(0, parseInt(qty, 10) || 0);
    this.setState({ draftOrders: { ...this.state.draftOrders, [productId]: val } });
  }

  applyDraftBulk(map) {
    this.setState({ draftOrders: { ...this.state.draftOrders, ...map } });
  }

  resetDraftForProducts(productIds) {
    const next = { ...this.state.draftOrders };
    productIds.forEach(id => { delete next[id]; }); // vuelve a la sugerencia, que ya descuenta lo pedido
    this.setState({ draftOrders: next });
  }

  getActiveProducts() {
    return this.state.products.filter(p => p.activo !== false);
  }

  getProductById(id) {
    return this.state.products.find(p => p.id === Number(id));
  }

  getLocationById(id) {
    return this.state.locations.find(l => l.id === Number(id));
  }

  getMainCamera() {
    return this.state.locations.find(l => l.tipo === 'camara' && l.activa);
  }

  getPatio() {
    return this.state.locations.find(l => l.tipo === 'patio' && l.activa);
  }

  getStorageLocations() {
    return this.state.locations.filter(l => (l.tipo === 'camara' || l.tipo === 'patio') && l.activa);
  }

  /** Nombre corto: Cámara, Patio, o el suyo si hay más sitios (Enfermería). */
  getPlaceName(id) {
    const loc = this.getLocationById(id);
    if (!loc) return '';
    if (loc.id === this.getMainCamera()?.id) return 'Cámara';
    return loc.id === this.getPatio()?.id ? 'Patio' : loc.nombre;
  }

  /** Dónde se guarda una bebida: el alcohol, en Enfermería; lo demás, en Cámara y Patio. Y donde quede algo apuntado. */
  getProductStores(product) {
    const main = [this.getMainCamera(), this.getPatio()].filter(Boolean);
    const extra = this.getStorageLocations().filter(l => !main.includes(l));
    const home = product.familia === 'Destilados' && extra.length > 0 ? extra : main;
    return [...main, ...extra].filter(l => home.includes(l) || this.getBatchesForProduct(product.id, l.id).length > 0);
  }

  getFridges() {
    return this.state.locations.filter(l => l.tipo === 'frigo' && l.activa);
  }

  getBatchesForProduct(productId, ubicacionId = null, onlyValid = false) {
    return this.state.batches
      .filter(b =>
        b.producto_id === Number(productId) &&
        b.cantidad > 0 &&
        (ubicacionId === null || b.ubicacion_id === Number(ubicacionId)) &&
        (!onlyValid || b.daysLeft >= 0)
      )
      .sort((a, b) =>
        Number(b.prioridad_barra) - Number(a.prioridad_barra) ||
        a.caducidad.localeCompare(b.caducidad) ||
        a.id - b.id
      );
  }

  getLocationValidTotal(productId, ubicacionId) {
    if (!ubicacionId) return 0;
    return this.getBatchesForProduct(productId, ubicacionId, true)
      .reduce((acc, b) => acc + b.cantidad, 0);
  }

  getExpiredTotal(productId, ubicacionId = null) {
    return this.getBatchesForProduct(productId, ubicacionId)
      .filter(b => b.daysLeft < 0)
      .reduce((acc, b) => acc + b.cantidad, 0);
  }

  getCameraTotal(productId) {
    const cam = this.getMainCamera();
    return cam ? this.getLocationValidTotal(productId, cam.id) : 0;
  }

  getPatioTotal(productId) {
    const patio = this.getPatio();
    return patio ? this.getLocationValidTotal(productId, patio.id) : 0;
  }

  getTotalValidStock(productId) {
    return this.getStorageLocations().reduce((acc, l) => acc + this.getLocationValidTotal(productId, l.id), 0);
  }

  getWeeklyPax() {
    return Number(this.state.forecast?.total_pax || 0);
  }

  /**
   * Gasto semanal real de una bebida (últimos 28 días). Cuenta lo sacado con −1 y lo
   * que faltaba al contar; no cuenta lo tirado. Lo que sobra al contar compensa lo que falta,
   * salvo si la app estaba a cero: eso es el alta o una llegada, y taparía el gasto de verdad.
   */
  getWeeklyUse(productId) {
    const usage = this.state.usage.filter(m => m.motivo !== 'entrada_manual');
    if (usage.length === 0) return 0;
    let taken = 0;
    let missing = 0;
    let first = Infinity;
    const restocked = this.getRestockDays(productId);
    for (const m of usage) {
      first = Math.min(first, new Date(m.created_at).getTime());
      if (m.producto_id !== productId) continue;
      if (m.motivo === 'salida_barra') taken += Math.abs(Number(m.cantidad));
      else if (!restocked.has(getLocalDateString(0, new Date(m.created_at)))) missing -= Number(m.cantidad);
    }
    const weeks = Math.min(4, Math.max(1, (Date.now() - first) / (7 * 24 * 3600 * 1000)));
    return Math.ceil((taken - this.getUndone(productId) + Math.max(0, missing)) / weeks);
  }

  /** Días en los que se contó una bebida que la app tenía a cero en todos los sitios que cambiaron. */
  getRestockDays(productId) {
    const fromZero = new Map();
    for (const m of this.state.usage) {
      if (m.producto_id !== productId || m.motivo !== 'cuadre_semanal') continue;
      const day = getLocalDateString(0, new Date(m.created_at));
      fromZero.set(day, (fromZero.get(day) ?? true) && /\(0 → /.test(m.detalle || ''));
    }
    return new Set([...fromZero].filter(([, zero]) => zero).map(([day]) => day));
  }

  /**
   * Los −1 que no fueron gasto: tienen un +1 de la misma bebida a menos de 10 minutos.
   * Es un error corregido o una caja que ha cambiado de sitio.
   */
  getUndone(productId, usage = this.state.usage) {
    const mine = usage.filter(m => m.producto_id === productId).map(m => ({ ...m, at: new Date(m.created_at).getTime() }));
    const outs = mine.filter(m => m.motivo === 'salida_barra').map(m => ({ at: m.at, left: Math.abs(Number(m.cantidad)) }));
    let undone = 0;
    for (const plus of mine.filter(m => m.motivo === 'entrada_manual' && Number(m.cantidad) === 1)) {
      const out = outs.find(o => o.left > 0 && Math.abs(o.at - plus.at) <= 10 * 60 * 1000);
      if (!out) continue;
      out.left -= 1;
      undone += 1;
    }
    return undone;
  }

  /** Lo que se gastará esta semana: lo habitual o lo que piden las reservas, lo que sea mayor. */
  getDemand(product) {
    const weeklyUse = this.getWeeklyUse(product.id);
    const paxNeed = Math.ceil((this.getWeeklyPax() / 100) * Number(product.ratio_por_100_pax || 0));
    return { weeklyUse, paxNeed, total: Math.max(weeklyUse, paxNeed) };
  }

  /** null si no hay ningún conteo en los últimos 28 días. */
  daysSinceLastCount() {
    return this.daysSinceCountOf(() => true);
  }

  /** Lo mismo, solo con las bebidas que cumplen. Un conteo que coincide en todo solo consta en `counts`. */
  daysSinceCountOf(test) {
    const dates = [
      ...this.state.usage.filter(m => m.motivo === 'cuadre_semanal' && test(this.getProductById(m.producto_id))).map(m => m.created_at),
      ...this.state.counts.filter(c => test(this.getProductById(c.producto_id))).map(c => c.hecho_en),
    ].map(d => new Date(d).getTime());
    return dates.length > 0 ? Math.max(0, -calculateDaysLeft(getLocalDateString(0, new Date(Math.max(...dates))))) : null;
  }

  isOrderFromProvider(order, provider) {
    return order.proveedor_id ? order.proveedor_id === provider.id : order.proveedor === provider.nombre;
  }

  getOpenOrders() {
    return this.state.orders.filter(o => ['Pedido', 'Parcial', 'Borrador'].includes(o.estado));
  }

  /** Lo ya pedido de una bebida que aún no ha llegado. */
  getPendingQty(productId) {
    return this.getOpenOrders()
      .flatMap(o => (Array.isArray(o.lineas) ? o.lineas : []))
      .filter(l => Number(l.producto_id) === Number(productId))
      .reduce((acc, l) => acc + Math.max(0, Number(l.cantidad_pedida || 0) - Number(l.cantidad_recibida || 0)), 0);
  }

  getRecommendedBoxes(product) {
    const target = this.getDemand(product).total + Number(product.stock_minimo_camara || 0);
    return Math.max(0, target - this.getTotalValidStock(product.id) - this.getPendingQty(product.id));
  }

  /** 'falta' por debajo del mínimo, 'justo' si no llega a cubrir la semana, 'bien' en el resto. */
  getStatus(product) {
    const total = this.getTotalValidStock(product.id);
    const min = Number(product.stock_minimo_camara || 0);
    if (total === 0 || total < min) return 'falta';
    return total < min + this.getDemand(product).total ? 'justo' : 'bien';
  }

  getDraftQty(product) {
    if (Object.prototype.hasOwnProperty.call(this.state.draftOrders, product.id)) {
      return this.state.draftOrders[product.id];
    }
    return this.getRecommendedBoxes(product);
  }

  getLowStockProducts() {
    return this.getActiveProducts().filter(p => this.getStatus(p) === 'falta');
  }

  getAlertsCount() {
    return this.state.batches.filter(b => b.cantidad > 0 && b.daysLeft <= 45).length;
  }

  getProviderProducts(provider) {
    return this.getActiveProducts().filter(
      p => this.isProductFromProvider(p, provider)
    );
  }

  /** Por id; si la bebida aún no lo tiene (datos antiguos), por nombre. */
  isProductFromProvider(product, provider) {
    return product.proveedor_id === provider.id || (!product.proveedor_id && product.proveedor === provider.nombre);
  }

  /** Líneas del pedido de un proveedor con lo que hay ahora en la lista. */
  getOrderLines(provider) {
    return this.getProviderProducts(provider)
      .map(p => ({
        producto_id: p.id,
        nombre: p.nombre,
        unidad: p.unidad,
        cantidad_pedida: this.getDraftQty(p),
        cantidad_recibida: 0,
      }))
      .filter(l => l.cantidad_pedida > 0);
  }
}

export const stockStore = new StockStore();
