// src/modules/admin.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { getDB, getCurrentUserRole } from './auth.js';
import { showToast, escapeHTML, applySavedTheme, toggleDarkMode } from '../utils/dom.js';
import { getLocalDateString } from '../utils/date.js';
import { exportClientsCSV, exportReservasCSV } from '../utils/export.js';
import { TENANT_ID } from '../config.js';
import { switchTab } from './ui.js';

export function initAdmin() {
  zoneStore.subscribe(() => {
    if (getCurrentUserRole() === 'superadmin') renderAdminZones();
  });
  setupAdminTab();
  setupThemeToggle();
  setupAdminPassword();
  setupExportButtons();
}

function setupAdminTab() {
  const adminTab = document.getElementById('tab-admin');
  if (adminTab) {
    adminTab.addEventListener('click', () => {
      if (getCurrentUserRole() === 'superadmin') {
        switchTab('admin');
        renderAdminZones();
        loadAdminUsers();
      }
    });
  }
}

function setupThemeToggle() {
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleDarkMode);
  document.getElementById('btn-header-theme')?.addEventListener('click', toggleDarkMode);
  applySavedTheme();
}

function setupAdminPassword() {
  const form = document.querySelector('#view-admin form');
  form?.addEventListener('submit', handleAdminPasswordUpdate);
}

function setupExportButtons() {
  document.querySelector('[onclick="exportClientesCSV()"]')?.addEventListener('click', () => exportClientesCSV(customerStore.state.customers, getLocalDateString()));
  document.querySelector('[onclick="exportReservasCSV()"]')?.addEventListener('click', () => exportReservasCSV(bookingStore.state.bookings, document.getElementById('service-date').value));
}

export async function loadAdminUsers() {
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;

  const db = getDB();
  const { data, error } = await db
    .from('perfiles')
    .select('id, email, rol, tenant_id, debe_cambiar_password, created_at')
    .order('created_at');

  if (error) {
    tbody.innerHTML = `<tr><td colspan="4" class="py-4 px-4 text-xs text-rose-600">No se pudieron cargar los usuarios: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  if (!data || data.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-4 px-4 text-xs text-stone-400">No hay perfiles registrados.</td></tr>';
    return;
  }

  tbody.innerHTML = data.map(u => `
    <tr class="hover:bg-stone-50">
      <td class="py-3 px-4 font-medium text-stone-900">${escapeHTML(u.email)}</td>
      <td class="py-3 px-4 font-mono text-xs text-stone-500">${escapeHTML(u.tenant_id)}</td>
      <td class="py-3 px-4">
        <span class="text-xs font-bold px-2 py-0.5 rounded-full ${u.rol === 'superadmin' ? 'bg-amber-100 text-amber-900' : 'bg-stone-100 text-stone-700'}">
          ${escapeHTML(String(u.rol || 'sala').toUpperCase())}
        </span>
      </td>
      <td class="py-3 px-4 text-right text-xs text-stone-500">
        ${u.debe_cambiar_password
          ? '<span class="text-amber-700 font-semibold">Pendiente cambio clave</span>'
          : '<span class="text-emerald-700 font-semibold">Clave activa</span>'}
      </td>
    </tr>
  `).join('');
}

export function renderAdminZones() {
  const grid = document.getElementById('admin-zones-grid');
  if (!grid) return;

  grid.innerHTML = zoneStore.state.zones.map(z => `
    <div class="border border-stone-200 rounded-xl p-3 bg-stone-50 space-y-2">
      <div class="flex items-center justify-between">
        <strong class="text-sm text-stone-900">${escapeHTML(z.name)}</strong>
        <span class="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${z.env === 'Exterior' ? 'bg-sky-100 text-sky-800' : 'bg-stone-200 text-stone-700'}">${escapeHTML(z.env)}</span>
      </div>
      <div class="flex items-center gap-2">
        <input type="number" id="cap-zone-${z.id}" value="${z.capacity}" min="1" max="2000" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white" />
        <button type="button" data-zone-id="${z.id}" data-zone-name="${escapeHTML(z.name)}" onclick="saveZoneCapacity(Number(this.dataset.zoneId), this.dataset.zoneName)" class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg whitespace-nowrap">Guardar</button>
      </div>
    </div>
  `).join('');
}

async function saveZoneCapacity(zoneId, zoneName) {
  const newCap = parseInt(document.getElementById(`cap-zone-${zoneId}`).value, 10);
  if (!newCap || newCap < 1) return;

  const zone = zoneStore.state.zones.find(z => z.id === zoneId);
  if (!zone) return;
  const oldCap = zone.capacity;
  zoneStore.updateZoneCapacity(zoneId, newCap);

  const db = getDB();
  const { error } = await db.from('zonas').update({ aforo_orientativo: newCap }).eq('id', zoneId);
  if (error) {
    zoneStore.updateZoneCapacity(zoneId, oldCap);
    showToast('Error guardando aforo: ' + error.message, true);
    return;
  }
  showToast(`Aforo de ${zoneName} actualizado a ${newCap} pax`);
}

async function handleAdminPasswordUpdate(e) {
  e.preventDefault();
  const input = document.getElementById('admin-new-pass');
  const newPassword = input.value;

  const db = getDB();
  const { error } = await db.auth.updateUser({ password: newPassword });
  if (error) {
    showToast('Error al cambiar contraseña: ' + error.message, true);
    return;
  }
  input.value = '';
  showToast('Contraseña actualizada con éxito');
}

// Expose globally
window.saveZoneCapacity = saveZoneCapacity;
window.exportClientesCSV = () => exportClientsCSV(customerStore.state.customers, getLocalDateString());
window.exportReservasCSV = () => exportReservasCSV(bookingStore.state.bookings, document.getElementById('service-date').value);
window.handleAdminPasswordUpdate = handleAdminPasswordUpdate;