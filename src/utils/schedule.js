// src/utils/schedule.js — Horario de reservas. Manda el día especial; si no hay, la temporada; si no, el habitual.
// En festivo no hay cenas, salvo que Dirección las abra con un día especial.
// La base de datos hace la misma cuenta (función horario_turno, sql/06_horarios_y_preparacion.sql):
// npm run test:sql comprueba que las dos coinciden.
import { getLocalDateString, normalizeTime } from './date.js';

const NIGHT_FROM_HOUR = 17; // con la comida terminada, la app pasa sola al turno de Noche
const DAY_ENDS_HOUR = 2; // la noche sigue siendo su jornada hasta las 2

export const TURNOS = ['Mediodía', 'Noche'];
const DEFAULT_DINNER_DAYS = [5, 6]; // viernes y sábado
const DEFAULT_WINDOWS = {
  'Mediodía': { from: '13:30', to: '16:00', usual: '14:30' },
  'Noche': { from: '20:00', to: '23:00', usual: '21:30' },
};

// En festivo se cierra a las 8 de la tarde: hay comidas pero no cenas, aunque caiga en viernes o sábado.
// Los festivos que siempre son jueves (Jueves Santo, Corpus) no cambian nada: ese día ya no hay cenas.
// Al tocar esta lista hay que tocar festivo() en la base de datos.
const HOLIDAYS = {
  '01-01': 'Año Nuevo', '01-02': 'Toma de Granada', '01-06': 'Reyes', '02-28': 'Día de Andalucía',
  '05-01': 'Día del Trabajo', '08-15': 'La Asunción', '10-12': 'Día del Pilar', '11-01': 'Todos los Santos',
  '12-06': 'Día de la Constitución', '12-08': 'La Inmaculada', '12-24': 'Nochebuena', '12-25': 'Navidad', '12-31': 'Nochevieja',
};

function goodFriday(year) {
  const a = year % 19;
  const c = Math.floor(year / 100);
  const h = (19 * a + c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 15) % 30;
  const i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - a) / 11));
  const j = (year + Math.floor(year / 4) + i + 2 - c + Math.floor(c / 4)) % 7;
  return getLocalDateString(i - j - 2, new Date(year, 2, 28, 12)); // el domingo de Pascua menos dos días
}

/** Nombre del festivo, o '' si es un día normal. */
export function getHoliday(dateStr) {
  return HOLIDAYS[dateStr.slice(5)] || (dateStr === goodFriday(Number(dateStr.slice(0, 4))) ? 'Viernes Santo' : '');
}

let config = { temporadas: [], especiales: [] };

/** Filas tal cual de las tablas `temporadas` y `dias_especiales`. */
export function setScheduleConfig({ temporadas = [], especiales = [] }) {
  config = { temporadas, especiales };
}

export function getScheduleConfig() {
  return config;
}

const toMinutes = (hhmm) => {
  const [h, m] = normalizeTime(hhmm).split(':').map(Number);
  return h * 60 + m;
};
const toTime = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function makeWindow(turno, open, from, to) {
  const { usual } = DEFAULT_WINDOWS[turno];
  const window = { open: Boolean(open), from: normalizeTime(from), to: normalizeTime(to) };
  return { ...window, usual: usual >= window.from && usual <= window.to ? usual : window.from };
}

