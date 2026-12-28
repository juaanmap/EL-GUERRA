import { afterEach, describe, expect, it } from 'vitest';
import { getCurrentService, getScheduleError, getSlots, openingLabel, setScheduleConfig } from '../src/utils/schedule.js';
import { calculateDaysLeft, getLocalDateString } from '../src/utils/date.js';
import { cleanPhone, validateBookingForm } from '../src/utils/validation.js';

const VIERNES = '2027-01-15';
const MARTES = '2027-01-12';

describe('horario de reservas', () => {
  it('mediodía: de 13:30 a 16:00, todos los días', () => {
    for (const time of ['13:30', '14:30:00', '16:00']) expect(getScheduleError(MARTES, 'Mediodía', time)).toBe('');
    for (const time of ['13:15', '16:01', '20:00']) expect(getScheduleError(MARTES, 'Mediodía', time)).not.toBe('');
  });

  it('noche: de 20:00 a 23:00, solo viernes y sábado', () => {
    expect(getScheduleError(VIERNES, 'Noche', '20:00')).toBe('');
    expect(getScheduleError('2027-01-16', 'Noche', '23:00')).toBe('');
    expect(getScheduleError(VIERNES, 'Noche', '23:15')).not.toBe('');
    expect(getScheduleError(MARTES, 'Noche', '21:00')).toMatch(/no hay cenas/);
  });

  it('ofrece horas cada 15 minutos sin pasarse del límite', () => {
    const slots = getSlots(VIERNES, 'Noche', 15);
    expect(slots[0]).toBe('20:00');
    expect(slots.at(-1)).toBe('23:00');
    expect(slots).toHaveLength(13);
  });
});

describe('jornada y turno que tocan', () => {
  const at = (iso) => getCurrentService(new Date(iso));
  it.each([
    ['2027-01-15T12:00:00', '2027-01-15', 'Mediodía'],
    ['2027-01-15T17:00:00', '2027-01-15', 'Noche'],
    ['2027-01-16T01:30:00', '2027-01-15', 'Noche'], // madrugada del sábado: sigue la noche del viernes
    ['2027-01-16T02:00:00', '2027-01-16', 'Mediodía'],
    ['2027-01-12T19:00:00', '2027-01-12', 'Mediodía'], // martes: no hay cenas
    ['2027-01-13T00:30:00', '2027-01-13', 'Mediodía'],
  ])('%s', (now, date, turno) => expect(at(now)).toEqual({ date, turno }));
});

