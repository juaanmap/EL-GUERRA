// src/modules/bookings.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { getDB, getCurrentUserRole } from './auth.js';
import { showToast, escapeHTML, syncZoneSelects } from '../utils/dom.js';
import { normalizeTime, getLocalDateString } from '../utils/date.js';
import { isValidPhone } from '../utils/validation.js';
import { TENANT_ID } from '../config.js';
import { addFormToWaitlist } from './waitlist.js';

let currentTurno = 'Mediodía';
let currentZoneFilter = 'TODAS';

export function initBookings() {
  // Subscribe to store changes
  zoneStore.subscribe(() => renderZones());
  bookingStore.subscribe(() => {
    renderBookings();
    renderShiftSummary();
    renderTimeline();
  });

  // Initialize UI handlers
  setupTurnoButtons();
  setupZoneFilters();
  setupBookingForm();
  setupSearch();
  setupStatusFilter();
  setupDateChange();

  // Initial render
  renderAll();
}

function setupDateChange() {
  const dateInput = document.getElementById('service-date');
  if (dateInput) {
    dateInput.addEventListener('change', async () => {
      await loadDataForDate(dateInput.value);
    });
  }
}

async function loadDataForDate(date) {
  const db = getDB();
  const [resZonas, resCierres, resClientes, resReservas, resEspera, resBebidas] = await Promise.all([
    db.from('zonas').select('*').eq('tenant_id', TENANT_ID).order('id'),
    db.from('cierres_zona').select('zona_nombre, cerrada').eq('tenant_id', TENANT_ID).eq('fecha', date),
    db.from('clientes').select('*').eq('tenant_id', TENANT_ID).order('visitas', { ascending: false }),
    db.from('reservas').select('*').eq('tenant_id', TENANT_ID).eq('fecha', date),
    db.from('lista_espera').select('*').eq('tenant_id', TENANT_ID).eq('fecha', date),
    db.from('bebidas').select('*').eq('tenant_id', TENANT_ID).order('caducidad', { ascending: true })
  ]);

  const firstError = resZonas.error || resCierres.error || resClientes.error || resReservas.error || resEspera.error || resBebidas.error;
  if (firstError) {
    showToast('Error cargando datos: ' + firstError.message, true);
    return;
  }

  const closuresMap = new Map();
  (resCierres.data || []).forEach(c => closuresMap.set(c.zona_nombre, c.cerrada));

  let zones = [];
  if (resZonas.data && resZonas.data.length > 0) {
    zones = resZonas.data.map(z => {
      const closedToday = closuresMap.has(z.nombre) ? closuresMap.get(z.nombre) : !z.activa;
      return { id: z.id, name: z.nombre, env: z.ambiente, capacity: z.aforo_orientativo, active: !closedToday };
    });
  }
  zoneStore.setZones(zones);
  syncZoneSelects(zones);

  const customers = (resClientes.data || []).map(c => ({
    id: c.id, phone: c.telefono || '', name: c.nombre || 'Sin nombre',
    visits: c.visitas || 1, favZone: c.zona_favorita || 'La Casona', notes: c.notas || ''
  }));
  customerStore.setCustomers(customers);

  const bookings = (resReservas.data || []).map(r => ({
    id: r.id, turno: r.turno, time: normalizeTime(r.hora),
    name: r.nombre || 'Cliente sin nombre', phone: r.telefono || '',
    pax: r.personas, zone: r.zona, status: r.estado, origin: r.origen,
    waConfirmed: r.confirmada_wa, notes: r.notas || ''
  }));
  bookingStore.setBookings(bookings);

  // waitlist and stock handled by their own modules
}

function setupTurnoButtons() {
  document.getElementById('btn-mediodia')?.addEventListener('click', () => setTurno('Mediodía'));
  document.getElementById('btn-noche')?.addEventListener('click', () => setTurno('Noche'));
}

