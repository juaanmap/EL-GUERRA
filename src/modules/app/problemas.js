// src/modules/app/problemas.js — Botón "Algo no va bien": cualquiera lo cuenta en una línea y Dirección lo ve en Superadmin
import { getDB, getCurrentUserEmail, getCurrentUserRole } from './auth.js';
import { setAdminBadge, showAdminSection } from '../direccion/adminNav.js';
import { closeModal, switchTab } from './ui.js';
import { askAvisos, renderPush } from '../direccion/notificaciones.js';
import { showToast, showError, escapeHTML } from '../../utils/dom.js';
import { isNetworkError } from '../../utils/offlineStorage.js';
import { formatLocalDateTime } from '../../utils/date.js';
import { getActiveViewName, getDeviceTag } from '../../utils/logger.js';
import { TENANT_ID } from '../../config.js';

const TABLE = 'avisos_equipo';
const QUEUE_KEY = 'elguerra_avisos_pendientes';
const RECHECK_MS = 60_000;
const VIEWS = { servicio: 'Servicio', stock: 'Stock', crm: 'Clientes', admin: 'Superadmin' };
const byId = (id) => document.getElementById(id);
const isBoss = () => getCurrentUserRole() === 'superadmin';

let rows = [];
let checkedAt = 0;
let view = 'servicio';
let flushing = false;

// ==================== CONTARLO ====================
function open() {
  view = getActiveViewName();
  byId('problem-modal').classList.remove('hidden');
  byId('problem-text').focus();
}

const readQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; } };
function writeQueue(list) {
  if (list.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  else localStorage.removeItem(QUEUE_KEY);
}

async function send(e) {
  e.preventDefault();
  const input = byId('problem-text');
  const texto = input.value.trim();
  if (!texto) return;
  const button = byId('problem-send');
  const row = { tenant_id: TENANT_ID, texto, vista: view, dispositivo: getDeviceTag().slice(0, 80), ocurrido_en: new Date().toISOString() };
  button.disabled = true;
  const { error, status } = await getDB().from(TABLE).insert(row);
  button.disabled = false;
  if (error && (!status || isNetworkError(error))) {
    try {
      writeQueue([...readQueue(), { row, email: getCurrentUserEmail() }]);
    } catch {
      showToast('Sin cobertura. Prueba otra vez cuando vuelva.', true);
      return;
    }
    showToast('Sin cobertura: se enviará solo cuando vuelva');
  } else if (error) {
    showError(error.code === 'PGRST205' ? 'Falta ejecutar PONER_AL_DIA.sql en Supabase' : 'No se ha podido enviar', error, 'problemas');
    return;
  } else {
    showToast('Enviado a Dirección. Gracias.');
    notifyBoss();
  }
  input.value = '';
  closeModal('problem');
}

/** El aviso ya está guardado: si la notificación falla, se ve igual en Superadmin. */
const notifyBoss = () => askAvisos({ accion: 'avisar' }).catch(() => {});

/** Lo que se escribió sin cobertura, cada uno lo suyo. */
async function flushQueue() {
  const email = getCurrentUserEmail();
  const mine = readQueue().filter(q => q.email === email);
  if (!email || mine.length === 0 || flushing || !navigator.onLine) return;
  flushing = true;
  const { error, status } = await getDB().from(TABLE).insert(mine.map(q => q.row));
  if (!error || status === 400) {
    writeQueue(readQueue().filter(q => q.email !== email));
    if (!error) notifyBoss();
  }
  flushing = false;
}

// ==================== VERLO (DIRECCIÓN) ====================
/** Los fallos técnicos de esa persona en los minutos de alrededor. */
export function getNearbyLogs(row, logs) {
  const at = Date.parse(row.ocurrido_en);
  const texts = logs.filter(l => l.usuario_email === row.autor && Date.parse(l.created_at) > at - 10 * 60_000 && Date.parse(l.created_at) < at + 2 * 60_000).map(l => l.mensaje);
  return [...new Set(texts)].slice(0, 5);
}

const where = (row) => [formatLocalDateTime(row.ocurrido_en), VIEWS[row.vista], row.dispositivo, row.autor].filter(Boolean).join(' · ');

export async function loadProblems() {
  if (!isBoss()) return;
  checkedAt = Date.now();
  const list = byId('problems-list');
  const { data, error } = await getDB().from(TABLE).select('id, texto, vista, dispositivo, autor, ocurrido_en')
    .eq('tenant_id', TENANT_ID).eq('resuelto', false).order('ocurrido_en', { ascending: false }).limit(50);
  if (!isBoss()) return; // ha cerrado sesión mientras cargaba
  if (error) {
    list.innerHTML = `<p class="p-4 text-sm text-[var(--eg-ink-soft)]">${error.code === 'PGRST205' ? 'Falta ejecutar PONER_AL_DIA.sql en Supabase.' : 'No se han podido cargar los avisos.'}</p>`;
    return;
  }
  let logs = [];
  if (data.length > 0) {
    const since = new Date(Date.parse(data.at(-1).ocurrido_en) - 10 * 60_000).toISOString();
    const res = await getDB().from('app_logs').select('mensaje, usuario_email, created_at').eq('tenant_id', TENANT_ID)
      .in('nivel', ['error', 'warn']).gte('created_at', since).order('created_at', { ascending: false }).limit(500);
    logs = res.data || []; // sin ellos el aviso se entiende igual
  }
  if (!isBoss()) return;
  rows = data.map(r => ({ ...r, logs: getNearbyLogs(r, logs) }));
  setBadges(rows.length);
  list.innerHTML = rows.length === 0 ? '<p class="p-4 text-sm text-[var(--eg-ink-soft)]">Ningún aviso pendiente.</p>' : rows.map(r => `
    <div class="p-4 border-b border-[var(--eg-border)] last:border-b-0 flex flex-col sm:flex-row gap-3 sm:items-start sm:justify-between">
      <div class="min-w-0">
        <p class="text-sm font-semibold text-[var(--eg-ink)] whitespace-pre-line break-words">${escapeHTML(r.texto)}</p>
        <p class="text-xs text-[var(--eg-ink-soft)] tabular-nums break-words mt-0.5">${escapeHTML(where(r))}</p>
        ${r.logs.length ? `<p class="text-xs text-[var(--eg-ink-soft)] break-words mt-1.5">Fallos de la app en ese momento: ${escapeHTML(r.logs.join(' · '))}</p>` : ''}
      </div>
      <div class="flex gap-2 shrink-0">
        <button type="button" data-problem-action="copy" data-id="${Number(r.id)}" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Copiar</button>
        <button type="button" data-problem-action="done" data-id="${Number(r.id)}" class="eg-btn-primary min-h-[44px] px-4 text-sm">Hecho</button>
      </div>
    </div>`).join('');
}

function setBadges(count) {
  setAdminBadge('fallos', count, 'avisos');
  for (const id of ['badge-avisos', 'mobile-badge-avisos']) {
    const badge = byId(id);
    if (!badge) continue;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.toggle('hidden', count === 0);
  }
}

async function handleList(e) {
  const btn = e.target.closest('[data-problem-action]');
  const row = btn && rows.find(r => r.id === Number(btn.dataset.id));
  if (!row) return;
  if (btn.dataset.problemAction === 'copy') {
    try {
      await navigator.clipboard.writeText([row.texto, where(row), ...row.logs.map(l => `- ${l}`)].join('\n'));
      showToast('Aviso copiado');
    } catch {
      showToast('No se ha podido copiar', true);
    }
    return;
  }
  btn.disabled = true;
  const { error } = await getDB().from(TABLE).update({ resuelto: true }).eq('id', row.id).eq('tenant_id', TENANT_ID);
  if (error) showError('No se ha podido quitar de la lista', error, 'problemas');
  await loadProblems();
}

/** Al tocar la notificación se va directo a los avisos. */
function goToProblems() {
  if (!isBoss()) return;
  switchTab('admin');
  showAdminSection('fallos');
  loadProblems();
  byId('admin-problems-card').scrollIntoView({ block: 'start' });
}

export function initProblemas() {
  document.querySelectorAll('[data-problem-open]').forEach(btn => btn.addEventListener('click', open));
  byId('problem-form')?.addEventListener('submit', send);
  byId('problems-list')?.addEventListener('click', handleList);
  let wanted = new URLSearchParams(location.search).get('ir') === 'avisos';
  if (wanted) history.replaceState(null, '', location.pathname);

  document.addEventListener('stores:updated', () => {
    flushQueue();
    if (wanted && getCurrentUserRole()) { wanted = false; goToProblems(); }
    else if (Date.now() - checkedAt > RECHECK_MS) loadProblems();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - checkedAt > RECHECK_MS) loadProblems();
  });
  document.addEventListener('tab:changed', (e) => {
    if (e.detail?.tab === 'admin') { loadProblems(); renderPush(); }
  });
  navigator.serviceWorker?.addEventListener('message', ({ data }) => {
    if (data?.tipo === 'avisos') loadProblems();
    if (data?.tipo === 'ir-avisos') goToProblems();
  });
  document.addEventListener('session:closed', () => {
    rows = [];
    checkedAt = 0;
    setBadges(0);
    byId('problems-list')?.replaceChildren();
    if (byId('problem-text')) byId('problem-text').value = '';
    closeModal('problem');
  });
}
