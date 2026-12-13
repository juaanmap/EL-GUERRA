// src/modules/crm.js
import { customerStore } from '../stores/CustomerStore.js';
import { getDB } from './auth.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { isValidPhone } from '../utils/validation.js';
import { TENANT_ID } from '../config.js';

export function initCRM() {
  customerStore.subscribe(() => renderCrmTable());
  setupCRMSearch();
}

function setupCRMSearch() {
  const search = document.getElementById('crm-search');
  search?.addEventListener('input', renderCrmTable);
}

async function lookupCustomer(rawPhone) {
  const clean = rawPhone.replace(/\s+/g, '');
  const alertBox = document.getElementById('crm-alert');
  if (!alertBox) return;
  if (clean.length < 9) { alertBox.classList.add('hidden'); return; }

  let found = customerStore.findByPhone(clean);

  if (!found && isValidPhone(clean)) {
    const db = getDB();
    const { data } = await db
      .from('clientes')
      .select('id, telefono, nombre, visitas, zona_favorita, notas')
      .eq('tenant_id', TENANT_ID)
      .eq('telefono', clean)
      .maybeSingle();

    if (data) {
      found = { id: data.id, phone: data.telefono || '', name: data.nombre || 'Sin nombre',
        visits: data.visitas || 1, favZone: data.zona_favorita || 'La Casona', notes: data.notas || '' };
    }
  }

  if (found) {
    document.getElementById('f-name').value = found.name;
    document.getElementById('f-zone').value = found.favZone;
    const crmNotesInput = document.getElementById('f-crm-notes');
    if (crmNotesInput && !crmNotesInput.value) crmNotesInput.value = found.notes || '';
    alertBox.classList.remove('hidden');
    alertBox.innerHTML = `<strong>Cliente habitual (${found.visits} visitas)</strong> · Suele reservar en <strong>${escapeHTML(found.favZone)}</strong>.<br><span class="text-[11px]">"${escapeHTML(found.notes)}"</span>`;
  } else {
    alertBox.classList.add('hidden');
  }
}

function renderCrmTable() {
  const q = (document.getElementById('crm-search')?.value || '').toLowerCase();
  const filtered = customerStore.getFiltered();

  const tbody = document.getElementById('crm-tbody');
  if (!tbody) return;

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-stone-400 text-sm">Aún no hay clientes guardados.</td></tr>';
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
        <button type="button" data-phone="${escapeHTML(c.phone)}" onclick="quickBookFromCrm(this.dataset.phone)" class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
          Reservar en ${escapeHTML(c.favZone)}
        </button>
      </td>
    </tr>
  `).join('');
}

function quickBookFromCrm(phone) {
  switchTab('servicio');
  const input = document.getElementById('f-phone');
  input.value = phone;
  lookupCustomer(phone);
  showToast('Cliente cargado en recepción');
}

// Expose globally
window.lookupCustomer = lookupCustomer;
window.quickBookFromCrm = quickBookFromCrm;