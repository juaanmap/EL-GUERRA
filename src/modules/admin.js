// src/modules/admin.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { getDB, getCurrentUserRole } from './auth.js';
import { loadStockData } from './stock/stockApi.js';
import { logAppEvent } from '../utils/logger.js';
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
      loadDailyReport();
      loadAppLogs();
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

  // Salud diaria IA y ajustes de ratio
  document.getElementById('btn-refresh-health')?.addEventListener('click', () => loadDailyReport());
  document.getElementById('admin-daily-report-body')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-apply-ratio-id]');
    if (!btn || btn.disabled) return;
    applySuggestedRatio(
      Number(btn.dataset.applyRatioId),
      parseFloat(btn.dataset.applyRatioVal),
      btn.dataset.applyRatioName || 'Bebida',
      btn
    );
  });

  // Caja negra (app_logs)
  document.getElementById('btn-refresh-logs')?.addEventListener('click', () => loadAppLogs());
  document.getElementById('logs-status-filter')?.addEventListener('change', () => loadAppLogs());
  document.getElementById('btn-resolve-all-logs')?.addEventListener('click', () => resolveAllAppLogs());
  document.getElementById('btn-test-app-log')?.addEventListener('click', async () => {
    const stamp = new Date().toLocaleTimeString('es-ES');
    await logAppEvent({
      nivel: 'warn',
      origen: 'prueba_superadmin',
      mensaje: `Prueba manual de caja negra (${stamp})`,
      detalle: { origen_boton: 'superadmin', ok: true },
    });
    showToast('Registro de prueba enviado');
    loadAppLogs();
  });

  document.getElementById('admin-logs-tbody')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-resolve-log-id]');
    if (!btn || btn.disabled) return;
    resolveAppLog(Number(btn.dataset.resolveLogId));
  });

  // Auditoría de reservas
  document.getElementById('btn-refresh-audit')?.addEventListener('click', () => loadAuditLogs());
  document.getElementById('audit-action-filter')?.addEventListener('change', () => loadAuditLogs());
}

