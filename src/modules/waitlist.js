// src/modules/waitlist.js
import { waitlistStore } from '../stores/WaitlistStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { zoneStore } from '../stores/ZoneStore.js';
import { getDB } from './auth.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { normalizeTime, getLocalDateString } from '../utils/date.js';
import { isValidPhone } from '../utils/validation.js';
import { TENANT_ID } from '../config.js';

let currentTurno = 'Mediodía';

export function initWaitlist() {
  waitlistStore.subscribe(() => renderWaitlist());
  bookingStore.subscribe(() => renderWaitlist());
  zoneStore.subscribe(() => renderWaitlist());
}

export function setCurrentTurno(turno) {
  currentTurno = turno;
}

export async function addFormToWaitlist() {
  const phone = document.getElementById('f-phone').value.replace(/\s+/g, '');
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();
  const fecha = document.getElementById('service-date').value;

  if (!phone || !name) { showToast('Rellena teléfono y nombre para añadir a lista de espera', true); return; }
  if (!isValidPhone(phone)) { showToast('Introduce un teléfono válido (9 a 15 dígitos)', true); return; }

  const tempId = Date.now();
  const newItem = { id: tempId, turno: currentTurno, time: normalizeTime(time), name, phone, pax, zone, notes };
  waitlistStore.addItem(newItem);

  const db = getDB();
  const { data, error } = await db.from('lista_espera').insert({
    tenant_id: TENANT_ID, fecha, turno: currentTurno, hora: time, nombre: name,
    telefono: phone, personas: pax, zona: zone, notas: notes
  }).select('id').single();

  if (error) {
    waitlistStore.removeItem(tempId);
    showToast('Error lista espera: ' + error.message, true);
    return;
  }

  const inserted = waitlistStore.getById(tempId);
  if (inserted) inserted.id = data.id;

  clearBookingForm();
  showToast(`${name} añadido a lista de espera`);
}

function clearBookingForm() {
  const form = document.getElementById('booking-form');
  if (form) form.reset();
  document.getElementById('f-phone').value = '';
  document.getElementById('f-name').value = '';
  document.getElementById('f-time').value = currentTurno === 'Mediodía' ? '14:30' : '21:30';
  document.getElementById('f-pax').value = '4';
  document.getElementById('f-zone').value = 'La Casona';
  document.getElementById('f-notes').value = '';
  document.getElementById('f-crm-notes').value = '';
  const alertBox = document.getElementById('crm-alert');
  if (alertBox) { alertBox.innerHTML = ''; alertBox.classList.add('hidden'); }
  document.getElementById('f-phone').focus();
}

export async function promoteWaitlist(id) {
  const itemIndex = waitlistStore.state.items.findIndex(w => w.id === id);
  if (itemIndex === -1) return;
  const item = waitlistStore.state.items[itemIndex];
  const fecha = document.getElementById('service-date').value;

  waitlistStore.removeItem(id);
  const tempBookingId = Date.now();
  const newBooking = {
    id: tempBookingId, turno: item.turno, time: normalizeTime(item.time),
    name: item.name, phone: item.phone, pax: item.pax, zone: item.zone,
    status: 'Confirmada', origin: 'Teléfono', waConfirmed: true,
    notes: item.notes ? `${item.notes} · Desde espera` : 'Desde lista de espera'
  };
  bookingStore.addBooking(newBooking);

  const db = getDB();
  const { data, error: insertError } = await db.from('reservas').insert({
    tenant_id: TENANT_ID, fecha, turno: item.turno, hora: item.time,
    nombre: item.name, telefono: item.phone, personas: item.pax,
    zona: item.zone, estado: 'Confirmada', origen: 'Teléfono',
    confirmada_wa: true, notas: item.notes ? `${item.notes} · Desde espera` : 'Desde lista de espera'
  }).select('id').single();

  if (insertError) {
    bookingStore.removeBooking(tempBookingId);
    waitlistStore.addItem(item);
    showToast('Error asignando mesa: ' + insertError.message, true);
    return;
  }

  const inserted = bookingStore.getById(tempBookingId);
  if (inserted) inserted.id = data.id;

  const { error: deleteError } = await db.from('lista_espera').delete().eq('id', id);
  if (deleteError) showToast('Mesa creada, pero no se quitó de espera: ' + deleteError.message, true);

  showToast(`Mesa asignada a ${item.name}`);
}

export async function removeWaitlist(id) {
  const itemIndex = waitlistStore.state.items.findIndex(w => w.id === id);
  if (itemIndex === -1) return;
  const removedItem = waitlistStore.state.items[itemIndex];
  waitlistStore.removeItem(id);

  const db = getDB();
  const { error } = await db.from('lista_espera').delete().eq('id', id);
  if (error) {
    waitlistStore.addItem(removedItem);
    showToast('Error quitando de lista de espera: ' + error.message, true);
    return;
  }
}

function renderWaitlist() {
  const turnoWaitlist = waitlistStore.getByTurno(currentTurno);
  const countEl = document.getElementById('waitlist-count');
  if (countEl) countEl.textContent = turnoWaitlist.length;

  const container = document.getElementById('waitlist-container');
  if (!container) return;

  if (turnoWaitlist.length === 0) {
    container.innerHTML = '<p class="p-4 text-xs text-stone-400 text-center">No hay clientes en lista de espera para este turno.</p>';
    return;
  }

  container.innerHTML = turnoWaitlist.map(w => `
    <div class="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-amber-50/40">
      <div>
        <span class="font-mono font-bold text-xs text-stone-700">${escapeHTML(w.time)}</span> ·
        <strong class="text-stone-900">${escapeHTML(w.name)}</strong>
        <span class="text-xs font-bold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded ml-1">${w.pax} pax</span>
        <span class="text-xs text-stone-600 ml-1">(${escapeHTML(w.zone)})</span>
        <div class="text-[11px] text-stone-500 font-mono">${escapeHTML(w.phone)} ${w.notes ? `· <span class="font-sans text-stone-700">${escapeHTML(w.notes)}</span>` : ''}</div>
      </div>
      <div class="flex items-center gap-1.5">
        <button type="button" onclick="promoteWaitlist(${w.id})" class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">Asignar Mesa + WA</button>
        <button type="button" onclick="removeWaitlist(${w.id})" class="text-stone-400 hover:text-rose-600 text-xs font-bold px-2 py-1">✕</button>
      </div>
    </div>
  `).join('');
}

// Expose globally for inline onclick handlers in renderWaitlist
window.promoteWaitlist = promoteWaitlist;
window.removeWaitlist = removeWaitlist;