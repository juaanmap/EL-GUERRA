// src/utils/date.js

export function getLocalDateString(offsetDays = 0, from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeTime(timeStr) {
  return String(timeStr || '').trim().slice(0, 5);
}

// Días hasta la caducidad: 0 = caduca hoy (aún válido), negativo = ya caducado
export function calculateDaysLeft(expiryStr) {
  if (!expiryStr) return 0;
  const cleanDate = String(expiryStr).slice(0, 10);
  const today = new Date();
  today.setHours(12, 0, 0, 0); // mediodía local: evita cruce de medianoche / DST
  const exp = new Date(`${cleanDate}T12:00:00`);
  if (Number.isNaN(exp.getTime())) return 0;
  // round: con cambio de hora un día dura 23 o 25 h
  return Math.round((exp - today) / (1000 * 60 * 60 * 24));
}

export function formatTimeForDisplay(timeStr) {
  return normalizeTime(timeStr);
}

/** Fecha y hora de la base de datos (UTC) en la hora del móvil: "28/12 14:30". */
export function formatLocalDateTime(isoString) {
  const d = new Date(isoString);
  if (!isoString || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
}
