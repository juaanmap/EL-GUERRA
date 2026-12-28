// src/stores/StockStore.js
import { BaseStore } from './BaseStore.js';
import { calculateDaysLeft } from '../utils/date.js';

const INITIAL_STATE = {
  loading: true,
  role: 'sala',
  activeTab: 'almacen', // 'cuadrante' | 'almacen' | 'frigos' | 'finanzas'
  tabInitialized: false,
  products: [],
  locations: [],
  batches: [],
  fridgeStock: [],
  providers: [],
  costs: {},
  orders: [],
  movements: [],
  events: [],
  forecast: null,
  draftOrders: {},
  aiAdvice: null,
  aiLoading: false,
  almacenFamily: 'TODAS',
  almacenFilter: 'TODOS', // 'TODOS' | 'BAJO_MIN' | 'ALERTA_CAD'
  almacenSearch: '',
  expandedReceiveOrderId: null,
  invoiceOrder: null,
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
  get costs() { return this.state.costs; }
  get orders() { return this.state.orders; }
  get movements() { return this.state.movements; }
  get events() { return this.state.events; }
  get forecast() { return this.state.forecast; }
  get draftOrders() { return this.state.draftOrders; }
  get aiAdvice() { return this.state.aiAdvice; }
  get aiLoading() { return this.state.aiLoading; }
  get almacenFamily() { return this.state.almacenFamily; }
  get almacenFilter() { return this.state.almacenFilter; }
  get almacenSearch() { return this.state.almacenSearch; }
  get expandedReceiveOrderId() { return this.state.expandedReceiveOrderId; }
  get invoiceOrder() { return this.state.invoiceOrder; }

  isSuperadmin() {
    return this.state.role === 'superadmin';
  }

  setItems() {} // Compatibilidad legacy

  setLoading(loading) {
    this.setState({ loading: Boolean(loading) });
  }

  reset() {
    this.setState({ ...INITIAL_STATE });
  }

  setAllData({
    role, products, locations, batches, fridgeStock,
    providers, costs, orders, movements, events, forecast
  }) {
    const isAdmin = role === 'superadmin';
    const enrichedBatches = (batches || []).map(b => ({
      ...b,
      daysLeft: calculateDaysLeft(b.caducidad),
    }));

    const costsMap = {};
    (costs || []).forEach(c => {
      costsMap[c.producto_id] = {
        precio_caja: Number(c.precio_caja) || 0,
        iva_pct: Number(c.iva_pct ?? 10),
      };
    });

    let nextTab = this.state.activeTab;
    if (!this.state.tabInitialized) {
      nextTab = isAdmin ? 'cuadrante' : 'almacen';
    } else if (!isAdmin && (nextTab === 'cuadrante' || nextTab === 'finanzas')) {
      nextTab = 'almacen';
    }

    this.setState({
      loading: false,
      role: role || 'sala',
      activeTab: nextTab,
      tabInitialized: true,
      products: products || [],
      locations: locations || [],
      batches: enrichedBatches,
      fridgeStock: fridgeStock || [],
      providers: isAdmin ? (providers || []) : [],
      costs: isAdmin ? costsMap : {},
      orders: isAdmin ? (orders || []) : [],
      movements: movements || [],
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
    if (!this.isSuperadmin() && (tab === 'cuadrante' || tab === 'finanzas')) return;
    this.setState({ activeTab: tab });
  }

  clearAlmacenFilters() {
    this.setState({ almacenFamily: 'TODAS', almacenFilter: 'TODOS', almacenSearch: '' });
  }

  setAlmacenFamily(almacenFamily) { this.setState({ almacenFamily }); }
  setAlmacenFilter(almacenFilter) { this.setState({ almacenFilter }); }
  setAlmacenSearch(almacenSearch) { this.setState({ almacenSearch }); }
  setExpandedReceiveOrderId(expandedReceiveOrderId) { this.setState({ expandedReceiveOrderId }); }
  setInvoiceOrder(invoiceOrder) { this.setState({ invoiceOrder }); }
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
    productIds.forEach(id => { next[id] = 0; });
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

  getExpiredBatchesCount() {
    return this.state.batches.filter(b => b.cantidad > 0 && b.daysLeft < 0).length;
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
    return this.getCameraTotal(productId) + this.getPatioTotal(productId);
  }

  getProductCost(productId) {
    return this.state.costs[productId] || { precio_caja: 0, iva_pct: 10 };
  }

  getWeeklyPax() {
    return Number(this.state.forecast?.total_pax || 0);
  }

  getRecommendedBoxes(product) {
    const pax = this.getWeeklyPax();
    const ratio = Number(product.ratio_por_100_pax || 0);
    const minCam = Number(product.stock_minimo_camara || 0);
    const demand = Math.ceil((pax / 100) * ratio);
    const target = demand + minCam;
    const current = this.getTotalValidStock(product.id);
    return Math.max(0, target - current);
  }

  getDraftQty(product) {
    if (Object.prototype.hasOwnProperty.call(this.state.draftOrders, product.id)) {
      return this.state.draftOrders[product.id];
    }
    return this.getRecommendedBoxes(product);
  }

  getLowStockProducts() {
    return this.getActiveProducts().filter(p => this.getTotalValidStock(p.id) <= p.stock_minimo_camara);
  }

  getAlertsCount() {
    return this.state.batches.filter(b => b.cantidad > 0 && b.daysLeft <= 45).length;
  }

  getPendingOrdersCount() {
    return this.state.orders.filter(o => o.estado === 'Pedido' || o.estado === 'Parcial' || o.estado === 'Borrador').length;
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

  /** Importe con IVA de lo ya recibido y de lo que falta por llegar de un pedido. */
  getOrderAmounts(order) {
    const lines = Array.isArray(order.lineas) ? order.lineas : [];
    const sum = (getQty) => lines.reduce((acc, l) =>
      acc + getQty(l) * Number(l.precio_caja || 0) * (1 + Number(l.iva_pct ?? 10) / 100), 0);
    return {
      received: sum(l => Number(l.cantidad_recibida || 0)),
      pending: sum(l => Math.max(0, Number(l.cantidad_pedida || 0) - Number(l.cantidad_recibida || 0))),
    };
  }

  calcProviderDraft(provider) {
    const prods = this.getProviderProducts(provider);
    let subtotal = 0;
    let iva = 0;
    let totalBoxes = 0;
    const lines = [];

    for (const p of prods) {
      const qty = this.getDraftQty(p);
      const cost = this.getProductCost(p.id);
      const lineSub = qty * cost.precio_caja;
      const lineIva = lineSub * (cost.iva_pct / 100);
      if (qty > 0) {
        subtotal += lineSub;
        iva += lineIva;
        totalBoxes += qty;
        lines.push({
          producto_id: p.id,
          nombre: p.nombre,
          unidad: p.unidad,
          cantidad_pedida: qty,
          cantidad_recibida: 0,
          precio_caja: cost.precio_caja,
          iva_pct: cost.iva_pct,
          subtotal_eur: Number(lineSub.toFixed(2)),
        });
      }
    }

    return {
      prods,
      lines,
      totalBoxes,
      subtotal: Number(subtotal.toFixed(2)),
      iva: Number(iva.toFixed(2)),
      total: Number((subtotal + iva).toFixed(2)),
    };
  }
}

export const stockStore = new StockStore();