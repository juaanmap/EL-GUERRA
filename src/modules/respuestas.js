// src/modules/respuestas.js — Lo que el asistente de WhatsApp puede contar del restaurante (lo escribe Dirección)
import { getDB, getCurrentUserRole } from './auth.js';
import { setAdminBadge } from './adminNav.js';
import { showToast, showError, escapeHTML, scrollMode } from '../utils/dom.js';
import { formatLocalDateTime } from '../utils/date.js';
import { TENANT_ID } from '../config.js';

const TABLE = 'asistente_respuestas';
const TOPICS = ['Cómo llegar', 'Aparcamiento', 'Carta y precios', 'Menús para grupos', 'Celíacos y alergias', 'Niños y tronas',
  'Mascotas', 'Accesibilidad', 'Formas de pago', 'Tartas y celebraciones', 'Piscina', 'Comida para llevar'];

let rows = [];
let pending = [];
let answering = 0; // la pregunta pendiente que se está respondiendo
const byId = (id) => document.getElementById(id);

async function load() {
  const list = byId('answers-list');
  if (!list) return;
  const { data, error } = await getDB().from(TABLE).select('id, tema, respuesta').eq('tenant_id', TENANT_ID).order('tema');
  const missing = error && ['PGRST205', '42P01'].includes(error.code);
  byId('answers-form').classList.toggle('hidden', Boolean(error));
  if (error) {
    byId('answers-topics').innerHTML = '';
    list.innerHTML = `<p class="p-4 text-sm text-[var(--eg-ink-soft)]">${missing ? 'Falta ejecutar sql/10_asistente_respuestas.sql en Supabase.' : 'No se han podido cargar las respuestas.'}</p>`;
    return;
  }
  rows = data;
  render();
}

function render() {
  const used = new Set(rows.map(r => r.tema.toLowerCase()));
  byId('answers-topics').innerHTML = TOPICS.filter(t => !used.has(t.toLowerCase())).map(t =>
    `<button type="button" data-answer-topic="${escapeHTML(t)}" class="eg-btn-secondary min-h-[44px] px-3 text-sm">${escapeHTML(t)}</button>`).join('');
  byId('answers-list').innerHTML = rows.length === 0
    ? '<p class="p-4 text-sm text-[var(--eg-ink-soft)]">Todavía no hay ninguna.</p>'
    : rows.map(r => `
      <div class="p-4 border-b border-[var(--eg-border)] last:border-b-0 flex flex-col sm:flex-row gap-3 sm:items-start sm:justify-between">
        <div class="min-w-0">
          <p class="font-semibold text-sm text-[var(--eg-ink)] break-words">${escapeHTML(r.tema)}</p>
          <p class="text-sm text-[var(--eg-ink-soft)] whitespace-pre-line break-words mt-0.5">${escapeHTML(r.respuesta)}</p>
        </div>
        <div class="flex gap-2 shrink-0">
          <button type="button" data-answer-action="edit" data-id="${Number(r.id)}" class="eg-btn-secondary min-h-[44px] px-3 text-sm">Editar</button>
          <button type="button" data-answer-action="delete" data-id="${Number(r.id)}" class="eg-btn-secondary min-h-[44px] px-3 text-sm">Borrar</button>
        </div>
      </div>`).join('');
}

// ==================== POR MEJORAR ====================
async function loadPending() {
  const list = byId('pending-list');
  if (!list) return;
  const { data, error } = await getDB().from('asistente_pendientes').select('id, tipo, texto, telefono, veces, ultima')
    .eq('tenant_id', TENANT_ID).eq('resuelto', false).order('ultima', { ascending: false }).limit(50);
  if (error) {
    const missing = ['PGRST205', '42P01'].includes(error.code);
    list.innerHTML = `<p class="p-4 text-sm text-[var(--eg-ink-soft)]">${missing ? 'Falta ejecutar sql/11_asistente_pendientes.sql en Supabase.' : 'No se ha podido cargar.'}</p>`;
    return;
  }
  pending = data;
  setAdminBadge('whatsapp', pending.length);
  const unattended = pending.filter(p => p.tipo === 'sin_atender');
  const questions = pending.filter(p => p.tipo === 'pregunta').sort((a, b) => b.veces - a.veces);
  list.innerHTML = pending.length === 0
    ? '<p class="p-4 text-sm text-[var(--eg-ink-soft)]">Nada pendiente.</p>'
    : [...unattended, ...questions].map(pendingHTML).join('');
}

