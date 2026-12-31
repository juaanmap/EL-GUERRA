// src/modules/servicio/relevo.js — Notas que un turno deja al siguiente: un botón que avisa si hay algo sin leer, y se abren aparte
import { getDB, getCurrentUserEmail, getCurrentUserRole } from '../app/auth.js';
import { zoneStore } from '../../stores/ZoneStore.js';
import { showToast, showError, escapeHTML } from '../../utils/dom.js';
import { isNetworkError } from '../../utils/offlineStorage.js';
import { formatLocalDateTime, getLocalDateString } from '../../utils/date.js';
import { TENANT_ID } from '../../config.js';
import { closeModal } from '../app/ui.js';

const DAYS_BACK = 7; // una nota sin leer sigue saliendo como mucho una semana

let notes = null; // null = no se sabe todavía o falta la tabla en la base de datos
let channel = null;
let reloadTimer = null;

const selectedDate = () => document.getElementById('service-date')?.value || getLocalDateString();
const shortName = (email) => String(email || '').split('@')[0];

/** Las que faltan por ver y las del día elegido. */
async function loadNotes() {
  if (!getCurrentUserEmail()) return;
  const date = selectedDate();
  const { data, error } = await getDB()
    .from('notas_relevo')
    .select('id, fecha, turno, texto, autor, visto_por, visto_en, created_at')
    .eq('tenant_id', TENANT_ID)
    .or(`fecha.eq.${date},and(visto_en.is.null,fecha.gte.${getLocalDateString(-DAYS_BACK)})`)
    .order('created_at', { ascending: false })
    .limit(50);

  if (date !== selectedDate()) return; // ya se ha cambiado de día
  if (error) {
    // Sin la tabla (falta el SQL 04) el botón no se enseña
    if (!isNetworkError(error) && !['PGRST205', '42P01'].includes(error.code)) showError('Error cargando el relevo', error, 'relevo');
    return;
  }
  notes = data || [];
  subscribe();
  render();
}

