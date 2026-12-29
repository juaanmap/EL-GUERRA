import { describe, it, expect } from 'vitest';
import { getPending, fingerprint, hidePhones } from '../src/utils/printState.js';

const at = { fecha: '2027-01-02', turno: 'Mediodía' };
const booking = (id, extra = {}) => ({ id, turno: 'Mediodía', time: '14:00', name: 'Ana', pax: 4, zone: 'Terraza', status: 'Confirmada', notes: '', ...extra });
const row = (b, tipo = 'papel', extra = {}) => ({ reserva_id: b.id, turno: 'Mediodía', tipo, huella: fingerprint(b), booking: { ...b, date: at.fecha }, ...extra });
const ids = (r) => ({ fresh: r.fresh.map(b => b.id), changed: r.changed.map(b => b.id), gone: r.gone.map(b => b.id) });

describe('qué falta por imprimir', () => {
  it('separa nuevas, cambiadas y canceladas', () => {
    const [a, b, c, d] = [1, 2, 3, 4].map(id => booking(id));
    const now = [a, { ...b, pax: 6 }, { ...c, status: 'Cancelada' }, d];
    expect(ids(getPending('papel', now, [row(a), row(b), row(c)], at))).toEqual({ fresh: [4], changed: [2], gone: [3] });
  });

  it('el listado no da por impreso el papel de la mesa, pero sí hace falta el de cancelada', () => {
    const a = booking(1);
    const b = booking(2);
    const rows = [row(a, 'lista'), row(b, 'lista')];
    expect(ids(getPending('papel', [a, { ...b, status: 'Cancelada' }], rows, at))).toEqual({ fresh: [1], changed: [], gone: [2] });
  });

  it('la cancelada sale una vez, y si se reactiva vuelve a ser nueva', () => {
    const a = booking(1);
    const rows = [row(a, 'papel', { huella: 'baja' }), row(a, 'lista')];
    expect(ids(getPending('papel', [{ ...a, status: 'Cancelada' }], rows, at)).gone).toEqual([]);
    expect(ids(getPending('papel', [a], rows, at)).fresh).toEqual([1]);
  });

  it('avisa de la que se ha ido a otro día, y no confunde una lista a medio cargar', () => {
    const a = booking(1);
    expect(ids(getPending('papel', [], [row(a, 'papel', { booking: { ...a, date: '2027-01-05' } })], at)).gone).toEqual([1]);
    expect(ids(getPending('papel', [], [row(a)], at)).gone).toEqual([]);
  });

  it('un cambio de turno la quita de uno y la añade al otro', () => {
    const a = booking(1);
    const moved = { ...a, turno: 'Noche' };
    expect(ids(getPending('papel', [moved], [row(a)], at)).gone).toEqual([1]);
    expect(ids(getPending('papel', [moved], [row(a)], { ...at, turno: 'Noche' })).fresh).toEqual([1]);
  });
});

describe('privacidad en el papel', () => {
  it('quita los teléfonos escritos en las notas y nada más', () => {
    for (const phone of ['611222333', '611 22 23 33', '611-222-333', '+34 611 222 333', '0034611222333', '958 50 11 59']) {
      expect(hidePhones(`Llamar al ${phone}, alergia`)).toBe('Llamar al (teléfono en la app), alergia');
    }
    for (const text of ['Mesa 12, 14:30 a 16:00', '25 menús de 35 €, 8 niños', 'Señal 200 el 28/12/2026', '']) expect(hidePhones(text)).toBe(text);
    expect(hidePhones(null)).toBe('');
  });
});
