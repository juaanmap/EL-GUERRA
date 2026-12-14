// src/modules/admin.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { getDB, getCurrentUserRole } from './auth.js';
import { showToast, escapeHTML, toggleDarkMode } from '../utils/dom.js';
import { getLocalDateString } from '../utils/date.js';
import { exportClientsCSV, exportReservasCSV } from '../utils/export.js';

export function initAdmin() {
  zoneStore.subscribe(() => {
    if (getCurrentUserRole() === 'superadmin') renderAdminZones();
  });

  document.addEventListener('tab:changed', (e) => {
    if (e.detail?.tab === 'admin' && getCurrentUserRole() === 'superadmin') {
      renderAdminZones();
      loadAdminUsers();
    }
  });

  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleDarkMode);
  document.getElementById('btn-header-theme')?.addEventListener('click', toggleDarkMode);

  document.getElementById('admin-password-form')?.addEventListener('submit', handleAdminPasswordUpdate);

  document.getElementById('btn-export-clientes')?.addEventListener('click', () => {
    exportClientsCSV(customerStore.customers, getLocalDateString());
  });

  document.getElementById('btn-export-reservas')?.addEventListener('click', () => {
    const dateStr = document.getElementById('service-date')?.value || getLocalDateString();
    exportReservasCSV(bookingStore.bookings, dateStr);
  });

  document.getElementById('admin-zones-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-save-zone-id]');
    if (!btn) return;
    saveZoneCapacity(Number(btn.dataset.saveZoneId), btn.dataset.saveZoneName);
  });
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

  grid.innerHTML = zoneStore.zones.map(z => `
    <div class="border border-stone-200 rounded-xl p-3 bg-stone-50 space-y-2">
      <div class="flex items-center justify-between">
        <strong class="text-sm text-stone-900">${escapeHTML(z.name)}</strong>
        <span class="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${z.env === 'Exterior' ? 'bg-sky-100 text-sky-800' : 'bg-stone-200 text-stone-700'}">${escapeHTML(z.env)}</span>
      </div>
      <div class="flex items-center gap-2">
        <input type="number" id="cap-zone-${z.id}" value="${z.capacity}" min="1" max="2000" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white" />
        <button type="button" data-save-zone-id="${z.id}" data-save-zone-name="${escapeHTML(z.name)}" class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg whitespace-nowrap">Guardar</button>
      </div>
    </div>
  `).join('');
}

async function saveZoneCapacity(zoneId, zoneName) {
  const newCap = parseInt(document.getElementById(`cap-zone-${zoneId}`)?.value, 10);
  if (!Number.isFinite(newCap) || newCap < 1 || newCap > 2000) {
    showToast('Introduce un aforo válido (1 a 2000)', true);
    return;
  }

  const zone = zoneStore.zones.find(z => z.id === zoneId);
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

  if (newPassword.length < 8) {
    showToast('La contraseña debe tener al menos 8 caracteres', true);
    return;
  }

  const db = getDB();
  const { error } = await db.auth.updateUser({ password: newPassword });
  if (error) {
    showToast('Error al cambiar contraseña: ' + error.message, true);
    return;
  }
  input.value = '';
  showToast('Contraseña actualizada con éxito');
}