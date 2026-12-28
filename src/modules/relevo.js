// src/modules/relevo.js — Notas que un turno deja al siguiente
import { getDB, getCurrentUserEmail, getCurrentUserRole } from './auth.js';
import { zoneStore } from '../stores/ZoneStore.js';
import { showToast, showError, escapeHTML } from '../utils/dom.js';
import { isNetworkError } from '../utils/offlineStorage.js';
import { formatLocalDateTime, getLocalDateString } from '../utils/date.js';
import { TENANT_ID } from '../config.js';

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
    // Sin la tabla (falta el SQL 04) la tarjeta no se enseña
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
  render();
}

function render() {
  const card = document.getElementById('relevo-card');
  const list = document.getElementById('relevo-list');
  if (!card || !list) return;
  card.classList.toggle('hidden', notes === null);
  if (notes === null) {
    list.innerHTML = '';
    return;
  }

  const pending = notes.filter(n => !n.visto_en).length;
  const count = document.getElementById('relevo-count');
  count.textContent = pending === 1 ? '1 sin ver' : `${pending} sin ver`;
  count.classList.toggle('hidden', pending === 0);

  const canDelete = (n) => n.autor === getCurrentUserEmail() || getCurrentUserRole() === 'superadmin';
  const sorted = [...notes].sort((a, b) => Number(Boolean(a.visto_en)) - Number(Boolean(b.visto_en)));
  list.innerHTML = sorted.map(n => `
    <li class="py-3 flex items-start justify-between gap-3 ${n.visto_en ? 'opacity-70' : ''}">
      <div class="min-w-0">
        <p class="text-sm text-[var(--eg-ink)] break-words whitespace-pre-line ${n.visto_en ? '' : 'font-semibold'}">${escapeHTML(n.texto)}</p>
        <p class="text-xs text-[var(--eg-ink-soft)] mt-0.5">${escapeHTML(n.turno)} · ${escapeHTML(shortName(n.autor))} · ${escapeHTML(formatLocalDateTime(n.created_at))}${n.visto_en ? ` · Visto por ${escapeHTML(shortName(n.visto_por))}` : ''}</p>
      </div>
      <div class="shrink-0 flex items-center gap-1">
        ${n.visto_en ? '' : `<button type="button" data-relevo-action="seen" data-id="${Number(n.id)}" class="eg-btn-secondary min-h-[44px] px-3.5 text-sm">Visto</button>`}
        ${canDelete(n) ? `<button type="button" data-relevo-action="delete" data-id="${Number(n.id)}" aria-label="Borrar nota" class="w-11 h-11 text-xl text-[var(--eg-ink-soft)] hover:text-rose-700">&times;</button>` : ''}
      </div>
    </li>
  `).join('');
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
  const id = Number(btn.dataset.id);
  const isDelete = btn.dataset.relevoAction === 'delete';
  if (isDelete && !window.confirm('¿Borrar esta nota?')) return;

  btn.disabled = true;
  const table = getDB().from('notas_relevo');
  // Quién la ha visto lo escribe la base de datos, no la app
  const { error } = isDelete
    ? await table.delete().eq('id', id)
    : await table.update({ visto_en: new Date().toISOString() }).eq('id', id);
  if (error) {
    btn.disabled = false;
    if (isNetworkError(error)) showToast('Sin cobertura: prueba cuando vuelva la red', true);
    else showError('No se pudo cambiar la nota', error, 'relevo');
    return;
  }
  await loadNotes();
}

export function initRelevo() {
  document.getElementById('relevo-form')?.addEventListener('submit', addNote);
  document.getElementById('relevo-list')?.addEventListener('click', handleAction);
  document.addEventListener('stores:updated', loadNotes);
  document.addEventListener('session:closed', reset);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && notes !== null) loadNotes();
  });
}
