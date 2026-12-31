// src/modules/direccion/health.js — Copia de seguridad y fallos de los últimos 14 días (solo Dirección)
import { skeletonHTML } from '../../utils/skeleton.js';
import { getDB, getCurrentUserRole } from '../app/auth.js';
import { switchTab } from '../app/ui.js';
import { setAdminBadge, showAdminSection } from './adminNav.js';
import { downloadBlob } from '../../utils/export.js';
import { showToast, showError, escapeHTML } from '../../utils/dom.js';
import { isNetworkError } from '../../utils/offlineStorage.js';
import { formatLocalDateTime, getLocalDateString } from '../../utils/date.js';
import { icon } from '../../utils/icons.js';
import { TENANT_ID } from '../../config.js';

const DAYS = 14;
const MAX_COPY_AGE_H = 36;
const MAX_LOGS = 1000;
const RECHECK_MS = 30 * 60 * 1000;
const HIDE_KEY = 'elguerra_aviso_copia_oculto';
const COUNT_LABELS = [['clientes', 'clientes'], ['reservas', 'reservas'], ['bebidas_productos', 'bebidas']];

let reports = null; // null = sin cargar
let groups = [];
let checkedAt = 0;

const isBoss = () => getCurrentUserRole() === 'superadmin';

/** Los partes anteriores al SQL 05 no dicen cómo fue la copia: si hay parte, se hizo. */
function getCopy(report) {
  return report.copia || { completa: true, hecha_en: report.created_at, avisos: [], alertas: [] };
}

/** { ok, title, text } a partir de los partes, del más nuevo al más antiguo. */
export function getCopyStatus(list, now = Date.now()) {
  const last = list[0] ? getCopy(list[0]) : null;
  const good = list.map(getCopy).find(c => c.completa);
  const goodText = good ? `La última buena es del ${formatLocalDateTime(good.hecha_en)}.` : 'Todavía no hay ninguna copia completa.';

  if (!last) return { ok: false, title: 'No hay ninguna copia de seguridad', text: 'La copia automática no se ha hecho nunca.' };
  if (!last.completa) return { ok: false, title: 'La última copia de seguridad ha fallado', text: goodText, details: last.avisos };
  if (last.alertas?.length) {
    return { ok: false, title: 'Faltan datos respecto a la copia anterior', text: 'Si no los habéis borrado vosotros, se pueden recuperar de una copia anterior.', details: last.alertas, lost: true };
  }
  if (now - new Date(last.hecha_en).getTime() > MAX_COPY_AGE_H * 3600 * 1000) {
    return { ok: false, title: 'La copia de seguridad ha dejado de hacerse', text: goodText, stopped: true };
  }
  return { ok: true, title: 'Copia de seguridad al día', text: `Hecha el ${formatLocalDateTime(last.hecha_en)}`, details: last.avisos };
}

async function fetchReports() {
  const { data, error } = await getDB()
    .from('daily_reports')
    .select('*')
    .eq('tenant_id', TENANT_ID)
    .order('fecha', { ascending: false })
    .limit(DAYS);
  if (error) throw error;
  reports = data || [];
  checkedAt = Date.now();
}

/** El mismo fallo con otro número (una línea, un id) cuenta como el mismo. */
export function groupLogs(logs) {
  const map = new Map();
  for (const log of logs) {
    const key = `${log.origen}|${String(log.mensaje).replace(/\d+/g, '#')}`;
    const group = map.get(key) || { ids: [], mensaje: log.mensaje, nivel: log.nivel, last: log.created_at, users: new Set() };
    group.ids.push(log.id);
    group.users.add(log.usuario_email);
    if (log.created_at > group.last) group.last = log.created_at;
    if (log.nivel === 'error') group.nivel = 'error';
    map.set(key, group);
  }
  return [...map.values()].sort((a, b) => b.ids.length - a.ids.length || (a.last < b.last ? 1 : -1));
}

