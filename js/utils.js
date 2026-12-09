// Utilidades: sanitización y validación.
function escapeHTML(str) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;', '=': '&#61;', '/': '&#47;' };
  return String(str ?? '').replace(/[&<>"'`=\/]/g, ch => map[ch]);
}
const esc = escapeHTML;

function normPhone(raw) {
  return String(raw ?? '').replace(/[\s\-().]/g, '').replace(/^(\+|00)34/, '');
}
function isValidPhone(p) { return /^[6-9]\d{8}$/.test(p); }
function isValidTime(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function inIntRange(n, min, max) { return Number.isInteger(n) && n >= min && n <= max; }

// Devuelve '' si es válido, o el mensaje de error para mostrar.
function validateBooking({ phone, name, time, pax, notes }) {
  const L = APP_CONFIG.limits;
  if (!isValidPhone(normPhone(phone))) return 'Teléfono no válido: 9 dígitos que empiecen por 6, 7, 8 o 9.';
  if (!name || name.length < 2 || name.length > L.nameMax) return `El nombre debe tener entre 2 y ${L.nameMax} caracteres.`;
  if (!isValidTime(time)) return 'Hora no válida (formato HH:MM).';
  if (!inIntRange(pax, L.paxMin, L.paxMax)) return `Comensales: entre ${L.paxMin} y ${L.paxMax}.`;
  if ((notes || '').length > L.notesMax) return `Las notas admiten ${L.notesMax} caracteres como máximo.`;
  return '';
}
function validateStockBatch({ name, location, boxes, expiry }) {
  const L = APP_CONFIG.limits;
  if (!name || name.length < 2 || name.length > L.nameMax) return `Producto: entre 2 y ${L.nameMax} caracteres.`;
  if (!location || location.length < 2 || location.length > 60) return 'Ubicación: entre 2 y 60 caracteres.';
  if (!inIntRange(boxes, L.boxesMin, L.boxesMax)) return `Cajas: entre ${L.boxesMin} y ${L.boxesMax}.`;
  if (!isValidDate(expiry)) return 'Fecha de caducidad no válida.';
  const today = new Date().toISOString().slice(0, 10);
  const max = new Date(); max.setFullYear(max.getFullYear() + 10);
  if (expiry < today) return 'Ese lote ya está caducado.';
  if (expiry > max.toISOString().slice(0, 10)) return 'La caducidad no puede superar los 10 años.';
  return '';
}
