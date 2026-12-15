// src/stores/StockStore.js
import { BaseStore } from './BaseStore.js';
import { calculateDaysLeft } from '../utils/date.js';

const INITIAL_STATE = {
  activeTab: 'camara', // 'camara' | 'frigos' | 'pedidos' | 'catalogo'
  products: [],
  locations: [],
  batches: [],
  fridgeStock: [],
  orders: [],
  movements: [],
  selectedFridgeId: null,
  camaraFamily: 'TODAS',
  camaraFilter: 'TODOS', // 'TODOS' | 'ALERTA_CAD' | 'BAJO_MIN'
  camaraSearch: '',
  showReplenishSheet: false,
  expandedReceiveOrderId: null,
};

class StockStore extends BaseStore {
  constructor() {
    super({ ...INITIAL_STATE });
  }

  get activeTab() { return this.state.activeTab; }
  get products() { return this.state.products; }
  get locations() { return this.state.locations; }
  get batches() { return this.state.batches; }
  get fridgeStock() { return this.state.fridgeStock; }
  get orders() { return this.state.orders; }
  get movements() { return this.state.movements; }
  get selectedFridgeId() { return this.state.selectedFridgeId; }
  get camaraFamily() { return this.state.camaraFamily; }
  get camaraFilter() { return this.state.camaraFilter; }
  get camaraSearch() { return this.state.camaraSearch; }
  get showReplenishSheet() { return this.state.showReplenishSheet; }
  get expandedReceiveOrderId() { return this.state.expandedReceiveOrderId; }

  // Compatibilidad con llamadas antiguas
  setItems() {
    // Mantenido para evitar roturas si algo legacy lo invoca
  }

  reset() {
    this.setState({ ...INITIAL_STATE });
  }

  setAllData({ products, locations, batches, fridgeStock, orders, movements }) {
    const frigos = (locations || []).filter(l => l.tipo === 'frigo' && l.activa);
    const currentSelected = this.state.selectedFridgeId;
    const stillValid = frigos.some(f => f.id === currentSelected);
    const nextSelected = stillValid ? currentSelected : (frigos[0]?.id ?? null);

    const enrichedBatches = (batches || []).map(b => ({
      ...b,
      daysLeft: calculateDaysLeft(b.caducidad),
    }));

    this.setState({
      products: products || [],
      locations: locations || [],
      batches: enrichedBatches,
      fridgeStock: fridgeStock || [],
      orders: orders || [],
      movements: movements || [],
      selectedFridgeId: nextSelected,
    });
  }

  setActiveTab(activeTab) { this.setState({ activeTab }); }
  setSelectedFridgeId(selectedFridgeId) { this.setState({ selectedFridgeId }); }
  setCamaraFamily(camaraFamily) { this.setState({ camaraFamily }); }
  setCamaraFilter(camaraFilter) { this.setState({ camaraFilter }); }
  setCamaraSearch(camaraSearch) { this.setState({ camaraSearch }); }
  setShowReplenishSheet(showReplenishSheet) { this.setState({ showReplenishSheet }); }
  setExpandedReceiveOrderId(expandedReceiveOrderId) { this.setState({ expandedReceiveOrderId }); }

  getCameras() {
    return this.state.locations.filter(l => l.tipo === 'camara' && l.activa);
  }

  getFridges() {
    return this.state.locations.filter(l => l.tipo === 'frigo' && l.activa);
  }

  getProductById(id) {
    return this.state.products.find(p => p.id === Number(id));
  }

  getLocationById(id) {
    return this.state.locations.find(l => l.id === Number(id));
  }

  getBatchesForProduct(productId) {
    return this.state.batches
      .filter(b => b.producto_id === Number(productId) && b.cantidad > 0)
      .sort((a, b) => a.caducidad.localeCompare(b.caducidad));
  }

  getCameraTotalForProduct(productId) {
    return this.getBatchesForProduct(productId).reduce((acc, b) => acc + b.cantidad, 0);
  }

  getFridgeItems(fridgeId) {
    return this.state.fridgeStock
      .filter(f => f.ubicacion_id === Number(fridgeId))
      .map(f => ({
        ...f,
        product: this.getProductById(f.producto_id),
        missing: Math.max(0, f.objetivo - f.actual),
        cameraAvailable: this.getCameraTotalForProduct(f.producto_id),
      }))
      .filter(f => f.product && f.product.activo)
      .sort((a, b) => b.missing - a.missing || a.product.nombre.localeCompare(b.product.nombre));
  }

  getFridgeStatus(fridgeId) {
    const rows = this.getFridgeItems(fridgeId);
    const totalMissing = rows.reduce((acc, r) => acc + r.missing, 0);
    const hasEmpty = rows.some(r => r.actual === 0);
    if (rows.length === 0) return { level: 'empty', totalMissing: 0, count: 0 };
    if (hasEmpty) return { level: 'critical', totalMissing, count: rows.length };
    if (totalMissing > 0) return { level: 'warn', totalMissing, count: rows.length };
    return { level: 'ok', totalMissing: 0, count: rows.length };
  }

  getTotalMissingAcrossFridges() {
    return this.state.fridgeStock.reduce((acc, f) => acc + Math.max(0, f.objetivo - f.actual), 0);
  }

  getMissingForProductAcrossFridges(productId) {
    return this.state.fridgeStock
      .filter(f => f.producto_id === Number(productId))
      .reduce((acc, f) => acc + Math.max(0, f.objetivo - f.actual), 0);
  }

  getLowStockProducts() {
    return this.state.products.filter(p => {
      if (!p.activo) return false;
      const inCam = this.getCameraTotalForProduct(p.id);
      return inCam <= p.stock_minimo_camara;
    });
  }

  getAlertsCount() {
    const expiryAlerts = this.state.batches.filter(b => b.cantidad > 0 && b.daysLeft <= 45).length;
    return expiryAlerts;
  }

  getPendingOrdersCount() {
    return this.state.orders.filter(o => o.estado === 'Borrador' || o.estado === 'Pedido').length;
  }
}

export const stockStore = new StockStore();