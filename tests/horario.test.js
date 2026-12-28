import { describe, expect, it } from 'vitest';
import { getCurrentService, getScheduleError, getSlots } from '../src/utils/schedule.js';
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
    const slots = getSlots('Noche', 15);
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
