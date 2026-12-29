// Lluvia prevista con reservas fuera: cuándo se avisa y si caben dentro
import { describe, expect, it } from 'vitest';
import { addRainNote, getRain, getRainRisks, planMove } from '../src/utils/rainPlan.js';

const D = '2027-01-02';
const zones = (casona = 130, extra = {}) => [
  { name: 'La Casona', env: 'Interior', capacity: casona, active: true, ...extra },
  { name: 'Salón Andalucía', env: 'Interior', capacity: 400, active: true },
  { name: 'Terraza', env: 'Exterior', capacity: 120, active: true },
];
const b = (id, pax, zone = 'Terraza', more = {}) => ({ id, pax, zone, date: D, turno: 'Mediodía', time: '14:30', status: 'Confirmada', ...more });

describe('reparto dentro', () => {
  it('cuenta lo ya reservado dentro y no parte grupos', () => {
    const plan = planMove([b(1, 100, 'La Casona'), b(2, 40), b(3, 20), b(4, 8)], zones(), D, 'Mediodía');
    expect(plan).toMatchObject({ pax: 68, unplaced: 0, target: { 2: 'Salón Andalucía', 3: 'La Casona', 4: 'La Casona' } });
    expect(plan.indoor.map(z => z.free)).toEqual([30, 400]);
  });
  it('ni canceladas, ni otros días, ni otro turno', () => {
    const list = [b(1, 4, 'Terraza', { status: 'Cancelada' }), b(2, 4, 'Terraza', { date: '2027-01-03' }), b(3, 4, 'Terraza', { turno: 'Noche' })];
    expect(planMove(list, zones(), D, 'Mediodía').outside).toEqual([]);
  });
  it('un salón cerrado o pasado de aforo no cuenta, y dice cuántos se quedan sin sitio', () => {
    const full = b(9, 395, 'Salón Andalucía');
    expect(planMove([full, b(1, 6), b(2, 5)], zones(130, { active: false }), D, 'Mediodía')).toMatchObject({ unplaced: 6, target: { 2: 'Salón Andalucía' } });
    expect(planMove([full, b(8, 200, 'La Casona'), b(1, 6)], zones(), D, 'Mediodía')).toMatchObject({ unplaced: 6, target: {} });
  });
});

describe('cuándo avisa', () => {
  const risks = (day, now = { date: '2026-12-29', turno: 'Noche' }, list = [b(1, 4), b(2, 6, 'Terraza', { turno: 'Noche' })]) =>
    getRainRisks([{ fecha: D, ...day }], list, () => zones(), now).map(r => `${r.turno} ${r.percent}`);
  it('mira las horas del turno si se saben, y si no el día entero', () => {
    expect(risks({ lluvia: 90, mediodia: 10, noche: 90 })).toEqual(['Noche 90']);
    expect(risks({ lluvia: 80, mediodia: null, noche: null })).toEqual(['Mediodía 80', 'Noche 80']);
    expect(getRain({ lluvia: 80, mediodia: 0 }, 'Mediodía')).toEqual({ percent: 0, wholeDay: false });
  });
  it('desde el 50 %, solo con gente fuera, y nunca sin datos', () => {
    expect(risks({ lluvia: 50 })).toHaveLength(2);
    expect(risks({ lluvia: 49 })).toEqual([]);
    expect(risks({ lluvia: null })).toEqual([]);
    expect(risks({ lluvia: 100 }, undefined, [b(1, 4, 'La Casona')])).toEqual([]);
  });
  it('la comida que ya ha pasado no sale', () => {
    expect(risks({ lluvia: 90 }, { date: D, turno: 'Noche' })).toEqual(['Noche 90']);
    expect(risks({ lluvia: 90 }, { date: D, turno: 'Mediodía' })).toHaveLength(2);
  });
});

it('apunta el cambio en las notas una sola vez', () => {
  expect(['', null, 'Trona', 'Trona · Reubicado lluvia'].map(addRainNote)).toEqual(['Reubicado lluvia', 'Reubicado lluvia', 'Trona · Reubicado lluvia', 'Trona · Reubicado lluvia']);
});