// ==================== AVISO EN PORTADA ====================
function renderBanner() {
  const el = document.getElementById('health-banner');
  if (!el) return;
  const status = isBoss() && reports ? getCopyStatus(reports) : null;
  let hidden = false;
  try {
    hidden = localStorage.getItem(HIDE_KEY) === `${getLocalDateString()}|${status?.title}`;
  } catch {
    // Almacenamiento bloqueado: se sigue enseñando
  }
  const show = Boolean(status) && !status.ok && !hidden;
  el.classList.toggle('hidden', !show);
  el.innerHTML = show ? `
    <div class="p-3.5 space-y-3">
      <div class="flex items-start gap-3">
        ${icon('alert', 'w-5 h-5 shrink-0 text-[var(--eg-accent)]')}
        <div class="flex-1 min-w-0 text-sm text-[var(--eg-ink)]">
          <p class="font-semibold">${escapeHTML(status.title)}</p>
          <p>${escapeHTML(status.text)}</p>
        </div>
      </div>
      <div class="flex gap-2">
        <button type="button" data-health-action="open" class="eg-btn-primary flex-1 min-h-[44px] px-3 text-sm">Ver qué hacer</button>
        <button type="button" data-health-action="hide" class="eg-btn-secondary flex-1 min-h-[44px] px-3 text-sm">Ocultar hoy</button>
      </div>
    </div>
  ` : '';
}

async function checkCopy() {
  if (!isBoss() || Date.now() - checkedAt < RECHECK_MS) return;
  try {
    await fetchReports();
    renderBanner();
  } catch {
    // Sin red o sin permiso: se vuelve a mirar en la próxima carga
  }
}

// ==================== PANEL ====================
const RUN_URL = 'https://github.com/juaanmap/EL-GUERRA/actions/workflows/nightly-ops.yml';

function copyHTML(status) {
  const last = reports[0] ? getCopy(reports[0]) : null;
  const complete = reports.map(getCopy).filter(c => c.completa && c.archivo);
  // Si han desaparecido datos, la que interesa es la anterior
  const file = (complete.find(c => !c.alertas?.length) || complete[0])?.archivo;
  const counts = status.ok && last?.filas
    ? COUNT_LABELS.map(([t, label]) => `${Number(last.filas[t] || 0).toLocaleString('es-ES')} ${label}`).join(' · ')
    : '';
  return `
    <section class="p-4 space-y-3">
      <div class="flex items-start gap-3">
        ${status.ok
          ? icon('check', 'w-5 h-5 shrink-0 text-[var(--eg-olive)]')
          : icon('alert', 'w-5 h-5 shrink-0 text-[var(--eg-accent)]')}
        <div class="flex-1 min-w-0 text-sm text-[var(--eg-ink)] space-y-0.5">
          <p class="font-semibold">${escapeHTML(status.title)}</p>
          <p class="text-[var(--eg-ink-soft)]">${escapeHTML(status.text)}</p>
          ${counts ? `<p class="text-[var(--eg-ink-soft)] tabular-nums">${counts}</p>` : ''}
          ${last?.guardadas ? `<p class="text-[var(--eg-ink-soft)] tabular-nums">Copias completas guardadas: ${Number(last.guardadas)}</p>` : ''}
          ${(status.details || []).map(d => `<p class="break-words text-[var(--eg-ink-soft)]">${escapeHTML(d)}</p>`).join('')}
        </div>
      </div>
      ${status.ok ? '' : status.lost ? `
        <p class="eg-card-muted p-3 text-sm text-[var(--eg-ink)]">No borres ni metas nada a mano. Pide que se restaure la copia anterior: solo añade lo que falta.</p>
      ` : `
        <div class="eg-card-muted p-3 text-sm text-[var(--eg-ink)] space-y-2">
          <p>${status.stopped ? 'GitHub la para si pasan 60 días sin cambios en la app. ' : ''}Abre GitHub, pulsa ${status.stopped ? '«Enable workflow» si sale, y luego ' : ''}«Run workflow». En un minuto, vuelve y pulsa Actualizar.</p>
          <a href="${RUN_URL}" target="_blank" rel="noopener" class="eg-btn-secondary min-h-[44px] px-3 text-sm inline-flex items-center">Abrir GitHub</a>
        </div>
      `}
      ${file ? `
        <div class="space-y-1.5">
          <button type="button" data-health-action="download" data-file="${escapeHTML(file)}" class="eg-btn-secondary w-full sm:w-auto min-h-[44px] px-3 text-sm">${status.lost ? 'Descargar copia anterior' : 'Descargar última copia'}</button>
          <p class="text-xs text-[var(--eg-ink-muted)]">Guarda una al mes fuera de la app. Lleva datos de clientes: no la compartas.</p>
        </div>
      ` : ''}
    </section>
  `;
}

