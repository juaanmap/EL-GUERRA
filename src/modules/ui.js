// src/modules/ui.js — Navegación entre vistas y cierre unificado de modales
import { getCurrentUserRole } from './auth.js';

const MODAL_IDS = {
  wa: 'wa-modal',
  rain: 'rain-modal',
  edit: 'edit-modal'
};

export function switchTab(tab) {
  ['servicio', 'crm', 'stock', 'admin'].forEach(t => {
    const view = document.getElementById('view-' + t);
    const btn = document.getElementById('tab-' + t);
    if (!view || !btn) return;

    if (t === 'admin' && getCurrentUserRole() !== 'superadmin') {
      view.classList.add('hidden');
      btn.classList.add('hidden');
      return;
    }

    view.classList.toggle('hidden', t !== tab);
    btn.className = t === tab
      ? 'px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white shadow transition flex items-center gap-1.5'
      : `px-3.5 py-1.5 rounded-lg ${t === 'admin' ? 'text-amber-300' : 'text-stone-300'} hover:text-white transition flex items-center gap-1.5`;
  });

  document.dispatchEvent(new CustomEvent('tab:changed', { detail: { tab } }));
}

export function closeModal(name) {
  const id = MODAL_IDS[name];
  if (!id) return;
  const el = document.getElementById(id);
  if (!el || el.classList.contains('hidden')) return;
  el.classList.add('hidden');
  document.dispatchEvent(new CustomEvent('modal:closed', { detail: { modal: name } }));
}

export function closeWaSimulator() { closeModal('wa'); }
export function closeRainModal() { closeModal('rain'); }
export function closeEditModal() { closeModal('edit'); }

export function initGlobalUI() {
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal('wa');
      closeModal('rain');
      closeModal('edit');
    }
  });
}