// Canal propio: si fallara, no se lleva por delante el directo de las reservas
function subscribe() {
  if (channel) return;
  channel = getDB()
    .channel(`relevo-${TENANT_ID}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notas_relevo' }, () => {
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(loadNotes, 250);
    })
    .subscribe();
}

function reset() {
  clearTimeout(reloadTimer);
  if (channel) getDB().removeChannel(channel);
  channel = null;
  notes = null;
  const input = document.getElementById('relevo-input');
  if (input) input.value = '';
  closeModal('relevo');
  render();
}

function render() {
  const openBtn = document.getElementById('relevo-open');
  const list = document.getElementById('relevo-list');
  if (!openBtn || !list) return;

  const unread = (notes || []).filter(n => !n.visto_en);
  const seen = (notes || []).filter(n => n.visto_en);
  openBtn.classList.toggle('hidden', notes === null);
  openBtn.classList.toggle('eg-btn-primary', unread.length > 0);
  openBtn.classList.toggle('eg-btn-secondary', unread.length === 0);
  openBtn.textContent = unread.length === 0 ? 'Notas del turno' : unread.length === 1 ? '1 nota sin leer' : `${unread.length} notas sin leer`;
  for (const id of ['badge-notas', 'mobile-badge-notas']) {
    const badge = document.getElementById(id);
    if (!badge) continue;
    badge.textContent = String(unread.length);
    badge.classList.toggle('hidden', unread.length === 0);
  }

  const seenOpen = list.querySelector('details')?.open;
  list.innerHTML = `
    ${unread.length > 0
      ? `<ul class="divide-y divide-[var(--eg-border)]">${unread.map(renderNote).join('')}</ul>`
      : '<p class="py-3 text-sm text-[var(--eg-ink-soft)]">No hay notas sin leer.</p>'}
    ${unread.length > 1 ? '<button type="button" data-relevo-action="seen-all" class="eg-btn-secondary w-full min-h-[48px] text-sm">Todas leídas</button>' : ''}
    ${seen.length > 0 ? `
      <details class="mt-3 border-t border-[var(--eg-border)]" ${seenOpen ? 'open' : ''}>
        <summary class="py-3 min-h-[44px] text-sm font-semibold text-[var(--eg-ink-soft)] cursor-pointer select-none">Ya leídas (${seen.length})</summary>
        <ul class="divide-y divide-[var(--eg-border)]">${seen.map(renderNote).join('')}</ul>
      </details>` : ''}
  `;
}

function renderNote(n) {
  const canDelete = n.autor === getCurrentUserEmail() || getCurrentUserRole() === 'superadmin';
  return `
    <li class="py-3 flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-base text-[var(--eg-ink)] break-words whitespace-pre-line ${n.visto_en ? '' : 'font-semibold'}">${escapeHTML(n.texto)}</p>
        <p class="text-xs text-[var(--eg-ink-soft)] mt-0.5">${escapeHTML(n.turno)} · ${escapeHTML(shortName(n.autor))} · ${escapeHTML(formatLocalDateTime(n.created_at))}${n.visto_en ? ` · Leída por ${escapeHTML(shortName(n.visto_por))}` : ''}</p>
      </div>
      <div class="shrink-0 flex items-center gap-1">
        ${n.visto_en ? '' : `<button type="button" data-relevo-action="seen" data-id="${Number(n.id)}" class="eg-btn-secondary min-h-[44px] px-3.5 text-sm">Leída</button>`}
        ${canDelete ? `<button type="button" data-relevo-action="delete" data-id="${Number(n.id)}" aria-label="Borrar nota" class="w-11 h-11 text-xl text-[var(--eg-ink-soft)] hover:text-[var(--eg-danger)]">&times;</button>` : ''}
      </div>
    </li>`;
}

async function addNote(e) {
  e.preventDefault();
  const input = document.getElementById('relevo-input');
  const btn = document.getElementById('relevo-save');
  const texto = input.value.trim();
  if (!texto || btn.disabled) return;

  btn.disabled = true;
  try {
    const { error } = await getDB().from('notas_relevo')
      .insert({ tenant_id: TENANT_ID, fecha: selectedDate(), turno: zoneStore.currentTurno, texto });
    if (error) {
      if (isNetworkError(error)) showToast('Sin cobertura: la nota no se ha guardado. No la borres y prueba en un rato', true);
      else showError('No se pudo guardar la nota', error, 'relevo');
      return;
    }
    input.value = '';
    showToast('Nota guardada para el siguiente turno');
    await loadNotes();
  } finally {
    btn.disabled = false;
  }
}

async function handleAction(e) {
  const btn = e.target.closest('[data-relevo-action]');
  if (!btn || btn.disabled) return;
  const ids = btn.dataset.relevoAction === 'seen-all' ? notes.filter(n => !n.visto_en).map(n => n.id) : [Number(btn.dataset.id)];
  const isDelete = btn.dataset.relevoAction === 'delete';
  if (isDelete && !window.confirm('¿Borrar esta nota?')) return;

  btn.disabled = true;
  const table = getDB().from('notas_relevo');
  // Quién la ha visto lo escribe la base de datos, no la app
  const { error } = isDelete
    ? await table.delete().in('id', ids)
    : await table.update({ visto_en: new Date().toISOString() }).in('id', ids);
  if (error) {
    btn.disabled = false;
    if (isNetworkError(error)) showToast('Sin cobertura: prueba cuando vuelva la red', true);
    else showError('No se pudo cambiar la nota', error, 'relevo');
    return;
  }
  await loadNotes();
}

export function initRelevo() {
  const modal = document.getElementById('relevo-modal');
  document.getElementById('relevo-open')?.addEventListener('click', () => {
    modal.classList.remove('hidden');
    loadNotes();
  });
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal('relevo'); });
  document.getElementById('relevo-form')?.addEventListener('submit', addNote);
  document.getElementById('relevo-list')?.addEventListener('click', handleAction);
  document.addEventListener('stores:updated', loadNotes);
  document.addEventListener('session:closed', reset);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && notes !== null) loadNotes();
  });
}
