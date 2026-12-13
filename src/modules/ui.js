// src/modules/ui.js — Funciones globales de UI (tabs, modales, etc.)
import { getCurrentUserRole } from './auth.js';
import { renderAdminZones, loadAdminUsers } from './admin.js';

/**
 * Cambia la vista activa (tabs de navegación)
 */
export function switchTab(tab) {
  ['servicio', 'crm', 'stock', 'admin'].forEach(t => {
    const view = document.getElementById('view-' + t);
    const btn = document.getElementById('tab-' + t);
    if (!view || !btn) return;

    view.classList.toggle('hidden', t !== tab);
    if (t === 'admin' && getCurrentUserRole() !== 'superadmin') {
      btn.classList.add('hidden');
      return;
    }

    btn.className = t === tab
      ? 'px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white shadow transition flex items-center gap-1.5'
      : `px-3.5 py-1.5 rounded-lg ${t === 'admin' ? 'text-amber-300' : 'text-stone-300'} hover:text-white transition flex items-center gap-1.5`;
  });

  if (tab === 'admin' && getCurrentUserRole() === 'superadmin') {
    renderAdminZones();
    loadAdminUsers();
  }
}

/**
 * Cierra el modal de WhatsApp
 */
export function closeWaSimulator() {
  document.getElementById('wa-modal')?.classList.add('hidden');
}

/**
 * Cierra el modal de lluvia
 */
export function closeRainModal() {
  document.getElementById('rain-modal')?.classList.add('hidden');
}

/**
 * Cierra el modal de edición
 */
export function closeEditModal() {
  document.getElementById('edit-modal')?.classList.add('hidden');
}

/**
 * Inicializa listeners globales (Escape para cerrar modales)
 */
export function initGlobalUI() {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeWaSimulator();
      closeRainModal();
      closeEditModal();
    }
  });
}

// Expose globally for inline onclick handlers
window.switchTab = switchTab;
window.closeWaSimulator = closeWaSimulator;
window.closeRainModal = closeRainModal;
window.closeEditModal = closeEditModal;