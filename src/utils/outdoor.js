// src/utils/outdoor.js — Reglas para abrir y cerrar el exterior según la lluvia, y tramos de días cerrados
import { getLocalDateString } from './date.js';
import { RAIN_ALERT, getRain } from './rainPlan.js';

/** La lluvia más alta de los turnos que se abren: el cierre es del día entero. null = no se sabe. */
export function getDayRain(day, turnos) {
  const known = turnos.map(t => getRain(day, t).percent).filter(p => p !== null);
  return known.length > 0 ? Math.max(...known) : null;
}

/** 'libre' | 'preguntar' | 'bloqueado' */
export function getOutdoorRule(percent, opening, isBoss) {
  if (percent === null) return 'libre'; // sin previsión decide el equipo
  if (!opening) return percent === 0 ? 'preguntar' : 'libre';
  if (percent >= RAIN_ALERT) return isBoss ? 'preguntar' : 'bloqueado';
  return percent > 0 ? 'preguntar' : 'libre';
}

/** Días seguidos en tramos: [{ from, to, zones: [nombres] }]. rows: cierres con fecha y zona_nombre. */
export function getClosedRanges(rows) {
  const byDate = new Map();
  for (const r of rows) byDate.set(r.fecha, [...(byDate.get(r.fecha) || []), r.zona_nombre]);
  const ranges = [];
  for (const date of [...byDate.keys()].sort()) {
    const zones = byDate.get(date).sort();
    const last = ranges.at(-1);
    const follows = last && getLocalDateString(1, new Date(`${last.to}T12:00:00`)) === date && last.zones.join() === zones.join();
    if (follows) last.to = date;
    else ranges.push({ from: date, to: date, zones });
  }
  return ranges;
}

/** Todas las fechas de un tramo, las dos incluidas. */
export function getDates(from, to) {
  const dates = [];
  for (let d = from; d <= to; d = getLocalDateString(1, new Date(`${d}T12:00:00`))) dates.push(d);
  return dates;
}
