// src/stores/StockStore.js
import { BaseStore } from './BaseStore.js';

class StockStore extends BaseStore {
  constructor() {
    super({ items: [], filterMode: 'TODOS' });
  }

  get items() { return this.state.items; }
  get filterMode() { return this.state.filterMode; }

  setItems(items) { this.setState({ items }); }

  addItem(item) {
    this.mutate(state => ({ ...state, items: [...state.items, item] }));
  }

  updateItem(id, changes) {
    this.mutate(state => ({
      ...state,
      items: state.items.map(i => i.id === id ? { ...i, ...changes } : i)
    }));
  }

  removeItem(id) {
    this.mutate(state => ({
      ...state,
      items: state.items.filter(i => i.id !== id)
    }));
  }

  setFilterMode(mode) { this.setState({ filterMode: mode }); }

  getFiltered() {
    if (this.state.filterMode === 'ALERTA') {
      return this.state.items.filter(i => i.daysLeft <= 45);
    }
    return this.state.items;
  }

  getAlertsCount() {
    return this.state.items.filter(i => i.daysLeft <= 45).length;
  }

  getById(id) {
    return this.state.items.find(i => i.id === id);
  }
}

export const stockStore = new StockStore();