// src/modules/app/shortcuts.js — Atajos de teclado para el PC de recepción
import { switchTab } from './ui.js';
import { setTurno } from '../servicio/bookings.js';
import { zoneStore } from '../../stores/ZoneStore.js';
import { isModalOpen } from '../../utils/dom.js';
import { focusBookingForm } from '../../utils/emptyState.js';

const SEARCH_BY_VIEW = { servicio: 'booking-search', stock: 'stock-almacen-search', crm: 'crm-search' };

const isVisible = (id) => {
  const el = document.getElementById(id);
  return Boolean(el) && !el.classList.contains('hidden');
};

function focusSearch() {
  const view = Object.keys(SEARCH_BY_VIEW).find(v => isVisible(`view-${v}`));
  const input = document.getElementById(SEARCH_BY_VIEW[view]);
  input?.focus();
  input?.select();
}

const ACTIONS = {
  n: () => { switchTab('servicio'); focusBookingForm(); },
  b: focusSearch,
  '/': focusSearch,
  t: () => {
    switchTab('servicio');
    const next = zoneStore.currentTurno === 'Mediodía' ? 'Noche' : 'Mediodía';
    if (!document.getElementById(next === 'Noche' ? 'btn-noche' : 'btn-mediodia')?.disabled) setTurno(next);
  },
  p: () => document.getElementById('btn-print')?.click(),
  1: () => switchTab('servicio'),
  2: () => switchTab('stock'),
  3: () => switchTab('crm'),
  4: () => switchTab('admin'),
  '?': openHelp,
};

function openHelp() {
  document.getElementById('shortcuts-modal')?.classList.remove('hidden');
}

export function initShortcuts() {
  document.getElementById('btn-shortcuts')?.addEventListener('click', openHelp);

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;
    if (e.target.closest?.('input, select, textarea, [contenteditable="true"]')) return;
    if (isModalOpen() || isVisible('auth-screen')) return; // ventana abierta o sin sesión
    const action = ACTIONS[e.key.toLowerCase()];
    if (!action) return;
    e.preventDefault();
    action();
  });
}