function daysHTML(errorsByDay) {
  const byDate = new Map(reports.map(r => [r.fecha, r]));
  const first = reports.at(-1)?.fecha;
  const today = getLocalDateString();
  const cells = Array.from({ length: DAYS }, (_, i) => {
    const date = getLocalDateString(i - DAYS + 1);
    const report = byDate.get(date);
    const errors = errorsByDay.get(date) || 0;
    // Sin partes anteriores no se sabe si hubo copia, y la de hoy puede estar por hacer
    const known = report || (first && date > first && date !== today);
    const copyOk = report ? getCopy(report).completa : false;
    const d = new Date(`${date}T12:00:00`);
    const tone = known && !copyOk
      ? 'bg-[var(--eg-accent-soft)]'
      : errors > 0 ? 'bg-[var(--eg-ochre-soft)]' : 'bg-[var(--eg-surface-muted)]';
    const copyLabel = !known ? '' : copyOk ? 'Copia' : 'Sin copia';
    return `
      <li class="${tone} rounded-lg px-1 py-2 text-center text-[var(--eg-ink)]">
        <span class="block text-xs leading-tight">${escapeHTML(d.toLocaleDateString('es-ES', { weekday: 'short' }))}<br />${d.getDate()}</span>
        <span class="block text-base font-semibold tabular-nums">${errors}</span>
        <span class="block text-xs leading-tight min-h-[1.25em] ${known && !copyOk ? 'font-semibold' : ''}">${copyLabel}</span>
      </li>
    `;
  });
  return `
    <section class="p-4 space-y-3">
      <h4 class="text-sm font-semibold text-[var(--eg-ink)]">Fallos por día, últimos 14 días</h4>
      <ul class="grid grid-cols-7 gap-1.5 lg:[grid-template-columns:repeat(14,minmax(0,1fr))]">${cells.join('')}</ul>
    </section>
  `;
}

function groupsHTML(capped) {
  return `
    <section class="p-4 space-y-1">
      <h4 class="text-sm font-semibold text-[var(--eg-ink)]">Fallos que más se repiten</h4>
      ${capped ? `<p class="text-xs text-[var(--eg-ink-muted)]">Contando los ${MAX_LOGS} más recientes.</p>` : ''}
      ${groups.length === 0 ? '<p class="text-sm text-[var(--eg-ink-soft)] py-1">Ninguno por resolver.</p>' : `
        <ul class="divide-y divide-[var(--eg-border)]">
          ${groups.slice(0, 5).map((g, i) => `
            <li class="py-3 flex flex-wrap items-center gap-3">
              <div class="flex-1 min-w-[12rem] text-sm">
                <p class="text-[var(--eg-ink)] break-words">${escapeHTML(g.mensaje)}</p>
                <p class="text-xs text-[var(--eg-ink-muted)] tabular-nums mt-0.5">
                  ${g.ids.length === 1 ? '1 vez' : `${g.ids.length} veces`} · ${g.users.size === 1 ? '1 persona' : `${g.users.size} personas`} · último ${escapeHTML(formatLocalDateTime(g.last))}
                </p>
              </div>
              <button type="button" data-health-action="resolve" data-index="${i}" class="eg-btn-secondary shrink-0 min-h-[44px] px-3 text-sm">Resuelto</button>
            </li>
          `).join('')}
        </ul>
      `}
    </section>
  `;
}

