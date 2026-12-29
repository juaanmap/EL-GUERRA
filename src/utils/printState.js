// src/utils/printState.js — Qué falta por imprimir, comparando las reservas con lo que ya ha salido en papel
import { getPreparation } from './preparation.js';

export const GONE = 'baja'; // el papel de "ya no viene" también ha salido

/** Resumen corto de lo que lleva el papel. Sin nombres ni notas a la vista: solo sirve para comparar. */
export function fingerprint(b) {
  const prep = getPreparation({ ...b, notes: '' }).map(p => p.text);
  const text = [b.time, b.name, b.pax, b.zone, b.status, b.notes || '', ...prep].join('|');
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193);
    h2 = Math.imul(h2 ^ text.charCodeAt(i), 0x5bd1e995);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

/**
 * tipo 'papel' o 'lista'. rows: [{ reserva_id, turno, tipo, huella, booking }], donde booking es la reserva como está ahora
 * (con date), por si ya es de otro día. Devuelve { fresh: sin imprimir, changed: impresas y cambiadas, gone: impresas que ya no vienen }.
 */
export function getPending(tipo, bookings, rows, { fecha, turno }) {
  const here = rows.filter(r => r.turno === turno);
  const printed = new Map(here.filter(r => r.tipo === tipo).map(r => [r.reserva_id, r]));
  // Quien solo salió en el listado también necesita su papel de cancelada
  if (tipo === 'papel') here.forEach(r => { if (!printed.has(r.reserva_id)) printed.set(r.reserva_id, { ...r, onlyList: true }); });

  const active = bookings.filter(b => b.turno === turno && b.status !== 'Cancelada');
  const activeIds = new Set(active.map(b => b.id));
  const byId = new Map(bookings.map(b => [b.id, b]));
  const isFresh = (row) => !row || row.onlyList || row.huella === GONE;

  const fresh = active.filter(b => isFresh(printed.get(b.id)));
  const changed = active.filter(b => !isFresh(printed.get(b.id)) && printed.get(b.id).huella !== fingerprint(b));
  const gone = [...printed.values()]
    .filter(r => r.huella !== GONE && !activeIds.has(r.reserva_id))
    .map(r => byId.get(r.reserva_id) || r.booking)
    // Si no está en la lista del día y sigue siendo de este turno, es que la lista está por cargar
    .filter(b => b && (b.status === 'Cancelada' || b.turno !== turno || (b.date && b.date !== fecha)));
  return { fresh, changed, gone };
}

/** En papel no sale ningún teléfono, tampoco si alguien lo escribió en las notas: se mira en la app. */
export const hidePhones = (text) => String(text || '').replace(/(?<!\d)(?:(?:\+|00)?34[\s.-]?)?[6789]\d{2}(?:[\s.-]?\d){6}(?!\d)/g, '(teléfono en la app)');
