// src/utils/date.js

export function getLocalDateString(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeTime(timeStr) {
  return String(timeStr || '').trim().slice(0, 5);
}

export function calculateDaysLeft(expiryStr) {
  if (!expiryStr) return 0;
  const cleanDate = String(expiryStr).slice(0, 10);
  const today = new Date();
  today.setHours(12, 0, 0, 0); // mediodía local: evita cruce de medianoche / DST
  const exp = new Date(`${cleanDate}T12:00:00`);
  if (Number.isNaN(exp.getTime())) return 0;
  return Math.max(0, Math.ceil((exp - today) / (1000 * 60 * 60 * 24)));
}

export function formatTimeForDisplay(timeStr) {
  return normalizeTime(timeStr);
}