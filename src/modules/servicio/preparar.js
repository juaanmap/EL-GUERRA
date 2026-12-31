// src/modules/servicio/preparar.js — "Preparar antes del turno" y los campos de menú, celebración y alergias
import { bookingStore } from '../../stores/BookingStore.js';
import { customerStore } from '../../stores/CustomerStore.js';
import { zoneStore } from '../../stores/ZoneStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getPreparation, preparationTagsHTML, summarizePreparation } from '../../utils/preparation.js';

let ready = false; // falta el SQL 06: los campos no se enseñan

export const preparationReady = () => ready;

export function setPreparationReady(value) {
  ready = value;
  document.querySelectorAll('[data-needs-prep]').forEach(el => el.classList.toggle('hidden', !value));
}

const field = (prefix, name) => document.getElementById(`${prefix}-${name}`);

/** Los mismos campos en el formulario (f-) y en la ventana de editar (edit-). */
export function initPrepFields() {
  for (const prefix of ['f', 'edit']) {
    const container = document.getElementById(`${prefix}-prep-fields`);
    if (!container) continue;
    const input = (name, label, attrs) => `
      <div>
        <label for="${prefix}-${name}" class="block text-xs font-semibold text-[var(--eg-ink-soft)] mb-1">${label}</label>
        <input id="${prefix}-${name}" ${attrs} class="eg-input w-full min-h-[44px] px-3 text-sm" />
      </div>`;
    container.innerHTML = `
      ${input('allergies', 'Alergias de la mesa', 'type="text" maxlength="120" placeholder="Ej: 1 celíaco, 2 sin marisco"')}
      <div class="grid grid-cols-[1fr_6rem] gap-2.5">
        ${input('menu', 'Menú cerrado', 'type="text" maxlength="60" placeholder="Ej: Menú Navidad 35 €"')}
        ${input('menu-count', 'Cuántos', 'type="number" min="1" max="500" inputmode="numeric"')}
      </div>
      ${input('celebration', 'Celebración o tarta', 'type="text" maxlength="80" placeholder="Ej: Cumpleaños, traen tarta"')}`;
  }
}

export function readPrepFields(prefix) {
  const text = (name) => field(prefix, name)?.value.trim() || '';
  const menuCount = text('menu-count') ? Number(text('menu-count')) : null;
  let error = '';
  if (menuCount !== null && !(Number.isInteger(menuCount) && menuCount >= 1 && menuCount <= 500)) error = 'Número de menús entre 1 y 500';
  return {
    menu: text('menu'),
    menuCount,
    celebration: text('celebration'),
    allergies: text('allergies'),
    error,
  };
}

export function writePrepFields(prefix, b) {
  const set = (name, value) => { const el = field(prefix, name); if (el) el.value = value ?? ''; };
  set('menu', b.menu);
  set('menu-count', b.menuCount);
  set('celebration', b.celebration);
  set('allergies', b.allergies);
}

export function clearPrepFields(prefix) {
  writePrepFields(prefix, {});
  document.getElementById(`${prefix}-prep`)?.removeAttribute('open');
}

/** Las etiquetas rápidas que tienen campo propio llevan a él. Devuelve false si van a las notas. */
export function openPrepField(tag) {
  const target = { Alergia: 'allergies', 'Cumpleaños': 'celebration', 'Menú cerrado': 'menu' }[tag];
  if (!ready || !target) return false;
  document.getElementById('f-prep').open = true;
  const input = field('f', target);
  if (tag === 'Cumpleaños' && !input.value) input.value = tag;
  input.focus();
  return true;
}

function render() {
  const card = document.getElementById('prep-card');
  if (!card) return;
  const items = bookingStore.getActiveByTurno(zoneStore.currentTurno)
    .map(booking => {
      const customerNotes = customerStore.findByPhone(booking.phone)?.notes || '';
      return { booking, customerNotes, prep: getPreparation(booking, customerNotes) };
    })
    .filter(i => i.prep.length > 0)
    .sort((a, b) => a.booking.time.localeCompare(b.booking.time));

  card.classList.toggle('hidden', items.length === 0);
  // Las alergias se ven aunque esté plegado
  document.getElementById('prep-totals').innerHTML = escapeHTML(summarizePreparation(items))
    .replace(/\d+ con alergias/, '<strong class="text-[var(--eg-accent)]">$&</strong>');
  document.getElementById('prep-list').innerHTML = items.map(({ booking: b, customerNotes, prep }) => `
    <li class="px-4 py-3">
      <p class="text-sm text-[var(--eg-ink)] break-words"><strong class="tabular-nums">${escapeHTML(b.time)}</strong> · <strong>${escapeHTML(b.name)}</strong> · ${Number(b.pax)} pax · ${escapeHTML(b.zone)}</p>
      ${preparationTagsHTML(b, customerNotes)}
      ${prep.some(p => p.fromNotes) ? `<p class="text-sm text-[var(--eg-ink-soft)] mt-1 break-words">${escapeHTML(b.notes)}</p>` : ''}
    </li>`).join('');
}

export function initPreparar() {
  bookingStore.subscribe(render);
  customerStore.subscribe(render);
  zoneStore.subscribe(render);
}