describe('días especiales y temporadas', () => {
  const horas = { mediodia_desde: '13:30:00', mediodia_hasta: '16:00:00', noche_desde: '20:00:00', noche_hasta: '23:00:00' };
  const verano = { id: 1, nombre: 'Verano', desde: '2027-06-15', hasta: '2027-09-15', dias_mediodia: [1, 2, 3, 4, 5, 6, 7], dias_noche: [1, 2, 3, 4, 5, 6, 7], ...horas };
  const dia = (fecha, extra) => ({ id: 1, fecha, nombre: '', mediodia: true, noche: false, ...horas, ...extra });
  afterEach(() => setScheduleConfig({}));

  it('Nochevieja y víspera de Reyes: cenas aunque no sean viernes ni sábado', () => {
    for (const fecha of ['2026-12-31', '2027-01-05']) {
      setScheduleConfig({});
      expect(getScheduleError(fecha, 'Noche', '21:00')).toMatch(/no hay cenas/);
      setScheduleConfig({ especiales: [dia(fecha, { nombre: 'Fiesta', noche: true, noche_hasta: '22:00:00' })] });
      expect(getScheduleError(fecha, 'Noche', '21:00')).toBe('');
      expect(getScheduleError(fecha, 'Noche', '22:15')).not.toBe('');
      expect(openingLabel(fecha)).toBe('Fiesta · Comidas de 13:30 a 16:00 · Cenas de 20:00 a 22:00');
      expect(getCurrentService(new Date(`${fecha}T19:00:00`))).toEqual({ date: fecha, turno: 'Noche' });
    }
  });

  it('Nochebuena, Navidad, Nochevieja, Año Nuevo y Reyes: sin cenas caigan cuando caigan', () => {
    // Todas estas caen en viernes o sábado
    for (const fecha of ['2027-01-01', '2027-12-24', '2027-12-25', '2027-12-31', '2029-01-06']) {
      expect([5, 6]).toContain(new Date(`${fecha}T12:00:00`).getDay());
      expect(getScheduleError(fecha, 'Noche', '21:00')).toMatch(/no hay cenas/);
      expect(getScheduleError(fecha, 'Mediodía', '14:30')).toBe('');
    }
    setScheduleConfig({ temporadas: [{ ...verano, desde: '2027-01-01', hasta: '2027-12-31' }] });
    expect(getScheduleError('2027-12-31', 'Noche', '21:00')).toMatch(/no hay cenas/);
  });

  it('los demás festivos y Halloween: cenas solo si es viernes o sábado', () => {
    // Toma de Granada, Viernes Santo, 1 de mayo y Halloween en sábado
    for (const fecha of ['2027-01-02', '2027-03-26', '2027-05-01', '2026-10-31']) expect(getScheduleError(fecha, 'Noche', '21:00')).toBe('');
    expect(getScheduleError('2028-10-31', 'Noche', '21:00')).toMatch(/no hay cenas/); // Halloween en martes
  });

  it('un día cerrado no admite nada, aunque sea sábado de temporada', () => {
    setScheduleConfig({ temporadas: [verano], especiales: [dia('2027-07-10', { mediodia: false })] });
    expect(getScheduleError('2027-07-10', 'Mediodía', '14:30')).toMatch(/no hay comidas/);
    expect(getScheduleError('2027-07-10', 'Noche', '21:00')).toMatch(/no hay cenas/);
    expect(openingLabel('2027-07-10')).toBe('Cerrado');
  });

  it('la temporada vale el primer y el último día, y ni uno más', () => {
    setScheduleConfig({ temporadas: [verano] });
    const lunesAJueves = ['2027-06-14', '2027-06-15', '2027-09-15', '2027-09-16'];
    expect(lunesAJueves.map((f) => getScheduleError(f, 'Noche', '21:00') === '')).toEqual([false, true, true, false]);
  });

  it('si solo hay cenas, la app abre en Noche desde por la mañana', () => {
    setScheduleConfig({ especiales: [dia(MARTES, { mediodia: false, noche: true })] });
    expect(getCurrentService(new Date(`${MARTES}T11:00:00`)).turno).toBe('Noche');
  });
});

describe('fechas', () => {
  it('no se equivocan con los cambios de hora', () => {
    expect(getLocalDateString(1, new Date('2027-03-27T23:30:00'))).toBe('2027-03-28');
    expect(getLocalDateString(1, new Date('2027-10-30T23:30:00'))).toBe('2027-10-31');
  });

  it('lo que caduca hoy todavía vale', () => {
    expect(calculateDaysLeft(getLocalDateString())).toBe(0);
    expect(calculateDaysLeft(getLocalDateString(-1))).toBe(-1);
    expect(calculateDaysLeft(getLocalDateString(200))).toBe(200);
  });
});

describe('formulario de reserva', () => {
  const ok = { phone: '611 22 23 33', name: 'Eva', time: '14:30', pax: 4, zone: 'Terraza', fecha: MARTES, turno: 'Mediodía' };
  const failing = (changes) => Object.keys(validateBookingForm({ ...ok, ...changes }).errors);

  it('acepta una reserva normal', () => expect(validateBookingForm(ok).isValid).toBe(true));
  it('señala el campo que falla', () => {
    expect(failing({ phone: '12345' })).toEqual(['phone']);
    expect(failing({ name: '  ' })).toEqual(['name']);
    expect(failing({ pax: 0 })).toEqual(['pax']);
    expect(failing({ pax: 201 })).toEqual(['pax']);
    expect(failing({ zone: '' })).toEqual(['zone']);
    expect(failing({ time: '17:00' })).toEqual(['time']);
    expect(failing({ turno: 'Noche', time: '21:00' })).toEqual(['time']);
  });
  it('guarda el teléfono sin espacios', () => expect(cleanPhone(' +34 611 222 333 ')).toBe('+34611222333'));
});