/** { nombre, 'Mediodía': { open, from, to, usual }, 'Noche': {…} } */
export function getDaySchedule(dateStr, cfg = config) {
  const special = cfg.especiales.find(e => e.fecha === dateStr);
  if (special) {
    return {
      nombre: special.nombre,
      'Mediodía': makeWindow('Mediodía', special.mediodia, special.mediodia_desde, special.mediodia_hasta),
      'Noche': makeWindow('Noche', special.noche, special.noche_desde, special.noche_hasta),
    };
  }

  const weekday = new Date(`${dateStr}T12:00:00`).getDay() || 7; // 1 = lunes, 7 = domingo
  const holiday = getHoliday(dateStr);
  const season = cfg.temporadas
    .filter(t => t.desde <= dateStr && t.hasta >= dateStr)
    .sort((a, b) => b.desde.localeCompare(a.desde) || b.id - a.id)[0];
  if (season) {
    return {
      nombre: holiday || season.nombre,
      'Mediodía': makeWindow('Mediodía', season.dias_mediodia.includes(weekday), season.mediodia_desde, season.mediodia_hasta),
      'Noche': makeWindow('Noche', !holiday && season.dias_noche.includes(weekday), season.noche_desde, season.noche_hasta),
    };
  }

  const { 'Mediodía': lunch, 'Noche': dinner } = DEFAULT_WINDOWS;
  return {
    nombre: holiday,
    'Mediodía': makeWindow('Mediodía', true, lunch.from, lunch.to),
    'Noche': makeWindow('Noche', !holiday && DEFAULT_DINNER_DAYS.includes(weekday), dinner.from, dinner.to),
  };
}

export function isOpen(dateStr, turno) {
  return Boolean(getDaySchedule(dateStr)[turno]?.open);
}

/** "Nochevieja · Sin comidas · Cenas de 20:00 a 22:00" */
export function openingLabel(dateStr) {
  const day = getDaySchedule(dateStr);
  const text = (turno, name) => (day[turno].open ? `${name} de ${day[turno].from} a ${day[turno].to}` : `Sin ${name.toLowerCase()}`);
  const hours = day['Mediodía'].open || day['Noche'].open
    ? `${text('Mediodía', 'Comidas')} · ${text('Noche', 'Cenas')}`
    : 'Cerrado';
  return day.nombre ? `${day.nombre} · ${hours}` : hours;
}

export function getSlots(dateStr, turno, stepMinutes) {
  const { from, to } = getDaySchedule(dateStr)[turno];
  const slots = [];
  for (let min = toMinutes(from); min <= toMinutes(to); min += stepMinutes) slots.push(toTime(min));
  return slots;
}

/** Devuelve el motivo por el que no se puede reservar, o '' si se puede. */
export function getScheduleError(dateStr, turno, time, cfg = config) {
  const window = getDaySchedule(dateStr, cfg)[turno];
  if (!window) return 'Turno desconocido';
  if (!window.open) return `Ese día no hay ${turno === 'Noche' ? 'cenas' : 'comidas'}`;
  const min = toMinutes(time);
  if (min >= toMinutes(window.from) && min <= toMinutes(window.to)) return '';
  return `Ese día las reservas de ${turno.toLowerCase()} son de ${window.from} a ${window.to}`;
}

/** Jornada y turno que tocan ahora mismo. */
export function getCurrentService(now = new Date()) {
  const yesterday = getLocalDateString(-1, now);
  if (now.getHours() < DAY_ENDS_HOUR && isOpen(yesterday, 'Noche')) return { date: yesterday, turno: 'Noche' };
  const date = getLocalDateString(0, now);
  const night = isOpen(date, 'Noche') && (now.getHours() >= NIGHT_FROM_HOUR || !isOpen(date, 'Mediodía'));
  return { date, turno: night ? 'Noche' : 'Mediodía' };
}

/** Rellena un desplegable de horas. Con `keep`, una hora antigua fuera de horario se conserva para poder verla. */
export function fillTimeSelect(select, dateStr, turno, value, { keep = false } = {}) {
  if (!select) return;
  const slots = getSlots(dateStr, turno, 15);
  let current = normalizeTime(value);
  if (!slots.includes(current)) {
    if (keep && /^\d{2}:\d{2}$/.test(current)) slots.push(current);
    else current = getDaySchedule(dateStr)[turno].usual;
  }
  select.replaceChildren(...slots.sort().map(t => new Option(t, t, t === current, t === current)));
}
