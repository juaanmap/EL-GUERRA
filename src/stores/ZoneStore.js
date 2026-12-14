// src/stores/ZoneStore.js
import { BaseStore } from './BaseStore.js';

const initialZones = [
  { id: 1, name: 'La Casona', env: 'Interior', capacity: 130, active: true },
  { id: 2, name: 'Salón Andalucía', env: 'Interior', capacity: 400, active: true },
  { id: 3, name: 'Terraza', env: 'Exterior', capacity: 60, active: true },
  { id: 4, name: 'Los Toneles', env: 'Exterior', capacity: 35, active: true }
];

class ZoneStore extends BaseStore {
  constructor() {
    super({ zones: initialZones, currentTurno: 'Mediodía', currentZoneFilter: 'TODAS' });
  }

  get zones() { return this.state.zones; }
  get currentTurno() { return this.state.currentTurno; }
  get currentZoneFilter() { return this.state.currentZoneFilter; }

  setZones(zones) { this.setState({ zones }); }

  setTurno(turno) {
    this.setState({ currentTurno: turno });
  }

  setZoneFilter(filter) {
    this.setState({ currentZoneFilter: filter });
  }

  setZoneActive(zoneName, active) {
    this.mutate(state => ({
      ...state,
      zones: state.zones.map(z =>
        z.name === zoneName ? { ...z, active } : z
      )
    }));
  }

  setExteriorActive(active) {
    this.mutate(state => ({
      ...state,
      zones: state.zones.map(z =>
        z.env === 'Exterior' ? { ...z, active } : z
      )
    }));
  }

  toggleZoneActive(zoneName) {
    this.mutate(state => ({
      ...state,
      zones: state.zones.map(z =>
        z.name === zoneName ? { ...z, active: !z.active } : z
      )
    }));
  }

  updateZoneCapacity(zoneId, newCap) {
    this.mutate(state => ({
      ...state,
      zones: state.zones.map(z =>
        z.id === zoneId ? { ...z, capacity: newCap } : z
      )
    }));
  }

  getZoneByName(name) {
    return this.state.zones.find(z => z.name === name);
  }

  getActiveZones() {
    return this.state.zones.filter(z => z.active);
  }

  getExteriorZones() {
    return this.state.zones.filter(z => z.env === 'Exterior');
  }
}

export const zoneStore = new ZoneStore();