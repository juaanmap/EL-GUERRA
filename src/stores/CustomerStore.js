// src/stores/CustomerStore.js
import { BaseStore } from './BaseStore.js';
import { matchesSearch } from '../utils/text.js';

class CustomerStore extends BaseStore {
  constructor() {
    super({ customers: [], searchQuery: '' });
  }

  get customers() { return this.state.customers; }
  get searchQuery() { return this.state.searchQuery; }

  setCustomers(customers) { this.setState({ customers }); }

  addCustomer(customer) {
    this.mutate(state => ({ ...state, customers: [...state.customers, customer] }));
  }

  updateCustomer(id, changes) {
    this.mutate(state => ({
      ...state,
      customers: state.customers.map(c => c.id === id ? { ...c, ...changes } : c)
    }));
  }

  setSearchQuery(query) { this.setState({ searchQuery: query }); }

  getFiltered() {
    const q = this.state.searchQuery;
    return this.state.customers.filter(c => matchesSearch(q, [c.name], c.phone));
  }

  findByPhone(phone) {
    return this.state.customers.find(c => c.phone === phone);
  }

  getById(id) {
    return this.state.customers.find(c => c.id === id);
  }
}

export const customerStore = new CustomerStore();