// src/utils/schedule.js — Horario del restaurante. Si cambia, hay que cambiarlo aquí y en la base de datos
// (función comprobar_horario_reserva, sql/04_horarios_y_relevo.sql).
import { getLocalDateString, normalizeTime } from './date.js';

const DINNER_DAYS = [5, 6]; // viernes y sábado: el resto se cierra a las 20:00 y no hay cenas
const NIGHT_FROM_HOUR = 17; // con la comida terminada, la app pasa sola al turno de Noche
const DAY_ENDS_HOUR = 2; // la noche del viernes y del sábado sigue siendo su jornada hasta las 2

// Primera y última hora a la que se puede reservar
export const BOOKING_WINDOWS = {
  'Mediodía': { from: '13:30', to: '16:00', usual: '14:30' },
  'Noche': { from: '20:00', to: '23:00', usual: '21:30' },
};

const toMinutes = (hhmm) => {
  const [h, m] = normalizeTime(hhmm).split(':').map(Number);
  return h * 60 + m;
};
const toTime = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export function hasDinner(dateStr) {
  return DINNER_DAYS.includes(new Date(`${dateStr}T12:00:00`).getDay());
}

export function openingLabel(dateStr) {
  return hasDinner(dateStr) ? 'Abierto de 11:00 a 00:00' : 'Abierto de 11:00 a 20:00, sin cenas';
}

export function getSlots(turno, stepMinutes) {
  const { from, to } = BOOKING_WINDOWS[turno];
  const slots = [];
  for (let min = toMinutes(from); min <= toMinutes(to); min += stepMinutes) slots.push(toTime(min));
  return slots;
}

/** Devuelve el motivo por el que no se puede reservar, o '' si se puede. */
export function getScheduleError(dateStr, turno, time) {
  if (turno === 'Noche' && !hasDinner(dateStr)) return 'Ese día no hay cenas: solo viernes y sábado';
  const { from, to } = BOOKING_WINDOWS[turno];
  const min = toMinutes(time);
  if (min >= toMinutes(from) && min <= toMinutes(to)) return '';
  return `Las reservas de ${turno.toLowerCase()} son de ${from} a ${to}`;
}

/** Jornada y turno que tocan ahora mismo. */
export function getCurrentService(now = new Date()) {
  const yesterday = getLocalDateString(-1, now);
  if (now.getHours() < DAY_ENDS_HOUR && hasDinner(yesterday)) return { date: yesterday, turno: 'Noche' };
  const date = getLocalDateString(0, now);
  return { date, turno: hasDinner(date) && now.getHours() >= NIGHT_FROM_HOUR ? 'Noche' : 'Mediodía' };
}

/** Rellena un desplegable de horas. Una hora antigua fuera de horario se conserva para poder verla. */
export function fillTimeSelect(select, turno, value) {
  if (!select) return;
  const slots = getSlots(turno, 15);
  const current = normalizeTime(value) || BOOKING_WINDOWS[turno].usual;
  if (/^\d{2}:\d{2}$/.test(current) && !slots.includes(current)) slots.push(current);
  select.replaceChildren(...slots.sort().map(t => new Option(t, t, t === current, t === current)));
}
