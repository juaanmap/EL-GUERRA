// src/stores/WaitlistStore.js
import { BaseStore } from './BaseStore.js';

class WaitlistStore extends BaseStore {
  constructor() {
    super({ items: [] });
  }

  get items() { return this.state.items; }

  setItems(items) { this.setState({ items }); }

  addItem(item) {
    this.mutate(state => ({ ...state, items: [...state.items, item] }));
  }

  updateItem(id, changes) {
    this.mutate(state => ({
      ...state,
      items: state.items.map(w => w.id === id ? { ...w, ...changes } : w)
    }));
  }

  removeItem(id) {
    this.mutate(state => ({
      ...state,
      items: state.items.filter(w => w.id !== id)
    }));
  }

  getByTurno(turno) {
    return this.state.items.filter(w => w.turno === turno);
  }

  getById(id) {
    return this.state.items.find(w => w.id === id);
  }

  getCountByTurno(turno) {
    return this.state.items.filter(w => w.turno === turno).length;
  }
}

export const waitlistStore = new WaitlistStore();