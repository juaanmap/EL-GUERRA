// src/stores/BookingStore.js
import { BaseStore } from './BaseStore.js';

class BookingStore extends BaseStore {
  constructor() {
    super({ bookings: [] });
  }

  get bookings() { return this.state.bookings; }

  setBookings(bookings) { this.setState({ bookings }); }

  updateBooking(id, changes) {
    this.mutate(state => ({
      ...state,
      bookings: state.bookings.map(b => b.id === id ? { ...b, ...changes } : b)
    }));
  }

  getByTurno(turno) {
    return this.state.bookings.filter(b => b.turno === turno);
  }

  getByTurnoAndZone(turno, zone) {
    return this.state.bookings.filter(b => b.turno === turno && b.zone === zone);
  }

  getActiveByTurno(turno) {
    return this.state.bookings.filter(b => b.turno === turno && b.status !== 'Cancelada');
  }

  getById(id) {
    return this.state.bookings.find(b => b.id === id);
  }
}

export const bookingStore = new BookingStore();
