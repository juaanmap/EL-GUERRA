// Abrir y cerrar el exterior: reglas de la lluvia y tramos de temporada
import { describe, expect, it } from 'vitest';
import { getClosedRanges, getDates, getDayRain, getOutdoorRule } from '../src/utils/outdoor.js';

describe('exterior', () => {
  it('abrir: bloqueado desde el 50 %, salvo Dirección, que confirma', () => {
    expect([null, 0, 5, 49, 50, 100].map(p => getOutdoorRule(p, true, false))).toEqual(['libre', 'libre', 'preguntar', 'preguntar', 'bloqueado', 'bloqueado']);
    expect([0, 49, 50, 100].map(p => getOutdoorRule(p, true, true))).toEqual(['libre', 'preguntar', 'preguntar', 'preguntar']);
  });
  it('cerrar: solo pregunta si no dan lluvia', () => {
    expect([null, 0, 5, 80].map(p => getOutdoorRule(p, false, false))).toEqual(['libre', 'preguntar', 'libre', 'libre']);
  });
  it('cuenta la lluvia más alta de los turnos que se abren', () => {
    const day = { lluvia: 90, mediodia: 10, noche: 90 };
    expect(getDayRain(day, ['Mediodía', 'Noche'])).toBe(90);
    expect(getDayRain(day, ['Mediodía'])).toBe(10); // sin cenas, la lluvia de la noche da igual
    expect(getDayRain(undefined, ['Mediodía'])).toBe(null);
    expect(getDayRain(day, [])).toBe(null);
  });
  it('junta los días seguidos con los mismos salones, también al cambiar de año y de hora', () => {
    const rows = [...getDates('2026-12-30', '2027-01-02'), '2027-01-05'].flatMap(fecha => ['Terraza', 'Los Toneles'].map(zona_nombre => ({ fecha, zona_nombre })));
    expect(getClosedRanges([...rows, { fecha: '2027-01-03', zona_nombre: 'Terraza' }].reverse())).toEqual([
      { from: '2026-12-30', to: '2027-01-02', zones: ['Los Toneles', 'Terraza'] },
      { from: '2027-01-03', to: '2027-01-03', zones: ['Terraza'] },
      { from: '2027-01-05', to: '2027-01-05', zones: ['Los Toneles', 'Terraza'] },
    ]);
    expect(getDates('2027-03-27', '2027-03-29')).toHaveLength(3);
  });
});
