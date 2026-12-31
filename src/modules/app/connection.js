// src/modules/app/connection.js — Franja de aviso: sin cobertura, apuntes por enviar y apuntes rechazados
import { getPendingOps, getNotices, clearNotices } from '../stock/offlineQueue.js';
import { escapeHTML } from '../../utils/dom.js';
import { formatLocalDateTime, getLocalDateString } from '../../utils/date.js';
import { icon } from '../../utils/icons.js';

const state = { failing: false, stockSavedAt: null, bookings: 'loading' /* 'ready' | 'failed' */ };
let wasLoading = null;

/** true si la última petición no llegó al servidor, aunque el móvil diga que hay red. */
export function isDisconnected() {
  return state.failing || !navigator.onLine;
}

/** Las reservas del día elegido están de camino: todavía no se sabe si hay o no. */
export const areBookingsLoading = () => state.bookings === 'loading' && !isDisconnected();

export function setConnection(partial) {
  Object.assign(state, partial);
  render();
}

function savedAtLabel() {
  const saved = new Date(state.stockSavedAt);
  return getLocalDateString(0, saved) === getLocalDateString()
    ? `de las ${saved.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
    : `del ${formatLocalDateTime(state.stockSavedAt)}`;
}

function notifyLoading() {
  const loading = areBookingsLoading();
  if (loading === wasLoading) return;
  wasLoading = loading;
  document.dispatchEvent(new CustomEvent('bookings:loading-changed'));
}

function render() {
  notifyLoading(); // también al perder o recuperar la red
  const el = document.getElementById('connection-banner');
  if (!el) return;
  const loggedIn = document.getElementById('auth-screen')?.classList.contains('hidden');
  const offline = isDisconnected();
  const ops = getPendingOps();
  const pending = ops.length;
  const stuck = pending > 0 && Date.now() - ops[0].hecho > 20_000;
  const showStatus = offline || stuck;
  const notices = getNotices();

  if (!loggedIn || (!showStatus && notices.length === 0)) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }

  const lines = [];
  if (showStatus) {
    if (offline && state.stockSavedAt) lines.push(`Stock ${savedAtLabel()}.`);
    if (offline && state.bookings !== 'ready') lines.push('Las reservas no se ven sin red.');
    if (pending) {
      lines.push(pending === 1
        ? '1 apunte guardado: se enviará solo.'
        : `${pending} apuntes guardados: se enviarán solos.`);
    }
  }

  el.innerHTML = `
    ${showStatus ? `
      <div class="flex items-center gap-3 p-3.5">
        ${icon('alert', 'w-5 h-5 shrink-0 text-[var(--eg-ochre)]')}
        <div class="flex-1 min-w-0 text-sm text-[var(--eg-ink)]">
          <p class="font-semibold">${offline ? 'Sin cobertura' : 'Apuntes por enviar'}</p>
          ${lines.map(l => `<p>${escapeHTML(l)}</p>`).join('')}
        </div>
        <button type="button" data-connection-action="retry" class="eg-btn-secondary shrink-0 min-h-[44px] px-3 text-sm">Reintentar</button>
      </div>
    ` : ''}
    ${notices.length ? `
      <div class="flex items-start gap-3 p-3.5 ${showStatus ? 'border-t border-[var(--eg-border)]' : ''}">
        <ul class="flex-1 min-w-0 text-sm text-[var(--eg-ink)] space-y-1">
          ${notices.map(n => `<li>${escapeHTML(n)}</li>`).join('')}
        </ul>
        <button type="button" data-connection-action="dismiss" class="eg-btn-secondary shrink-0 min-h-[44px] px-3 text-sm">Entendido</button>
      </div>
    ` : ''}
  `;
  el.classList.remove('hidden');
}

export function initConnection({ onRetry }) {
  document.getElementById('connection-banner')?.addEventListener('click', (e) => {
    const action = e.target.closest('[data-connection-action]')?.dataset.connectionAction;
    if (action === 'retry') onRetry();
    if (action === 'dismiss') clearNotices();
  });
  document.addEventListener('stock:queue', render);
  window.addEventListener('offline', render);
  window.addEventListener('online', render);
}
