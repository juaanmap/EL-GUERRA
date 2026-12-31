// src/modules/servicio/waitlist.js
import { icon } from '../../utils/icons.js';
import { getPreparation } from '../../utils/preparation.js';
import { readPrepFields } from './preparar.js';
import { waitlistStore } from '../../stores/WaitlistStore.js';
import { zoneStore } from '../../stores/ZoneStore.js';
import { getDB, reloadBookingsAndCustomers } from '../app/auth.js';
import { clearBookingForm } from './bookings.js';
import { showToast, showError, escapeHTML } from '../../utils/dom.js';
import { emptyStateHTML, focusBookingForm, toggleBookingForm } from '../../utils/emptyState.js';
import { normalizeTime } from '../../utils/date.js';
import { cleanPhone, validateBookingForm } from '../../utils/validation.js';
import { TENANT_ID } from '../../config.js';

export function initWaitlist() {
  waitlistStore.subscribe(() => renderWaitlist());
  zoneStore.subscribe(() => renderWaitlist());

  document.getElementById('btn-add-waitlist')?.addEventListener('click', addFormToWaitlist);

  document.getElementById('waitlist-container')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-empty-action]')) {
      focusBookingForm();
      showToast('Rellena los datos y pulsa "A lista de espera"');
      return;
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.dataset.action === 'promote') promoteWaitlist(id);
    else if (btn.dataset.action === 'remove') removeWaitlist(id);
  });

  renderWaitlist();
}

async function addFormToWaitlist() {
  const btn = document.getElementById('btn-add-waitlist');
  if (btn?.disabled) return;

  const phone = cleanPhone(document.getElementById('f-phone').value);
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  // En espera solo hay notas: el menú y las alergias se guardan ahí escritos
  const prep = readPrepFields('f');
  const notes = [document.getElementById('f-notes').value.trim(), ...getPreparation(prep).map(p => p.text)].filter(Boolean).join(' · ');
  const fecha = document.getElementById('service-date').value;
  const currentTurno = zoneStore.currentTurno;

  const { isValid, errors } = validateBookingForm({ phone, name, time, pax, zone, fecha, turno: currentTurno });
  if (!isValid || prep.error) {
    showToast(Object.values(errors)[0] || prep.error, true);
    return;
  }

  if (btn) btn.disabled = true;

  const tempId = -Date.now();
  const newItem = {
    id: tempId,
    turno: currentTurno,
    time: normalizeTime(time),
    name,
    phone,
    pax,
    zone,
    notes
  };
  waitlistStore.addItem(newItem);

  try {
    const db = getDB();
    const { data, error } = await db.from('lista_espera').insert({
      tenant_id: TENANT_ID,
      fecha,
      turno: currentTurno,
      hora: time,
      nombre: name,
      telefono: phone,
      personas: pax,
      zona: zone,
      notas: notes
    }).select('id').single();

    if (error) {
      waitlistStore.removeItem(tempId);
      showError('Error lista de espera', error, 'waitlist');
      return;
    }

    waitlistStore.updateItem(tempId, { id: data.id });
    clearBookingForm();
    toggleBookingForm(false);
    showToast(`${name} añadido a lista de espera (${currentTurno})`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

/** Devuelve true si la reserva se ha creado. `zone` cambia el salón que pidió (hueco de una cancelación). */
export async function promoteWaitlist(id, { zone } = {}) {
  const item = waitlistStore.getById(id);
  if (!item) return false;
  const fecha = document.getElementById('service-date').value;

  waitlistStore.removeItem(id);

  const db = getDB();
  const notasReserva = item.notes ? `${item.notes} · Desde espera` : 'Desde lista de espera';

  const { error: rpcError } = await db.rpc('crear_reserva_con_cliente', {
    p_fecha: fecha,
    p_turno: item.turno,
    p_hora: item.time,
    p_nombre: item.name,
    p_telefono: item.phone,
    p_personas: item.pax,
    p_zona: zone || item.zone,
    p_notas_reserva: notasReserva,
    p_notas_crm: ''
  });

  if (rpcError) {
    waitlistStore.addItem(item);
    showError('Error pasando a reservas', rpcError, 'waitlist');
    return false;
  }

  const { error: deleteError } = await db.from('lista_espera').delete().eq('id', id);
  if (deleteError) {
    showError('Reserva creada, pero no se quitó de espera', deleteError, 'waitlist');
  }

  await reloadBookingsAndCustomers();
  showToast(`${item.name} pasado a reservas confirmadas`);
  return true;
}

async function removeWaitlist(id) {
  const removedItem = waitlistStore.getById(id);
  if (!removedItem) return;
  waitlistStore.removeItem(id);

  const db = getDB();
  const { error } = await db.from('lista_espera').delete().eq('id', id);
  if (error) {
    waitlistStore.addItem(removedItem);
    showError('Error quitando de lista de espera', error, 'waitlist');
  }
}

function renderWaitlist() {
  const turnoWaitlist = waitlistStore.getByTurno(zoneStore.currentTurno);
  const countEl = document.getElementById('waitlist-count');
  if (countEl) countEl.textContent = turnoWaitlist.length;

  const container = document.getElementById('waitlist-container');
  if (!container) return;

  if (turnoWaitlist.length === 0) {
    container.innerHTML = emptyStateHTML({
      text: 'Nadie en lista de espera para este turno.',
      action: 'new-waitlist',
      label: 'Añadir a espera',
      iconName: 'users',
    });
    return;
  }

  container.innerHTML = turnoWaitlist.map(w => `
    <article class="px-3 md:px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="flex-1 min-w-[14rem]">
        <div class="flex items-baseline gap-2 text-[var(--eg-ink)]">
          <span class="shrink-0 font-mono font-semibold text-base tabular-nums">${escapeHTML(w.time)}</span>
          <h3 class="flex-1 min-w-0 font-semibold text-base leading-snug break-words">${escapeHTML(w.name)}</h3>
          <span class="shrink-0 text-xs text-[var(--eg-ink-soft)] tabular-nums"><strong class="text-xl leading-none text-[var(--eg-ink)]">${Number(w.pax)}</strong> pax</span>
        </div>
        <p class="mt-1 text-sm text-[var(--eg-ink-soft)] break-words"><span class="tabular-nums">${escapeHTML(w.phone)}</span> · ${escapeHTML(w.zone)}${w.notes ? ` · ${escapeHTML(w.notes)}` : ''}</p>
      </div>
      <div class="w-full sm:w-auto flex items-center gap-1.5">
        <button type="button" data-action="promote" data-id="${Number(w.id)}" class="eg-btn-primary flex-1 min-h-[44px] text-sm px-3">Pasar a reservas</button>
        <button type="button" data-action="remove" data-id="${Number(w.id)}" title="Quitar de espera" aria-label="Quitar de espera a ${escapeHTML(w.name)}" class="eg-icon-btn w-11 h-11 shrink-0 inline-flex items-center justify-center is-danger">${icon('x')}</button>
      </div>
    </article>
  `).join('');
}