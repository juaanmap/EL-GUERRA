// src/stores/BookingStore.js
import { BaseStore } from './BaseStore.js';

class BookingStore extends BaseStore {
  constructor() {
    super({ bookings: [], statusFilter: 'TODOS' });
  }

  get bookings() { return this.state.bookings; }
  get statusFilter() { return this.state.statusFilter; }

  setBookings(bookings) { this.setState({ bookings }); }

  addBooking(booking) {
    this.mutate(state => ({ ...state, bookings: [...state.bookings, booking] }));
  }

  updateBooking(id, changes) {
    this.mutate(state => ({
      ...state,
      bookings: state.bookings.map(b => b.id === id ? { ...b, ...changes } : b)
    }));
  }

  removeBooking(id) {
    this.mutate(state => ({
      ...state,
      bookings: state.bookings.filter(b => b.id !== id)
    }));
  }

  setStatusFilter(filter) { this.setState({ statusFilter: filter }); }

  getByTurno(turno) {
    return this.state.bookings.filter(b => b.turno === turno);
  }

  getByTurnoAndZone(turno, zone) {
    return this.state.bookings.filter(b => b.turno === turno && b.zone === zone);
  }

  getActiveByTurno(turno) {
    return this.state.bookings.filter(b => b.turno === turno && b.status !== 'Cancelada');
  }

  getCancelledByTurno(turno) {
    return this.state.bookings.filter(b => b.turno === turno && b.status === 'Cancelada');
  }

  getConfirmedByTurno(turno) {
    return this.state.bookings.filter(b => b.turno === turno && b.waConfirmed);
  }

  getPendingGroupsByTurno(turno) {
    return this.state.bookings.filter(b => b.turno === turno && b.status === 'Pendiente grupo');
  }

  getById(id) {
    return this.state.bookings.find(b => b.id === id);
  }
}

export const bookingStore = new BookingStore();