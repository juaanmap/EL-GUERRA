// src/modules/crm.js
import { customerStore } from '../stores/CustomerStore.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { switchTab } from './ui.js';
import { lookupCustomer } from './bookings.js';
import { emptyStateHTML, focusBookingForm, toggleBookingForm } from '../utils/emptyState.js';
import { icon } from '../utils/icons.js';
import { debounce } from '../utils/text.js';

const PAGE_SIZE = 50;
let visibleCount = PAGE_SIZE;

export function initCRM() {
  customerStore.subscribe(() => renderCrmTable());

  const search = document.getElementById('crm-search');
  search?.addEventListener('input', debounce(() => {
    visibleCount = PAGE_SIZE;
    customerStore.setSearchQuery(search.value.trim());
  }));

  const handleQuickBook = (e) => {
    const emptyBtn = e.target.closest('[data-empty-action]');
    if (emptyBtn?.dataset.emptyAction === 'clear-crm-search') {
      if (search) search.value = '';
      customerStore.setSearchQuery('');
      return;
    }
    if (emptyBtn) {
      switchTab('servicio');
      focusBookingForm();
      return;
    }

    const btn = e.target.closest('[data-quick-book]');
    if (!btn) return;
    quickBookFromCrm(btn.dataset.quickBook);
  };

  document.getElementById('crm-tbody')?.addEventListener('click', handleQuickBook);
  document.getElementById('crm-mobile-list')?.addEventListener('click', handleQuickBook);

  document.getElementById('crm-load-more')?.addEventListener('click', (e) => {
    if (!e.target.closest('button')) return;
    visibleCount += PAGE_SIZE;
    renderCrmTable();
  });

  renderCrmTable();
}

function renderLoadMore(shown, total) {
  const wrap = document.getElementById('crm-load-more');
  if (!wrap) return;
  wrap.classList.toggle('hidden', total === 0);
  wrap.innerHTML = `
    <span class="text-xs text-[var(--eg-ink-muted)] tabular-nums">Mostrando ${shown} de ${total} clientes</span>
    ${shown < total ? '<button type="button" class="eg-btn-secondary min-h-[40px] text-xs px-4 py-2">Cargar más</button>' : ''}
  `;
}

function renderCrmTable() {
  const matches = customerStore.getFiltered();
  const filtered = matches.slice(0, visibleCount);
  const tbody = document.getElementById('crm-tbody');
  const mobileList = document.getElementById('crm-mobile-list');
  if (!tbody && !mobileList) return;
  renderLoadMore(filtered.length, matches.length);

  if (filtered.length === 0) {
    const empty = customerStore.searchQuery
      ? emptyStateHTML({ text: 'Ningún cliente coincide con la búsqueda.', action: 'clear-crm-search', label: 'Limpiar búsqueda' })
      : emptyStateHTML({ text: 'Aún no hay clientes. Se guardan solos al apuntar una reserva.', action: 'new-booking', label: 'Nueva reserva', iconName: 'users' });
    if (tbody) tbody.innerHTML = `<tr><td colspan="6">${empty}</td></tr>`;
    if (mobileList) mobileList.innerHTML = empty;
    return;
  }

  if (tbody) {
    tbody.innerHTML = filtered.map(c => `
      <tr class="hover:bg-[var(--eg-surface-muted)]/70 transition">
        <td class="py-3 px-4 font-semibold text-[var(--eg-ink)]">${escapeHTML(c.name)}</td>
        <td class="py-3 px-4 font-mono text-xs text-[var(--eg-ink-soft)] tabular-nums">${escapeHTML(c.phone)}</td>
        <td class="py-3 px-4 text-center tabular-nums">
          <span class="bg-[var(--eg-olive-soft)] text-[var(--eg-olive)] font-bold text-xs px-2.5 py-0.5 rounded-full">${Number(c.visits)}</span>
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

  if (mobileList) {
    mobileList.innerHTML = filtered.map(c => `
      <div class="p-3.5 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-semibold text-sm text-[var(--eg-ink)] truncate">${escapeHTML(c.name)}</p>
            <p class="font-mono text-xs text-[var(--eg-ink-muted)] mt-0.5 tabular-nums">${escapeHTML(c.phone)}</p>
          </div>
          <span class="shrink-0 bg-[var(--eg-olive-soft)] text-[var(--eg-olive)] font-bold text-xs px-2.5 py-0.5 rounded-full tabular-nums">
            ${Number(c.visits)} ${c.visits === 1 ? 'visita' : 'visitas'}
          </span>
        </div>

        ${c.notes ? `<p class="text-xs text-[var(--eg-ink-soft)] bg-[var(--eg-surface-muted)] px-2.5 py-1.5 rounded-lg border border-[var(--eg-border)]">${escapeHTML(c.notes)}</p>` : ''}

        <button type="button" data-quick-book="${escapeHTML(c.phone)}" class="eg-btn-secondary min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 text-xs px-3 py-2">
          <span>Reservar en ${escapeHTML(c.favZone)}</span>
          ${icon('arrowRight', 'w-3.5 h-3.5 text-[var(--eg-accent)]')}
        </button>
      </div>
    `).join('');
  }
}

function quickBookFromCrm(phone) {
  switchTab('servicio');
  toggleBookingForm(true);
  const input = document.getElementById('f-phone');
  if (input) {
    input.value = phone;
    lookupCustomer(phone);
  }
  document.getElementById('f-time')?.focus();
  showToast('Cliente cargado en recepción');
}
