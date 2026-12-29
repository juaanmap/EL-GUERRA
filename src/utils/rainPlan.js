// src/utils/rainPlan.js — Con lluvia prevista: qué reservas hay fuera y si caben dentro
export const RAIN_ALERT = 50; // % de probabilidad a partir del cual se avisa
const MARK = 'Reubicado lluvia';

const sumPax = (list) => list.reduce((sum, b) => sum + (Number(b.pax) || 0), 0);

/** La lluvia de esas horas si AEMET la da (primeros días); si no, la del día entero. */
export function getRain(day, turno) {
  const own = turno === 'Noche' ? day?.noche : day?.mediodia;
  if (typeof own === 'number') return { percent: own, wholeDay: false };
  return { percent: typeof day?.lluvia === 'number' ? day.lluvia : null, wholeDay: true };
}

/**
 * Reservas de fuera de un turno y un reparto posible por los salones abiertos.
 * Primero los grupos grandes, cada uno en el salón más justo donde quepa entero.
 * zones: [{ name, env, capacity, active }] de ese día.
 */
export function planMove(bookings, zones, date, turno) {
  const service = bookings.filter(b => b.date === date && b.turno === turno && b.status !== 'Cancelada');
  const outdoor = new Set(zones.filter(z => z.env === 'Exterior').map(z => z.name));
  const outside = service.filter(b => outdoor.has(b.zone)).sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
  const indoor = zones.filter(z => z.env !== 'Exterior' && z.active)
    .map(z => ({ name: z.name, free: Math.max(0, (Number(z.capacity) || 0) - sumPax(service.filter(b => b.zone === z.name))) }));

  const left = indoor.map(z => ({ ...z }));
  const target = {};
  for (const b of [...outside].sort((x, y) => y.pax - x.pax)) {
    const room = left.filter(z => z.free >= b.pax).sort((x, y) => x.free - y.free)[0];
    if (!room) continue;
    room.free -= b.pax;
    target[b.id] = room.name;
  }
  return { date, turno, outside, pax: sumPax(outside), indoor, target, unplaced: sumPax(outside.filter(b => !target[b.id])) };
}

/** Turnos con lluvia probable y gente fuera. now: { date, turno } del servicio actual; los ya pasados no salen. */
export function getRainRisks(days, bookings, zonesOf, now) {
  return days.flatMap(day => ['Mediodía', 'Noche']
    .filter(turno => day.fecha > now.date || (day.fecha === now.date && !(turno === 'Mediodía' && now.turno === 'Noche')))
    .map(turno => ({ ...getRain(day, turno), ...planMove(bookings, zonesOf(day.fecha), day.fecha, turno) }))
    .filter(r => r.percent !== null && r.percent >= RAIN_ALERT && r.outside.length > 0));
}

export const addRainNote = (notes) => (notes?.includes(MARK) ? notes : [notes, MARK].filter(Boolean).join(' · '));
