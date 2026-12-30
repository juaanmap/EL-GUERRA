// src/modules/ui.js — Navegación Sidebar PC + Barra Móvil y cierre de modales
import { getCurrentUserRole } from './auth.js';
import { scrollMode } from '../utils/dom.js';

const MODAL_IDS = {
  wa: 'wa-modal',
  rain: 'rain-modal',
  edit: 'edit-modal',
  'stock-sheet': 'stock-sheet-modal',
  shortcuts: 'shortcuts-modal',
  relevo: 'relevo-modal',
  weather: 'weather-modal',
  problem: 'problem-modal',
};

const TAB_META = {
  servicio: { short: 'Servicio', title: 'Servicio y Salas', subtitle: 'Cuadrante diario, salones y lista de espera' },
  stock: { short: 'Stock', title: 'Stock y Bodega', subtitle: 'Almacén, lista semanal y proveedores' },
  crm: { short: 'Clientes', title: 'Clientes CRM', subtitle: 'Fichero de habituales, preferencias y alergias' },
  admin: { short: 'Dirección', title: 'Dirección', subtitle: 'Aforos, equipo, auditoría y copias de seguridad' },
};

export function switchTab(tab) {
  const safeTab = tab === 'admin' && getCurrentUserRole() !== 'superadmin' ? 'servicio' : tab;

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

    const isActive = t === safeTab;
    view.classList.toggle('hidden', !isActive);
    btn?.classList.toggle('is-active', isActive);
    mobBtn?.classList.toggle('is-active', isActive);
  });

  const meta = TAB_META[safeTab];
  const titleEl = document.getElementById('topbar-page-title');
  const subEl = document.getElementById('topbar-page-subtitle');
  if (meta && titleEl) {
    const [mobile, desktop] = titleEl.children;
    mobile.textContent = meta.short;
    desktop.textContent = meta.title;
  }
  if (meta && subEl) subEl.textContent = meta.subtitle;

  window.scrollTo({ top: 0, behavior: scrollMode() });
  document.dispatchEvent(new CustomEvent('tab:changed', { detail: { tab: safeTab } }));
}

export function closeModal(name) {
  const id = MODAL_IDS[name];
  if (!id) return;
  const el = document.getElementById(id);
  if (!el || el.classList.contains('hidden')) return;
  el.classList.add('hidden');
  document.dispatchEvent(new CustomEvent('modal:closed', { detail: { modal: name } }));
}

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
      closeModal('stock-sheet');
      closeModal('shortcuts');
      closeModal('relevo');
      closeModal('weather');
      closeModal('problem');
    }
  });
}