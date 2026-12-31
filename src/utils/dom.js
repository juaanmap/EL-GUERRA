// src/utils/dom.js
import { icon } from './icons.js';

let toastTimer = null;

export function escapeHTML(str) {
  return String(str ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[m]);
}

export function showToast(msg, isError = false) {
  const t = document.getElementById('toast');
  if (!t) return;
  if (toastTimer) clearTimeout(toastTimer);
  t.textContent = msg;
  t.style.backgroundColor = isError ? '#be123c' : '#1c1917';
  t.style.color = '#ffffff';
  t.classList.remove('opacity-0');
  toastTimer = setTimeout(() => {
    t.classList.add('opacity-0');
    toastTimer = null;
  }, isError ? 6000 : 3500);
}

/**
 * Fallo técnico (red, base de datos): avisa en pantalla y lo manda a la caja negra.
 * Para avisos de validación o de negocio, usar showToast(msg, true).
 */
export function showError(context, error, origen = 'operacion') {
  const reason = error?.message || String(error || 'error desconocido');
  showToast(`${context}: ${reason}`, true);
  document.dispatchEvent(new CustomEvent('app:error', { detail: { context, reason, origen, code: error?.code || '' } }));
}

/** Hay una ventana abierta delante. */
export const isModalOpen = () => Boolean(document.querySelector('.eg-modal:not(.hidden), #force-password-modal:not(.hidden)'));

export function applySavedTheme() {
  const isDark = localStorage.getItem('elguerra_dark_mode') === 'true';
  document.body.classList.toggle('dark-mode', isDark);
  updateThemeButtons(isDark);
}

export function toggleDarkMode() {
  const isDark = !document.body.classList.contains('dark-mode');
  document.body.classList.toggle('dark-mode', isDark);
  localStorage.setItem('elguerra_dark_mode', isDark);
  updateThemeButtons(isDark);
  showToast(isDark ? 'Modo noche activado' : 'Modo día activado');
}

function updateThemeButtons(isDark) {
  const adminBtn = document.getElementById('btn-theme-toggle');
  if (adminBtn) {
    adminBtn.innerHTML = `${icon(isDark ? 'sun' : 'moon', 'w-4 h-4 inline-block mr-1.5')}${isDark ? 'Cambiar a modo día' : 'Activar modo noche'}`;
  }
  const headerBtn = document.getElementById('btn-header-theme');
  if (headerBtn) {
    headerBtn.innerHTML = icon(isDark ? 'sun' : 'moon', 'w-4 h-4');
    headerBtn.title = isDark ? 'Cambiar a modo día' : 'Cambiar a modo noche';
  }
}

export function syncZoneSelects(zones) {
  const formSelect = document.getElementById('f-zone');
  const editSelect = document.getElementById('edit-zone');

  if (formSelect) {
    const prev = formSelect.value;
    formSelect.innerHTML = zones.map(z =>
      `<option value="${escapeHTML(z.name)}">${escapeHTML(z.name)} (${escapeHTML(z.env)}${z.active ? '' : ' · CERRADA'})</option>`
    ).join('');
    if (prev && zones.some(z => z.name === prev)) formSelect.value = prev;
  }

  if (editSelect) {
    const prevEdit = editSelect.value;
    editSelect.innerHTML = zones.map(z =>
      `<option value="${escapeHTML(z.name)}">${escapeHTML(z.name)}${z.active ? '' : ' (Cerrada)'}</option>`
    ).join('');
    if (prevEdit && zones.some(z => z.name === prevEdit)) editSelect.value = prevEdit;
  }
}

export function createRateLimiter() {
  const MAX_ATTEMPTS = 5;
  const WINDOW_MS = 15 * 60 * 1000; // 15 min

  function checkRateLimit(email) {
    const key = `rl:${email.toLowerCase()}`;
    const data = JSON.parse(localStorage.getItem(key) || '{"count":0,"reset":0}');
    const now = Date.now();
    if (now > data.reset) {
      data.count = 0;
      data.reset = now + WINDOW_MS;
    }
    return { allowed: data.count < MAX_ATTEMPTS, waitMin: Math.ceil((data.reset - now) / 60000) };
  }

  function recordFailedAttempt(email) {
    const key = `rl:${email.toLowerCase()}`;
    const data = JSON.parse(localStorage.getItem(key) || '{"count":0,"reset":0}');
    const now = Date.now();
    if (now > data.reset) {
      data.count = 0;
      data.reset = now + WINDOW_MS;
    }
    data.count++;
    localStorage.setItem(key, JSON.stringify(data));
  }

  function clearRateLimit(email) {
    localStorage.removeItem(`rl:${email.toLowerCase()}`);
  }

  return { checkRateLimit, recordFailedAttempt, clearRateLimit };
}

/** Desplazamiento suave, salvo para quien ha pedido menos movimiento en su aparato. */
export const scrollMode = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
