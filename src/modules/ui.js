// src/modules/ui.js — Navegación híbrida (PC + App Móvil) y cierre unificado de modales
import { getCurrentUserRole } from './auth.js';

const MODAL_IDS = {
  wa: 'wa-modal',
  rain: 'rain-modal',
  edit: 'edit-modal',
  invoice: 'stock-invoice-modal',
};

export function switchTab(tab) {
  ['servicio', 'crm', 'stock', 'admin'].forEach(t => {
    const view = document.getElementById('view-' + t);
    const btn = document.getElementById('tab-' + t);
    const mobBtn = document.getElementById('mobile-tab-' + t);
    if (!view) return;

    if (t === 'admin' && getCurrentUserRole() !== 'superadmin') {
      view.classList.add('hidden');
      btn?.classList.add('hidden');
      mobBtn?.classList.add('hidden');
      return;
    }

    const isActive = t === tab;
    view.classList.toggle('hidden', !isActive);

    if (btn) {
      btn.className = isActive
        ? 'px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white shadow transition flex items-center gap-1.5'
        : `px-3.5 py-1.5 rounded-lg ${t === 'admin' ? 'text-amber-300' : 'text-stone-300'} hover:text-white transition flex items-center gap-1.5`;
    }

    if (mobBtn) {
      mobBtn.className = isActive
        ? 'flex-1 flex flex-col items-center justify-center py-2 text-[11px] font-bold text-emerald-400 transition relative'
        : 'flex-1 flex flex-col items-center justify-center py-2 text-[11px] font-semibold text-stone-400 hover:text-white transition relative';
    }
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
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
      closeModal('invoice');
    }
  });
}