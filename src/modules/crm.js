// src/modules/crm.js
import { customerStore } from '../stores/CustomerStore.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { switchTab } from './ui.js';
import { lookupCustomer } from './bookings.js';

export function initCRM() {
  customerStore.subscribe(() => renderCrmTable());

  const search = document.getElementById('crm-search');
  search?.addEventListener('input', (e) => {
    customerStore.setSearchQuery(e.target.value.trim());
  });

  document.getElementById('crm-tbody')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick-book]');
    if (!btn) return;
    quickBookFromCrm(btn.dataset.quickBook);
  });

  renderCrmTable();
}

function renderCrmTable() {
  const filtered = customerStore.getFiltered();
  const tbody = document.getElementById('crm-tbody');
  if (!tbody) return;

  if (filtered.length === 0) {
    const msg = customerStore.searchQuery
      ? 'Ningún cliente coincide con la búsqueda.'
      : 'Aún no hay clientes guardados.';
    tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-stone-400 text-sm">${msg}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(c => `
    <tr class="hover:bg-stone-50">
      <td class="py-3 px-4 font-semibold text-stone-900">${escapeHTML(c.name)}</td>
      <td class="py-3 px-4 font-mono text-xs text-stone-600">${escapeHTML(c.phone)}</td>
      <td class="py-3 px-4 text-center"><span class="bg-emerald-100 text-emerald-800 font-bold text-xs px-2 py-0.5 rounded-full">${c.visits}</span></td>
      <td class="py-3 px-4 font-medium text-stone-700">${escapeHTML(c.favZone)}</td>
      <td class="py-3 px-4 text-xs text-stone-600">${escapeHTML(c.notes)}</td>
      <td class="py-3 px-4 text-right">
        <button type="button" data-quick-book="${escapeHTML(c.phone)}" class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
          Reservar en ${escapeHTML(c.favZone)}
        </button>
      </td>
    </tr>
  `).join('');
}

function quickBookFromCrm(phone) {
  switchTab('servicio');
  const input = document.getElementById('f-phone');
  if (input) {
    input.value = phone;
    lookupCustomer(phone);
  }
  document.getElementById('f-time')?.focus();
  showToast('Cliente cargado en recepción');
}