export function setTurno(turno) {
  currentTurno = turno;
  zoneStore.setTurno(turno);
  document.getElementById('list-turno-label').textContent = turno;
  document.getElementById('btn-mediodia').className = turno === 'Mediodía'
    ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
    : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  document.getElementById('btn-noche').className = turno === 'Noche'
    ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
    : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  document.getElementById('f-time').value = turno === 'Mediodía' ? '14:30' : '21:30';
}

function setupZoneFilters() {
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => setZoneFilter(btn.dataset.zone));
  });
}

function setZoneFilter(zone) {
  currentZoneFilter = zone;
  zoneStore.setZoneFilter(zone);
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.className = btn.dataset.zone === zone
      ? 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-stone-900 text-white'
      : 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-stone-100 text-stone-700 hover:bg-stone-200';
  });
  renderBookings();
}

function setupBookingForm() {
  const form = document.getElementById('booking-form');
  form?.addEventListener('submit', addManualBooking);
  document.getElementById('btn-clear-form')?.addEventListener('click', clearBookingForm);
  document.getElementById('btn-add-waitlist')?.addEventListener('click', addFormToWaitlist);
}

function setupSearch() {
  const search = document.getElementById('booking-search');
  search?.addEventListener('input', renderBookings);
}

function setupStatusFilter() {
  const filter = document.getElementById('status-filter');
  filter?.addEventListener('change', renderBookings);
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

// Tag buttons
document.querySelectorAll('[onclick^="appendTag"]').forEach(btn => {
  const tag = btn.textContent.replace('+ ', '').trim();
  btn.onclick = () => appendTag(tag);
});

function appendTag(tag) {
  const input = document.getElementById('f-notes');
  const current = input.value.trim();
  if (current.includes(tag)) return;
  input.value = current ? `${current} · ${tag}` : tag;
}

async function addManualBooking(e) {
  e.preventDefault();
  const phone = document.getElementById('f-phone').value.replace(/\s+/g, '');
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();
  const permanentNotes = document.getElementById('f-crm-notes').value.trim();
  const fecha = document.getElementById('service-date').value;

  if (!phone || !name) { showToast('Debes escribir teléfono y nombre del cliente', true); return; }
  if (!isValidPhone(phone)) { showToast('Introduce un teléfono válido (9 a 15 dígitos)', true); return; }

  // Optimistic add
  const tempId = Date.now();
  const newBooking = {
    id: tempId, turno: currentTurno, time: normalizeTime(time), name, phone, pax,
    zone, status: 'Confirmada', origin: 'Teléfono', waConfirmed: false, notes
  };
  bookingStore.addBooking(newBooking);

  const db = getDB();
  const { error } = await db.rpc('crear_reserva_con_cliente', {
    p_fecha: fecha, p_turno: currentTurno, p_hora: time, p_nombre: name,
    p_telefono: phone, p_personas: pax, p_zona: zone,
    p_notas_reserva: notes, p_notas_crm: permanentNotes
  });

  if (error) {
    bookingStore.removeBooking(tempId);
    showToast('Error al guardar reserva: ' + error.message, true);
    return;
  }

  clearBookingForm();
  showToast(`Reserva de ${name} añadida`);
}

async function lookupCustomer(rawPhone) {
  const clean = rawPhone.replace(/\s+/g, '');
  const alertBox = document.getElementById('crm-alert');
  if (!alertBox) return;
  if (clean.length < 9) { alertBox.classList.add('hidden'); return; }

  let found = customerStore.findByPhone(clean);

  if (!found && isValidPhone(clean)) {
    const db = getDB();
    const { data } = await db
      .from('clientes')
      .select('id, telefono, nombre, visitas, zona_favorita, notas')
      .eq('tenant_id', TENANT_ID)
      .eq('telefono', clean)
      .maybeSingle();

    if (data) {
      found = { id: data.id, phone: data.telefono || '', name: data.nombre || 'Sin nombre',
        visits: data.visitas || 1, favZone: data.zona_favorita || 'La Casona', notes: data.notas || '' };
    }
  }

  if (found) {
    document.getElementById('f-name').value = found.name;
    document.getElementById('f-zone').value = found.favZone;
    const crmNotesInput = document.getElementById('f-crm-notes');
    if (crmNotesInput && !crmNotesInput.value) crmNotesInput.value = found.notes || '';
    alertBox.classList.remove('hidden');
    alertBox.innerHTML = `<strong>Cliente habitual (${found.visits} visitas)</strong> · Suele reservar en <strong>${escapeHTML(found.favZone)}</strong>.<br><span class="text-[11px]">"${escapeHTML(found.notes)}"</span>`;
  } else {
    alertBox.classList.add('hidden');
  }
}

// Expose globally for inline handlers
window.lookupCustomer = lookupCustomer;
window.appendTag = appendTag;
window.clearBookingForm = clearBookingForm;

function renderShiftSummary() {
  const allTurno = bookingStore.getByTurno(currentTurno);
  const turnoList = allTurno.filter(b => b.status !== 'Cancelada');
  const cancelledTurno = allTurno.filter(b => b.status === 'Cancelada').length;

  const totalPax = turnoList.reduce((sum, b) => sum + b.pax, 0);
  const waCount = turnoList.filter(b => b.origin === 'WhatsApp').length;
  const telCount = turnoList.filter(b => b.origin === 'Teléfono').length;
  const confirmedAntiNoShow = turnoList.filter(b => b.waConfirmed).length;

  document.getElementById('shift-summary-bar').innerHTML = `
    <div class="bg-stone-100 border border-stone-200 px-3 py-1.5 rounded-lg">
      <span class="text-stone-500">Total turno:</span>
      <strong class="text-stone-900 ml-1">${totalPax} pax</strong> <span class="text-stone-500">(${turnoList.length} res.)</span>
    </div>
    <div class="bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg text-emerald-900">
      <span>WA: <strong>${waCount}</strong> · Tel: <strong>${telCount}</strong></span>
    </div>
    <div class="bg-sky-50 border border-sky-200 px-3 py-1.5 rounded-lg text-sky-900">
      <span>Reconfirmadas: <strong>${confirmedAntiNoShow}/${turnoList.length}</strong></span>
    </div>
    ${cancelledTurno > 0 ? `<div class="bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-lg text-rose-800">Canceladas: <strong>${cancelledTurno}</strong></div>` : ''}
  `;
}

function renderZones() {
  const container = document.getElementById('zone-cards');
  if (!container) return;
  container.innerHTML = '';

  zoneStore.state.zones.forEach(z => {
    const pax = bookingStore.getByTurnoAndZone(currentTurno, z.name)
      .filter(b => b.status !== 'Cancelada')
      .reduce((sum, b) => sum + b.pax, 0);

    const over = pax > z.capacity;
    const pct = Math.min(100, Math.round((pax / z.capacity) * 100));

    container.innerHTML += `
      <div class="bg-white rounded-xl border ${!z.active ? 'border-stone-300 opacity-65' : over ? 'border-amber-400' : 'border-stone-200'} p-3.5 shadow-sm">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${z.env === 'Exterior' ? 'bg-sky-100 text-sky-800' : 'bg-stone-100 text-stone-600'}">${escapeHTML(z.env)}</span>
            <h3 class="font-bold text-stone-900 text-sm mt-1">${escapeHTML(z.name)}</h3>
          </div>
          <button type="button" data-zone="${escapeHTML(z.name)}" onclick="toggleZoneActive(this.dataset.zone)" class="text-[11px] font-semibold px-2 py-0.5 rounded border ${z.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}">
            ${z.active ? 'Activa' : 'Cerrada'}
          </button>
        </div>
        <div class="mt-3 flex items-baseline justify-between">
          <span class="text-xl font-black ${over ? 'text-amber-600' : 'text-stone-900'}">${pax} <span class="text-xs font-normal text-stone-400">/ ${z.capacity} orient.</span></span>
          ${over ? '<span class="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">+Aforo flexible</span>' : ''}
        </div>
        <div class="w-full bg-stone-100 h-1.5 rounded-full mt-2 overflow-hidden">
          <div class="h-full ${over ? 'bg-amber-500' : 'bg-emerald-500'}" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  });

  const rainBtn = document.getElementById('btn-lluvia');
  if (rainBtn) {
    const anyExteriorActive = zoneStore.state.zones.some(z => z.env === 'Exterior' && z.active);
    if (anyExteriorActive) {
      rainBtn.textContent = 'Modo Lluvia (Cerrar Exterior)';
      rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-200 transition';
    } else {
      rainBtn.textContent = 'Reactivar Exterior (Solo este día)';
      rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 transition';
    }
  }
}

function renderTimeline() {
  const slots = currentTurno === 'Mediodía'
    ? ['13:30', '13:45', '14:00', '14:15', '14:30', '15:00', '15:30']
    : ['20:30', '21:00', '21:15', '21:30', '21:45', '22:00', '22:30'];

  const turnoBookings = bookingStore.getActiveByTurno(currentTurno);
  let maxPax = 0;
  let peakSlot = '—';

  const slotData = slots.map(s => {
    const pax = turnoBookings.filter(b => normalizeTime(b.time) === s).reduce((acc, b) => acc + b.pax, 0);
    if (pax > maxPax) { maxPax = pax; peakSlot = s; }
    return { time: s, pax };
  });

  document.getElementById('peak-badge').textContent =
    maxPax > 0 ? `Hora punta: ${peakSlot} (${maxPax} pax)` : 'Sin picos registrados';

  document.getElementById('arrival-timeline').innerHTML = slotData.map(item => {
    const isPeak = item.pax === maxPax && maxPax > 0;
    return `
      <div class="rounded-lg border ${isPeak ? 'border-amber-400 bg-amber-50' : 'border-stone-200 bg-stone-50'} p-2 text-center">
        <p class="text-xs font-mono font-bold text-stone-700">${item.time}</p>
        <p class="text-sm font-black ${isPeak ? 'text-amber-700' : 'text-stone-900'} mt-0.5">${item.pax} <span class="text-[10px] font-normal">pax</span></p>
      </div>
    `;
  }).join('');
}

function renderBookings() {
  const tbody = document.getElementById('bookings-tbody');
  const query = (document.getElementById('booking-search')?.value || '').toLowerCase();
  const statusFilter = document.getElementById('status-filter')?.value || 'TODOS';

  let list = bookingStore.getByTurno(currentTurno);

  if (statusFilter === 'CANCELADA') {
    list = list.filter(b => b.status === 'Cancelada');
  } else {
    list = list.filter(b => b.status !== 'Cancelada');
    if (statusFilter === 'PENDIENTE') list = list.filter(b => b.status === 'Pendiente grupo');
    else if (statusFilter === 'ANTI_NO_SHOW') list = list.filter(b => b.waConfirmed);
  }

  if (currentZoneFilter !== 'TODAS') list = list.filter(b => b.zone === currentZoneFilter);
  if (query) {
    list = list.filter(b =>
      b.name.toLowerCase().includes(query) ||
      b.phone.includes(query) ||
      (b.notes && b.notes.toLowerCase().includes(query))
    );
  }

  list.sort((a, b) => a.time.localeCompare(b.time));

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-stone-400 text-sm">No hay reservas registradas con este filtro.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(b => {
    const isPending = b.status === 'Pendiente grupo';
    const isCancelled = b.status === 'Cancelada';
    const statusBadgeClass = isCancelled
      ? 'bg-rose-100 text-rose-800'
      : isPending ? 'bg-amber-200 text-amber-900' : 'bg-emerald-100 text-emerald-800';

    return `
      <tr class="${isCancelled ? 'bg-rose-50/40 opacity-75' : isPending ? 'bg-amber-50/70' : 'hover:bg-stone-50'}">
        <td class="py-2.5 px-3 font-mono font-bold text-stone-800">${escapeHTML(b.time)}</td>
        <td class="py-2.5 px-3">
          <div class="font-bold text-stone-900 text-sm ${isCancelled ? 'line-through' : ''}">${escapeHTML(b.name)}</div>
          <div class="text-xs text-stone-500 font-mono">${escapeHTML(b.phone)} ${b.notes ? `· <span class="text-stone-700 font-sans">${escapeHTML(b.notes)}</span>` : ''}</div>
        </td>
        <td class="py-2.5 px-3 text-center">
          <span class="inline-block font-bold px-2 py-0.5 rounded bg-stone-100 text-stone-800">${b.pax}</span>
        </td>
        <td class="py-2.5 px-3">
          <select ${isCancelled ? 'disabled' : ''} onchange="moveBookingZone(${b.id}, this.value)" class="border border-stone-300 rounded-md px-2 py-1 text-xs font-medium bg-white">
            ${zoneStore.state.zones.map(z => `<option value="${escapeHTML(z.name)}" ${b.zone === z.name ? 'selected' : ''}>${escapeHTML(z.name)}</option>`).join('')}
          </select>
        </td>
        <td class="py-2.5 px-3">
          <div class="flex flex-wrap items-center gap-1">
            <span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${statusBadgeClass}">${escapeHTML(b.status)}</span>
            ${!isCancelled ? (b.waConfirmed
              ? '<span class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">✓ Asiste</span>'
              : `<button type="button" onclick="sendAntiNoShowWa(${b.id})" class="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-stone-300 hover:border-sky-500 hover:text-sky-700 bg-white">Pedir Conf. WA</button>`) : ''}
          </div>
          <span class="block text-[10px] text-stone-400 mt-0.5">Vía ${escapeHTML(b.origin)}</span>
        </td>
        <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
          ${isCancelled
            ? `<button type="button" onclick="restoreBooking(${b.id})" class="bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold px-2 py-1 rounded">Reactivar</button>`
            : `${isPending ? `<button type="button" onclick="confirmGroup(${b.id})" class="bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold px-2 py-1 rounded">Aprobar</button>` : ''}
               <button type="button" onclick="openEditModal(${b.id})" class="text-stone-600 hover:text-stone-900 bg-stone-100 hover:bg-stone-200 text-xs font-semibold px-2 py-1 rounded">Editar</button>
               <button type="button" onclick="deleteBooking(${b.id})" title="Cancelar reserva" class="text-stone-400 hover:text-rose-600 text-xs font-bold px-1.5 py-1">✕</button>`}
        </td>
      </tr>
    `;
  }).join('');
}

function renderAll() {
  renderShiftSummary();
  renderZones();
  renderTimeline();
  renderBookings();
}

// Expose globally for inline handlers
window.setTurno = setTurno;
window.setZoneFilter = setZoneFilter;
window.moveBookingZone = moveBookingZone;
window.confirmGroup = confirmGroup;
window.deleteBooking = deleteBooking;
window.restoreBooking = restoreBooking;
window.openEditModal = openEditModal;
window.sendAntiNoShowWa = sendAntiNoShowWa;

async function sendAntiNoShowWa(id) {
  const db = getDB();
  const booking = bookingStore.getById(id);
  if (!booking) return;
  const oldWaConfirmed = booking.waConfirmed;
  bookingStore.updateBooking(id, { waConfirmed: true });

  const { error } = await db.from('reservas').update({ confirmada_wa: true }).eq('id', id);
  if (error) {
    bookingStore.updateBooking(id, { waConfirmed: oldWaConfirmed });
    showToast('Error al reconfirmar: ' + error.message, true);
    return;
  }
  showToast('Reserva marcada como reconfirmada');
}

async function moveBookingZone(id, newZone) {
  const booking = bookingStore.getById(id);
  if (!booking) return;
  const oldZone = booking.zone;
  bookingStore.updateBooking(id, { zone: newZone });

  const db = getDB();
  const { error } = await db.from('reservas').update({ zona: newZone }).eq('id', id);
  if (error) {
    bookingStore.updateBooking(id, { zone: oldZone });
    showToast('Error moviendo reserva: ' + error.message, true);
    return;
  }
  showToast(`Reserva movida a ${newZone}`);
}

async function confirmGroup(id) {
  const booking = bookingStore.getById(id);
  if (!booking) return;
  const oldStatus = booking.status;
  bookingStore.updateBooking(id, { status: 'Confirmada' });

  const db = getDB();
  const { error } = await db.from('reservas').update({ estado: 'Confirmada' }).eq('id', id);
  if (error) {
    bookingStore.updateBooking(id, { status: oldStatus });
    showToast('Error confirmando grupo: ' + error.message, true);
    return;
  }
  showToast('Grupo confirmado');
}

async function deleteBooking(id) {
  const booking = bookingStore.getById(id);
  if (!booking) return;
  const oldStatus = booking.status;
  bookingStore.updateBooking(id, { status: 'Cancelada' });

  const db = getDB();
  const { error } = await db.from('reservas').update({ estado: 'Cancelada' }).eq('id', id);
  if (error) {
    bookingStore.updateBooking(id, { status: oldStatus });
    showToast('Error al cancelar reserva: ' + error.message, true);
    return;
  }

  const waiting = waitlistStore.getByTurno(currentTurno).find(w => w.zone === booking.zone);
  if (waiting) {
    showToast(`Hueco libre en ${booking.zone}: ${waiting.name} (${waiting.pax} pax) espera mesa`);
    return;
  }
  showToast('Reserva marcada como cancelada');
}

async function restoreBooking(id) {
  const booking = bookingStore.getById(id);
  if (!booking) return;
  const oldStatus = booking.status;
  bookingStore.updateBooking(id, { status: 'Confirmada' });

  const db = getDB();
  const { error } = await db.from('reservas').update({ estado: 'Confirmada' }).eq('id', id);
  if (error) {
    bookingStore.updateBooking(id, { status: oldStatus });
    showToast('Error al reactivar reserva: ' + error.message, true);
    return;
  }
  showToast('Reserva reactivada');
}

function openEditModal(id) {
  const b = bookingStore.getById(id);
  if (!b) return;
  document.getElementById('edit-id').value = b.id;
  document.getElementById('edit-name').value = b.name;
  document.getElementById('edit-time').value = b.time;
  document.getElementById('edit-pax').value = b.pax;
  document.getElementById('edit-zone').value = b.zone;
  document.getElementById('edit-notes').value = b.notes || '';
  document.getElementById('edit-modal').classList.remove('hidden');
}

window.saveEditedBooking = saveEditedBooking;
window.closeEditModal = closeEditModal;

async function saveEditedBooking(e) {
  e.preventDefault();
  const id = parseInt(document.getElementById('edit-id').value, 10);
  const booking = bookingStore.getById(id);
  if (!booking) return;

  const newData = {
    nombre: document.getElementById('edit-name').value.trim(),
    hora: document.getElementById('edit-time').value,
    personas: parseInt(document.getElementById('edit-pax').value, 10),
    zona: document.getElementById('edit-zone').value,
    notas: document.getElementById('edit-notes').value.trim()
  };

  const oldData = { ...booking };
  bookingStore.updateBooking(id, {
    name: newData.nombre,
    time: normalizeTime(newData.hora),
    pax: newData.personas,
    zone: newData.zona,
    notes: newData.notas
  });

  const db = getDB();
  const { error } = await db.from('reservas').update(newData).eq('id', id);
  if (error) {
    bookingStore.updateBooking(id, {
      name: oldData.name, time: oldData.time, pax: oldData.pax,
      zone: oldData.zone, notes: oldData.notes
    });
    showToast('Error actualizando reserva: ' + error.message, true);
    return;
  }

  closeEditModal();
  showToast('Reserva actualizada');
}

function closeEditModal() {
  document.getElementById('edit-modal').classList.add('hidden');
}