// ==================== PARTE DIARIO DE SALUD Y MEJORAS ====================
function formatReportDate(isoDate) {
  if (!isoDate) return '—';
  try {
    const d = new Date(isoDate + 'T12:00:00');
    return new Intl.DateTimeFormat('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(d);
  } catch {
    return isoDate;
  }
}

export async function loadDailyReport() {
  const container = document.getElementById('admin-daily-report-body');
  if (!container) return;

  container.innerHTML = '<p class="text-xs text-[var(--eg-ink-muted)] py-2">Cargando último parte diario...</p>';

  const db = getDB();
  const { data, error } = await db
    .from('daily_reports')
    .select('*')
    .eq('tenant_id', TENANT_ID)
    .order('fecha', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    container.innerHTML = `<p class="text-xs text-rose-700 py-2">No se pudo cargar el parte diario: ${escapeHTML(error.message)}</p>`;
    return;
  }

  if (!data) {
    container.innerHTML = `
      <div class="eg-card-muted p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="space-y-1 max-w-2xl">
          <p class="font-semibold text-[var(--eg-ink)] text-xs flex items-center gap-1.5">
            ${icon('sparkles', 'w-3.5 h-3.5 text-[var(--eg-accent)]')} Sin partes diarios todavía
          </p>
          <p class="text-xs text-[var(--eg-ink-soft)] leading-relaxed">
            Cuando activemos el vigía nocturno automático (Paso 3), cada madrugada aparecerá aquí el resumen de salud de la app, propuestas concretas de mejora y ajustes sugeridos de consumo por 100 comensales listos para aplicar en un clic.
          </p>
        </div>
        <span class="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]">Tabla lista</span>
      </div>
    `;
    return;
  }

  const healthMeta = {
    ok: { label: 'Sistema sano', cls: 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]' },
    aviso: { label: 'Requiere revisión', cls: 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]' },
    critico: { label: 'Atención urgente', cls: 'bg-rose-100 text-rose-800' },
  }[data.estado_salud] || { label: 'Revisado', cls: 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)]' };

  const mejoras = Array.isArray(data.mejoras) ? data.mejoras : [];
  const ajustes = Array.isArray(data.ajustes_ratios) ? data.ajustes_ratios : [];

  container.innerHTML = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--eg-border)]">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${healthMeta.cls}">${healthMeta.label}</span>
          <span class="font-semibold text-[var(--eg-ink)] capitalize">${escapeHTML(formatReportDate(data.fecha))}</span>
        </div>
        <span class="text-[11px] font-mono text-[var(--eg-ink-muted)] tabular-nums">
          Errores registrados: <strong class="text-[var(--eg-ink)]">${Number(data.errores_dia || 0)}</strong>
        </span>
      </div>

      <p class="text-xs text-[var(--eg-ink)] leading-relaxed">${escapeHTML(data.resumen || '')}</p>

      ${mejoras.length > 0 ? `
        <div class="space-y-2">
          <p class="eg-label">Mejoras sugeridas</p>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            ${mejoras.map(m => {
              if (typeof m === 'string') {
                return `<div class="eg-card-muted p-3 text-xs text-[var(--eg-ink-soft)]">${escapeHTML(m)}</div>`;
              }
              const prio = String(m.prioridad || '').toLowerCase();
              const prioCls = prio === 'alta'
                ? 'bg-[var(--eg-accent-soft)] text-[var(--eg-accent)]'
                : 'bg-[var(--eg-surface)] border border-[var(--eg-border)] text-[var(--eg-ink-muted)]';
              return `
                <div class="eg-card-muted p-3 space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <p class="font-semibold text-[var(--eg-ink)] text-xs">${escapeHTML(String(m.titulo || 'Mejora'))}</p>
                    ${m.prioridad ? `<span class="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${prioCls}">${escapeHTML(String(m.prioridad))}</span>` : ''}
                  </div>
                  ${m.detalle ? `<p class="text-[11px] text-[var(--eg-ink-soft)] leading-snug">${escapeHTML(String(m.detalle))}</p>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      ${ajustes.length > 0 ? `
        <div class="space-y-2">
          <p class="eg-label">Ajustes propuestos de consumo (cajas / 100 pax)</p>
          <div class="divide-y divide-[var(--eg-border)] border border-[var(--eg-border)] rounded-xl overflow-hidden bg-[var(--eg-surface)]">
            ${ajustes.map(a => {
              const pid = Number(a.producto_id || 0);
              const cur = Number(a.ratio_actual ?? 0);
              const sug = Number(a.ratio_sugerido ?? 0);
              const nombre = String(a.nombre || `Producto #${pid}`);
              return `
                <div class="p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div class="min-w-0">
                    <p class="font-semibold text-[var(--eg-ink)]">${escapeHTML(nombre)}</p>
                    <p class="text-[11px] text-[var(--eg-ink-muted)] tabular-nums mt-0.5">
                      Actual <strong class="text-[var(--eg-ink-soft)]">${cur}</strong> → Sugerido <strong class="text-[var(--eg-accent)]">${sug}</strong>
                      ${a.motivo ? ` · ${escapeHTML(String(a.motivo))}` : ''}
                    </p>
                  </div>
                  ${pid > 0 && Number.isFinite(sug) && sug >= 0 ? `
                    <button type="button"
                      data-apply-ratio-id="${pid}"
                      data-apply-ratio-val="${sug}"
                      data-apply-ratio-name="${escapeHTML(nombre)}"
                      class="eg-btn-primary text-xs px-3 py-1.5 whitespace-nowrap">
                      Aplicar ratio
                    </button>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

async function applySuggestedRatio(productId, nextRatio, productName, btnEl) {
  if (!productId || !Number.isFinite(nextRatio) || nextRatio < 0) return;

  btnEl.disabled = true;
  btnEl.textContent = 'Aplicando...';

  const db = getDB();
  const { error } = await db
    .from('bebidas_productos')
    .update({ ratio_por_100_pax: nextRatio })
    .eq('id', productId)
    .eq('tenant_id', TENANT_ID);

  if (error) {
    btnEl.disabled = false;
    btnEl.textContent = 'Aplicar ratio';
    showToast('Error actualizando ratio: ' + error.message, true);
    return;
  }

  btnEl.textContent = 'Aplicado';
  btnEl.className = 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)] font-semibold text-xs px-3 py-1.5 rounded-lg whitespace-nowrap';
  showToast(`Ratio de ${productName} actualizado a ${nextRatio} / 100 pax`);
  loadStockData();
}

// ==================== CAJA NEGRA (app_logs) ====================
export async function loadAppLogs() {
  const tbody = document.getElementById('admin-logs-tbody');
  const badge = document.getElementById('admin-logs-pending-badge');
  if (!tbody) return;

  tbody.innerHTML = '<tr><td colspan="5" class="py-6 px-4 text-center text-[var(--eg-ink-muted)]">Cargando registros técnicos...</td></tr>';

  const filter = document.getElementById('logs-status-filter')?.value || 'PENDIENTES';
  const db = getDB();

  let query = db
    .from('app_logs')
    .select('id, nivel, origen, mensaje, detalle, vista, dispositivo, usuario_email, usuario_rol, resuelto, created_at')
    .eq('tenant_id', TENANT_ID)
    .order('created_at', { ascending: false })
    .limit(40);

  if (filter === 'PENDIENTES') query = query.eq('resuelto', false);
  else if (filter === 'RESUELTOS') query = query.eq('resuelto', true);

  const [{ data, error }, { count: pendingCount }] = await Promise.all([
    query,
    db
      .from('app_logs')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', TENANT_ID)
      .eq('resuelto', false),
  ]);

  if (badge) {
    const n = Number(pendingCount || 0);
    badge.textContent = `${n} pendiente${n === 1 ? '' : 's'}`;
    badge.classList.toggle('hidden', n === 0);
  }

  if (error) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-4 px-4 text-rose-700">No se pudieron cargar los logs: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  if (!data || data.length === 0) {
    const emptyMsg = filter === 'PENDIENTES'
      ? 'Todo limpio: no hay errores ni avisos pendientes.'
      : 'No hay registros técnicos con este filtro.';
    tbody.innerHTML = `<tr><td colspan="5" class="py-6 px-4 text-center text-[var(--eg-ink-muted)]">${emptyMsg}</td></tr>`;
    return;
  }

  const levelBadge = (nivel) => {
    if (nivel === 'error') return 'bg-rose-100 text-rose-800';
    if (nivel === 'warn') return 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]';
    return 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]';
  };

  tbody.innerHTML = data.map(row => {
    const hasDetail = row.detalle && typeof row.detalle === 'object' && Object.keys(row.detalle).length > 0;
    const detailText = hasDetail ? JSON.stringify(row.detalle, null, 2) : '';

    return `
      <tr class="hover:bg-[var(--eg-surface-muted)]/70 transition ${row.resuelto ? 'opacity-65' : ''}">
        <td class="py-2.5 px-4 font-mono text-[var(--eg-ink-muted)] whitespace-nowrap tabular-nums">${escapeHTML(formatAuditDate(row.created_at))}</td>
        <td class="py-2.5 px-4 whitespace-nowrap">
          <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${levelBadge(row.nivel)}">${escapeHTML(row.nivel || 'error')}</span>
          <div class="text-[11px] font-mono text-[var(--eg-ink-muted)] mt-1">${escapeHTML(row.origen || 'frontend')}</div>
        </td>
        <td class="py-2.5 px-4">
          <div class="font-semibold text-[var(--eg-ink)]">${escapeHTML(row.vista || '—')} · <span class="font-normal text-[var(--eg-ink-soft)]">${escapeHTML(row.dispositivo || '—')}</span></div>
          <div class="text-[11px] text-[var(--eg-ink-muted)]">${escapeHTML(row.usuario_email || '—')} (${escapeHTML(row.usuario_rol || 'sala')})</div>
        </td>
        <td class="py-2.5 px-4 max-w-md">
          <p class="text-[var(--eg-ink)] break-words">${escapeHTML(row.mensaje || '')}</p>
          ${hasDetail ? `
            <details class="mt-1">
              <summary class="text-[11px] text-[var(--eg-accent)] cursor-pointer select-none font-semibold">Ver detalle técnico</summary>
              <pre class="mt-1 p-2 rounded-lg bg-[var(--eg-surface-muted)] border border-[var(--eg-border)] text-[10px] font-mono overflow-x-auto text-[var(--eg-ink-soft)]">${escapeHTML(detailText)}</pre>
            </details>
          ` : ''}
        </td>
        <td class="py-2.5 px-4 text-right whitespace-nowrap">
          ${row.resuelto
            ? '<span class="text-[11px] font-semibold text-[var(--eg-olive)]">Resuelto</span>'
            : `<button type="button" data-resolve-log-id="${Number(row.id)}" class="eg-btn-secondary text-[11px] px-2.5 py-1">Marcar resuelto</button>`}
        </td>
      </tr>
    `;
  }).join('');
}

async function resolveAppLog(id) {
  const db = getDB();
  const { error } = await db
    .from('app_logs')
    .update({ resuelto: true })
    .eq('id', id)
    .eq('tenant_id', TENANT_ID);

  if (error) {
    showToast('Error al marcar como resuelto: ' + error.message, true);
    return;
  }
  showToast('Incidencia marcada como resuelta');
  loadAppLogs();
}

async function resolveAllAppLogs() {
  const db = getDB();
  const { error } = await db
    .from('app_logs')
    .update({ resuelto: true })
    .eq('tenant_id', TENANT_ID)
    .eq('resuelto', false);

  if (error) {
    showToast('Error limpiando registros: ' + error.message, true);
    return;
  }
  showToast('Todos los registros pendientes marcados como resueltos');
  loadAppLogs();
}

// ==================== USUARIOS DEL EQUIPO ====================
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

// ==================== AUDITORÍA DE RESERVAS ====================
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

// ==================== AFOROS Y CONTRASEÑA ====================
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