/** Carga y pinta el panel. Devuelve el último parte, o undefined si no hay o ha fallado. */
export async function loadHealth() {
  const body = document.getElementById('admin-health-body');
  if (!body || !isBoss()) return undefined;
  if (!body.innerHTML) body.innerHTML = skeletonHTML(3);

  const since = new Date(`${getLocalDateString(1 - DAYS)}T00:00:00`).toISOString();
  try {
    const [, logs] = await Promise.all([
      fetchReports(),
      getDB()
        .from('app_logs')
        .select('id, nivel, origen, mensaje, usuario_email, resuelto, created_at')
        .eq('tenant_id', TENANT_ID)
        .in('nivel', ['error', 'warn'])
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(MAX_LOGS),
    ]);
    if (logs.error) throw logs.error;
    if (!isBoss()) return undefined; // ha cerrado sesión mientras cargaba

    const errorsByDay = new Map();
    for (const log of logs.data) {
      if (log.nivel !== 'error') continue;
      const day = getLocalDateString(0, new Date(log.created_at));
      errorsByDay.set(day, (errorsByDay.get(day) || 0) + 1);
    }
    groups = groupLogs(logs.data.filter(l => !l.resuelto));
    const status = getCopyStatus(reports);
    const parts = [groupsHTML(logs.data.length === MAX_LOGS), daysHTML(errorsByDay)];
    // La copia va la primera solo si hay algo que hacer con ella
    if (status.ok) parts.push(copyHTML(status));
    else parts.unshift(copyHTML(status));
    body.innerHTML = `<div class="divide-y divide-[var(--eg-border)]">${parts.join('')}</div>`;
    setAdminBadge('fallos', groups.length);
    renderBanner();
    return reports[0];
  } catch (error) {
    body.innerHTML = `<p class="p-4 text-sm text-[var(--eg-ink)]">${isNetworkError(error) ? 'Sin cobertura: la salud de la app se ve con red.' : 'No se ha podido cargar. Pulsa Actualizar.'}</p>`;
    if (!isNetworkError(error)) showError('Error cargando la salud de la app', error, 'salud');
    return undefined;
  }
}

async function resolveGroup(btn) {
  const group = groups[Number(btn.dataset.index)];
  if (!group) return;
  btn.disabled = true;
  // De 100 en 100: la lista de ids va en la dirección
  for (let i = 0; i < group.ids.length; i += 100) {
    const { error } = await getDB()
      .from('app_logs')
      .update({ resuelto: true })
      .eq('tenant_id', TENANT_ID)
      .in('id', group.ids.slice(i, i + 100));
    if (error) {
      btn.disabled = false;
      showError('Error al marcar como resuelto', error, 'salud');
      return;
    }
  }
  showToast('Marcado como resuelto');
  document.dispatchEvent(new CustomEvent('health:resolved'));
  loadHealth();
}

async function downloadCopy(btn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Descargando…';
  const { data, error } = await getDB().storage.from('backups').download(btn.dataset.file);
  btn.disabled = false;
  btn.textContent = label;
  if (error) {
    showError('No se ha podido descargar la copia', error, 'salud');
    return;
  }
  downloadBlob(btn.dataset.file, data);
}

function handleClick(e) {
  const btn = e.target.closest('[data-health-action]');
  if (!btn || btn.disabled) return;
  const action = btn.dataset.healthAction;
  if (action === 'resolve') resolveGroup(btn);
  if (action === 'download') downloadCopy(btn);
  if (action === 'open') {
    switchTab('admin');
    showAdminSection('fallos');
    document.getElementById('admin-health-card')?.scrollIntoView({ block: 'start' });
  }
  if (action === 'hide') {
    try {
      localStorage.setItem(HIDE_KEY, `${getLocalDateString()}|${getCopyStatus(reports).title}`);
    } catch {
      // Se oculta solo hasta la próxima carga
    }
    document.getElementById('health-banner').classList.add('hidden');
  }
}

export function initHealth() {
  document.getElementById('admin-health-body')?.addEventListener('click', handleClick);
  document.getElementById('health-banner')?.addEventListener('click', handleClick);
  document.addEventListener('stores:updated', checkCopy);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkCopy();
  });
  document.addEventListener('session:closed', () => {
    reports = null;
    groups = [];
    checkedAt = 0;
    const body = document.getElementById('admin-health-body');
    if (body) body.innerHTML = '';
    document.getElementById('admin-daily-report-body')?.replaceChildren();
    renderBanner();
  });
}
