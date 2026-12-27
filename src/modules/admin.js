// src/modules/admin.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { getDB, getCurrentUserRole } from './auth.js';
import { showToast, escapeHTML, toggleDarkMode } from '../utils/dom.js';
import { getLocalDateString, normalizeTime } from '../utils/date.js';
import { exportClientsCSV, exportReservasCSV } from '../utils/export.js';
import { icon } from '../utils/icons.js';
import { TENANT_ID } from '../config.js';

export function initAdmin() {
  zoneStore.subscribe(() => {
    if (getCurrentUserRole() === 'superadmin') renderAdminZones();
  });

  document.addEventListener('tab:changed', (e) => {
    if (e.detail?.tab === 'admin' && getCurrentUserRole() === 'superadmin') {
      renderAdminZones();
      loadAdminUsers();
      loadAuditLogs();
    }
  });

  const syncThemeIcons = () => {
    const isDark =
      document.documentElement.classList.contains('dark-mode') ||
      document.body.classList.contains('dark-mode');
    const headerBtn = document.getElementById('btn-header-theme');
    if (headerBtn) {
      headerBtn.innerHTML = icon(isDark ? 'sun' : 'moon', 'w-4 h-4');
      headerBtn.title = isDark ? 'Cambiar a Bistró Día' : 'Cambiar a Turno Noche';
    }
  };

  const handleThemeToggle = () => {
    toggleDarkMode();
    syncThemeIcons();
  };

  syncThemeIcons();
  queueMicrotask(syncThemeIcons);
  document.getElementById('btn-theme-toggle')?.addEventListener('click', handleThemeToggle);
  document.getElementById('btn-header-theme')?.addEventListener('click', handleThemeToggle);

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

  document.getElementById('btn-refresh-audit')?.addEventListener('click', () => loadAuditLogs());
  document.getElementById('audit-action-filter')?.addEventListener('change', () => loadAuditLogs());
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
    tbody.innerHTML = `<tr><td colspan="4" class="py-4 px-4 text-xs text-rose-700">No se pudieron cargar los usuarios: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  if (!data || data.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-4 px-4 text-xs text-[var(--eg-ink-muted)]">No hay perfiles registrados.</td></tr>';
    return;
  }

  tbody.innerHTML = data.map(u => `
    <tr class="hover:bg-[var(--eg-surface-muted)]/70 transition">
      <td class="py-3 px-4 font-semibold text-[var(--eg-ink)]">${escapeHTML(u.email)}</td>
      <td class="py-3 px-4 font-mono text-xs text-[var(--eg-ink-muted)]">${escapeHTML(u.tenant_id)}</td>
      <td class="py-3 px-4">
        <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
          u.rol === 'superadmin'
            ? 'bg-[var(--eg-accent-soft)] text-[var(--eg-accent)]'
            : 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)]'
        }">
          ${escapeHTML(String(u.rol || 'sala').toUpperCase())}
        </span>
      </td>
      <td class="py-3 px-4 text-right text-xs">
        ${u.debe_cambiar_password
          ? '<span class="text-[var(--eg-ochre)] font-semibold">Pendiente cambio clave</span>'
          : '<span class="text-[var(--eg-olive)] font-semibold">Clave activa</span>'}
      </td>
    </tr>
  `).join('');
}

function formatAuditDate(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function describeAuditDiff(row) {
  const prev = row.datos_anteriores || {};
  const next = row.datos_nuevos || {};

  if (row.accion === 'INSERT') {
    const origen = next.origen ? ` · Vía ${next.origen}` : '';
    const notas = next.notas ? ` · "${next.notas}"` : '';
    return `Alta: ${next.personas ?? '?'} pax en ${next.zona || '—'} (${normalizeTime(next.hora)})${origen}${notas}`;
  }

  if (row.accion === 'DELETE') {
    return `Borrado definitivo: ${prev.personas ?? '?'} pax en ${prev.zona || '—'} (${normalizeTime(prev.hora)})`;
  }

  const fields = [
    { key: 'estado', label: 'Estado' },
    { key: 'zona', label: 'Salón' },
    { key: 'personas', label: 'Pax' },
    { key: 'hora', label: 'Hora', fmt: normalizeTime },
    { key: 'fecha', label: 'Fecha' },
    { key: 'turno', label: 'Turno' },
    { key: 'nombre', label: 'Nombre' },
    { key: 'confirmada_wa', label: 'Reconf.', fmt: v => (v ? 'Sí' : 'No') },
    { key: 'notas', label: 'Notas', fmt: v => (v ? `"${v}"` : 'vacío') }
  ];

  const changes = [];
  fields.forEach(({ key, label, fmt }) => {
    const oldVal = fmt ? fmt(prev[key]) : String(prev[key] ?? '');
    const newVal = fmt ? fmt(next[key]) : String(next[key] ?? '');
    if (oldVal !== newVal) {
      changes.push(`${label}: ${oldVal || '—'} → ${newVal || '—'}`);
    }
  });

  return changes.length > 0 ? changes.join(' · ') : 'Actualización sin cambios visibles';
}

function getAuditBadge(row) {
  const nextEstado = row.datos_nuevos?.estado;
  const prevEstado = row.datos_anteriores?.estado;

  if (row.accion === 'INSERT') {
    return { label: 'ALTA', cls: 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]' };
  }
  if (row.accion === 'DELETE') {
    return { label: 'BORRADO', cls: 'bg-rose-200 text-rose-900' };
  }
  if (nextEstado === 'Cancelada' && prevEstado !== 'Cancelada') {
    return { label: 'CANCELADA', cls: 'bg-rose-100 text-rose-800' };
  }
  if (prevEstado === 'Cancelada' && nextEstado !== 'Cancelada') {
    return { label: 'REACTIVADA', cls: 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]' };
  }
  return { label: 'EDICIÓN', cls: 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]' };
}

export async function loadAuditLogs() {
  const tbody = document.getElementById('admin-audit-tbody');
  if (!tbody) return;

  tbody.innerHTML = '<tr><td colspan="5" class="py-6 px-4 text-center text-[var(--eg-ink-muted)]">Cargando historial...</td></tr>';

  const actionFilter = document.getElementById('audit-action-filter')?.value || 'TODOS';
  const db = getDB();

  let query = db
    .from('audit_logs')
    .select('id, accion, usuario_email, datos_anteriores, datos_nuevos, created_at')
    .eq('tenant_id', TENANT_ID)
    .order('created_at', { ascending: false })
    .limit(40);

  if (actionFilter !== 'TODOS') {
    query = query.eq('accion', actionFilter);
  }

  const { data, error } = await query;

  if (error) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-4 px-4 text-rose-700">No se pudo cargar la auditoría: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  if (!data || data.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="py-6 px-4 text-center text-[var(--eg-ink-muted)]">No hay movimientos registrados todavía.</td></tr>';
    return;
  }

  tbody.innerHTML = data.map(row => {
    const ref = row.datos_nuevos || row.datos_anteriores || {};
    const badge = getAuditBadge(row);
    const diffText = describeAuditDiff(row);
    const serviceInfo = [ref.fecha, ref.turno].filter(Boolean).join(' · ');

    return `
      <tr class="hover:bg-[var(--eg-surface-muted)]/70 transition">
        <td class="py-2.5 px-4 font-mono text-[var(--eg-ink-muted)] whitespace-nowrap tabular-nums">${escapeHTML(formatAuditDate(row.created_at))}</td>
        <td class="py-2.5 px-4 text-[var(--eg-ink-soft)] font-medium whitespace-nowrap">${escapeHTML(row.usuario_email || 'sistema')}</td>
        <td class="py-2.5 px-4 whitespace-nowrap">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${badge.cls}">${badge.label}</span>
        </td>
        <td class="py-2.5 px-4">
          <div class="font-semibold text-[var(--eg-ink)]">${escapeHTML(ref.nombre || 'Sin nombre')}</div>
          ${serviceInfo ? `<div class="text-[11px] text-[var(--eg-ink-muted)]">${escapeHTML(serviceInfo)}</div>` : ''}
        </td>
        <td class="py-2.5 px-4 text-[var(--eg-ink-soft)]">${escapeHTML(diffText)}</td>
      </tr>
    `;
  }).join('');
}

export function renderAdminZones() {
  const grid = document.getElementById('admin-zones-grid');
  if (!grid) return;

  grid.innerHTML = zoneStore.zones.map(z => `
    <div class="eg-card-muted p-3.5 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <strong class="font-display text-sm font-semibold text-[var(--eg-ink)]">${escapeHTML(z.name)}</strong>
        <span class="eg-label px-1.5 py-0.5 rounded bg-[var(--eg-surface)] border border-[var(--eg-border)]">${escapeHTML(z.env)}</span>
      </div>
      <div class="flex items-center gap-2">
        <input type="number" id="cap-zone-${z.id}" value="${z.capacity}" min="1" max="2000" class="eg-input w-full px-2.5 py-1.5 text-xs font-bold tabular-nums" />
        <button type="button" data-save-zone-id="${z.id}" data-save-zone-name="${escapeHTML(z.name)}" class="eg-btn-primary text-xs px-3 py-1.5 whitespace-nowrap">Guardar</button>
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