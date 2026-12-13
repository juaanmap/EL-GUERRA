// src/stores/BaseStore.js — Base reactiva simple con EventTarget
export class BaseStore extends EventTarget {
  constructor(initialState = {}) {
    super();
    this._state = { ...initialState };
  }

  get state() {
    return this._state;
  }

  // Selector tipado
  select(selector) {
    return selector(this._state);
  }

  // Mutación que dispara evento 'change'
  setState(partial) {
    this._state = { ...this._state, ...partial };
    this.dispatchEvent(new CustomEvent('change', { detail: this._state }));
  }

  // Mutación con función (para updates basados en estado previo)
  mutate(fn) {
    this._state = fn(this._state);
    this.dispatchEvent(new CustomEvent('change', { detail: this._state }));
  }

  // Suscripción reactiva
  subscribe(listener) {
    this.addEventListener('change', listener);
    return () => this.removeEventListener('change', listener);
  }
}