function pendingHTML(p) {
  const lost = p.tipo === 'sin_atender';
  const phone = String(p.telefono).replace(/\D/g, '');
  return `
    <div class="p-4 border-b border-[var(--eg-border)] last:border-b-0 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
      <div class="min-w-0">
        <p class="text-sm font-semibold break-words ${lost ? 'text-[var(--eg-accent)]' : 'text-[var(--eg-ink)]'}">${lost ? `Cliente sin contestar: +${phone}` : escapeHTML(p.texto)}</p>
        ${lost ? `<p class="text-sm text-[var(--eg-ink-soft)] break-words">${escapeHTML(p.texto)}</p>` : ''}
        <p class="text-xs text-[var(--eg-ink-soft)] tabular-nums mt-0.5">${Number(p.veces) === 1 ? '1 vez' : `${Number(p.veces)} veces`} · ${escapeHTML(formatLocalDateTime(p.ultima))}</p>
      </div>
      <div class="flex gap-2 shrink-0">
        ${lost
          ? `<a href="tel:+${phone}" class="eg-btn-primary min-h-[44px] px-4 text-sm inline-flex items-center">Llamar</a>`
          : `<button type="button" data-pending-action="answer" data-id="${Number(p.id)}" class="eg-btn-primary min-h-[44px] px-4 text-sm">Responder</button>`}
        <button type="button" data-pending-action="done" data-id="${Number(p.id)}" class="eg-btn-secondary min-h-[44px] px-4 text-sm">${lost ? 'Hecho' : 'Descartar'}</button>
      </div>
    </div>`;
}

async function resolvePending(id) {
  const { error } = await getDB().from('asistente_pendientes').update({ resuelto: true }).eq('id', id).eq('tenant_id', TENANT_ID);
  if (error) showError('No se ha podido quitar de la lista', error, 'respuestas');
  await loadPending();
}

function handlePending(e) {
  const btn = e.target.closest('[data-pending-action]');
  const row = btn && pending.find(p => p.id === Number(btn.dataset.id));
  if (!row) return;
  if (btn.dataset.pendingAction === 'done') { btn.disabled = true; resolvePending(row.id); return; }
  fill({ tema: row.texto.slice(0, 60) });
  answering = row.id;
  byId('answers-form').scrollIntoView({ behavior: scrollMode(), block: 'center' });
  byId('answer-text').focus({ preventScroll: true });
}

// ==================== RESPUESTAS ====================
function fill({ id = '', tema = '', respuesta = '' } = {}) {
  answering = 0;
  byId('answer-id').value = id;
  byId('answer-topic').value = tema;
  byId('answer-text').value = respuesta;
  byId('answer-cancel').classList.toggle('hidden', !id);
}

async function save(e) {
  e.preventDefault();
  const id = Number(byId('answer-id').value);
  const row = { tenant_id: TENANT_ID, tema: byId('answer-topic').value.trim(), respuesta: byId('answer-text').value.trim() };
  if (!row.tema || !row.respuesta) return;
  const button = byId('answer-save');
  button.disabled = true;
  const table = getDB().from(TABLE);
  const { error } = id ? await table.update(row).eq('id', id).eq('tenant_id', TENANT_ID) : await table.insert(row);
  button.disabled = false;
  if (error) {
    if (error.code === '23505') showToast('Ya hay una respuesta para ese tema. Edítala.', true);
    else showError('No se ha guardado la respuesta', error, 'respuestas');
    return;
  }
  const solved = answering;
  fill();
  showToast('Guardado. El asistente ya lo sabe.');
  await Promise.all([load(), solved ? resolvePending(solved) : null]);
}

async function handleClick(e) {
  const topic = e.target.closest('[data-answer-topic]');
  if (topic) {
    fill({ tema: topic.dataset.answerTopic });
    byId('answer-text').focus();
    return;
  }
  const btn = e.target.closest('[data-answer-action]');
  const row = btn && rows.find(r => r.id === Number(btn.dataset.id));
  if (!row) return;
  if (btn.dataset.answerAction === 'edit') {
    fill(row);
    byId('answer-text').focus();
    return;
  }
  if (!window.confirm(`¿Borrar la respuesta sobre "${row.tema}"? El asistente dejará de saberlo.`)) return;
  const { error } = await getDB().from(TABLE).delete().eq('id', row.id).eq('tenant_id', TENANT_ID);
  if (error) { showError('No se ha borrado', error, 'respuestas'); return; }
  fill();
  await load();
}

export function initRespuestas() {
  byId('admin-answers-card')?.addEventListener('click', handleClick);
  byId('admin-pending-card')?.addEventListener('click', handlePending);
  byId('answers-form')?.addEventListener('submit', save);
  byId('answer-cancel')?.addEventListener('click', () => fill());
  document.addEventListener('session:closed', () => { rows = []; pending = []; byId('pending-list')?.replaceChildren(); fill(); });
  document.addEventListener('tab:changed', (e) => {
    if (e.detail?.tab === 'admin' && getCurrentUserRole() === 'superadmin') { load(); loadPending(); }
  });
}
