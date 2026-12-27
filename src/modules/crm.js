// src/modules/crm.js
import { customerStore } from '../stores/CustomerStore.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { switchTab } from './ui.js';
import { lookupCustomer } from './bookings.js';
import { icon } from '../utils/icons.js';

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
      : 'Aún no hay clientes guardados en el fichero.';
    tbody.innerHTML = `<tr><td colspan="6" class="py-10 text-center text-[var(--eg-ink-muted)] text-xs">${msg}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(c => `
    <tr class="hover:bg-[var(--eg-surface-muted)]/70 transition">
      <td class="py-3 px-4 font-semibold text-[var(--eg-ink)]">${escapeHTML(c.name)}</td>
      <td class="py-3 px-4 font-mono text-xs text-[var(--eg-ink-soft)] tabular-nums">${escapeHTML(c.phone)}</td>
      <td class="py-3 px-4 text-center tabular-nums">
        <span class="bg-[var(--eg-olive-soft)] text-[var(--eg-olive)] font-bold text-xs px-2.5 py-0.5 rounded-full">${c.visits}</span>
      </td>
      <td class="py-3 px-4 font-medium text-[var(--eg-ink-soft)]">${escapeHTML(c.favZone)}</td>
      <td class="py-3 px-4 text-xs text-[var(--eg-ink-muted)]">${escapeHTML(c.notes || '—')}</td>
      <td class="py-3 px-4 text-right">
        <button type="button" data-quick-book="${escapeHTML(c.phone)}" class="eg-btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5">
          <span>Reservar en ${escapeHTML(c.favZone)}</span>
          ${icon('arrowRight', 'w-3.5 h-3.5 text-[var(--eg-accent)]')}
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