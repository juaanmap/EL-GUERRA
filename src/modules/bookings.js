// src/modules/bookings.js
import { getBookingPrintState } from './print.js';
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { getDB, reloadBookingsAndCustomers } from './auth.js';
import { closeEditModal } from './ui.js';
import { showToast, showError, escapeHTML, syncZoneSelects } from '../utils/dom.js';
import { getLocalDateString, normalizeTime } from '../utils/date.js';
import { isValidPhone, cleanPhone, validateBookingForm } from '../utils/validation.js';
import { fillTimeSelect, getScheduleError, getSlots, isOpen, openingLabel, TURNOS } from '../utils/schedule.js';
import { getPreparation, preparationTagsHTML, prepToRow, rowToPrep } from '../utils/preparation.js';
import { clearPrepFields, initPrepFields, openPrepField, preparationReady, readPrepFields, writePrepFields } from './preparar.js';
import { matchesSearch, debounce } from '../utils/text.js';
import { emptyStateHTML, focusBookingForm, toggleBookingForm } from '../utils/emptyState.js';
import { icon } from '../utils/icons.js';
import { TENANT_ID } from '../config.js';
import { askWhatsApp } from './wa.js';
import { setOutdoor } from './exterior.js';

const lookupCustomerDebounced = debounce((phone) => lookupCustomer(phone), 250);
let lookupSeq = 0;

const getServiceDate = () => document.getElementById('service-date')?.value || getLocalDateString();

export function initBookings() {
  zoneStore.subscribe(() => {
    syncTurnoUI();
    syncZoneFilterUI();
    renderAll();
  });

  bookingStore.subscribe(() => {
    syncTurnoUI();
    renderAll();
  });

  document.addEventListener('print:updated', () => renderBookings());
  document.addEventListener('schedule:changed', () => {
    leaveClosedTurno(isTurnoAvailable);
    const select = document.getElementById('f-time');
    fillTimeSelect(select, getServiceDate(), zoneStore.currentTurno, select?.value);
    syncTurnoUI();
    renderAll();
  });

  initPrepFields();
  setupTurnoButtons();
  setupZoneFilters();
  setupBookingForm();
  setupSearchAndStatus();
  setupDelegatedActions();
  setupEditModalForm();

  syncTurnoUI();
  syncZoneFilterUI();
  renderAll();
}

function setupTurnoButtons() {
  document.getElementById('btn-mediodia')?.addEventListener('click', () => setTurno('Mediodía'));
  document.getElementById('btn-noche')?.addEventListener('click', () => setTurno('Noche'));
  fillTimeSelect(document.getElementById('f-time'), getServiceDate(), zoneStore.currentTurno);
  document.getElementById('service-date')?.addEventListener('change', () => {
    leaveClosedTurno(t => isOpen(getServiceDate(), t)); // las reservas cargadas son aún las del día anterior
    const select = document.getElementById('f-time');
    fillTimeSelect(select, getServiceDate(), zoneStore.currentTurno, select?.value); // cada día tiene sus horas
    syncTurnoUI();
  });
}

/** Un turno cerrado se puede abrir si le quedan reservas: hay que poder verlas. */
function isTurnoAvailable(turno) {
  return isOpen(getServiceDate(), turno) || bookingStore.getActiveByTurno(turno).length > 0;
}

function leaveClosedTurno(isAvailable) {
  const current = zoneStore.currentTurno;
  const other = TURNOS.find(t => t !== current);
  if (isAvailable(current)) return;
  if (isAvailable(other)) setTurno(other);
  else if (current !== 'Mediodía') setTurno('Mediodía');
}

export function setTurno(turno) {
  zoneStore.setTurno(turno);
  fillTimeSelect(document.getElementById('f-time'), getServiceDate(), turno);
}

function syncTurnoUI() {
  const turno = zoneStore.currentTurno;
  const label = document.getElementById('list-turno-label');
  if (label) label.textContent = turno;

  const activeCls = 'px-3.5 py-1 rounded-md text-xs font-bold bg-[var(--eg-surface)] text-[var(--eg-accent)] shadow-xs border border-[var(--eg-border)] transition';
  const idleCls = 'px-3.5 py-1 rounded-md text-xs font-semibold text-[var(--eg-ink-soft)] hover:text-[var(--eg-ink)] border border-transparent transition';

  const btnMed = document.getElementById('btn-mediodia');
  const btnNoc = document.getElementById('btn-noche');
  for (const [btn, name, closed] of [[btnMed, 'Mediodía', 'Sin comidas'], [btnNoc, 'Noche', 'Sin cenas']]) {
    if (!btn) continue;
    const open = isTurnoAvailable(name);
    btn.className = turno === name ? activeCls : `${idleCls} disabled:opacity-60 disabled:cursor-not-allowed`;
    btn.disabled = !open && turno !== name;
    btn.textContent = open ? name : closed;
  }
}

function setupZoneFilters() {
  document.getElementById('zone-filter-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-btn[data-zone]');
    if (!btn) return;
    zoneStore.setZoneFilter(btn.dataset.zone);
  });
}

function syncZoneFilterUI() {
  const activeZone = zoneStore.currentZoneFilter;
  document.querySelectorAll('#zone-filter-bar .filter-btn').forEach(btn => {
    btn.className = btn.dataset.zone === activeZone
      ? 'filter-btn px-2.5 py-1 rounded-lg text-xs font-bold bg-[var(--eg-accent-fill)] text-white shadow-xs transition'
      : 'filter-btn px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)] hover:bg-[var(--eg-surface-hover)] border border-[var(--eg-border)] transition';
  });
}

function setupBookingForm() {
  document.getElementById('booking-form')?.addEventListener('submit', addManualBooking);
  document.getElementById('btn-clear-form')?.addEventListener('click', clearBookingForm);

  document.getElementById('f-phone')?.addEventListener('input', (e) => {
    lookupCustomerDebounced(e.target.value);
  });

  document.getElementById('quick-tags')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.tag-btn[data-tag]');
    if (!btn) return;
    appendTag(btn.dataset.tag);
  });
}

function setupSearchAndStatus() {
  document.getElementById('booking-search')?.addEventListener('input', debounce(renderBookings));
  document.getElementById('status-filter')?.addEventListener('change', renderBookings);
}

function setupDelegatedActions() {
  document.getElementById('zone-cards')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-toggle-zone]');
    if (!btn) return;
    toggleZoneActive(btn.dataset.toggleZone);
  });

  const handleListClick = (e) => {
    const emptyBtn = e.target.closest('[data-empty-action]');
    if (emptyBtn) {
      if (emptyBtn.dataset.emptyAction === 'clear-booking-filters') clearBookingFilters();
      else focusBookingForm();
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const action = btn.dataset.action;

    if (action === 'reconfirm') markReconfirmed(id);
    else if (action === 'approve') confirmGroup(id);
    else if (action === 'edit') openEditModal(id);
    else if (action === 'cancel') deleteBooking(id);
    else if (action === 'restore') restoreBooking(id);
  };

  const handleListChange = (e) => {
    const select = e.target.closest('select[data-action="move-zone"]');
    if (!select) return;
    moveBookingZone(Number(select.dataset.id), select.value);
  };

  ['bookings-tbody', 'bookings-mobile-list'].forEach(elId => {
    const el = document.getElementById(elId);
    el?.addEventListener('click', handleListClick);
    el?.addEventListener('change', handleListChange);
  });
}

function clearBookingFilters() {
  const search = document.getElementById('booking-search');
  const status = document.getElementById('status-filter');
  if (search) search.value = '';
  if (status) status.value = 'TODOS';
  zoneStore.setZoneFilter('TODAS'); // repinta la lista
}

function setupEditModalForm() {
  document.getElementById('edit-booking-form')?.addEventListener('submit', saveEditedBooking);
  ['edit-date', 'edit-turno'].forEach(id => document.getElementById(id)?.addEventListener('change', syncEditTimes));
}

export function clearBookingForm() {
  lookupCustomerDebounced.cancel();
  lookupSeq++; // descarta búsquedas de cliente en curso
  const form = document.getElementById('booking-form');
  if (form) form.reset();

  const currentTurno = zoneStore.currentTurno;
  const firstZone = zoneStore.zones[0]?.name || 'La Casona';

  document.getElementById('f-phone').value = '';
  document.getElementById('f-name').value = '';
  fillTimeSelect(document.getElementById('f-time'), getServiceDate(), currentTurno);
  clearPrepFields('f');
  document.getElementById('f-pax').value = '4';
  document.getElementById('f-zone').value = firstZone;
  document.getElementById('f-notes').value = '';
  document.getElementById('f-crm-notes').value = '';

  const alertBox = document.getElementById('crm-alert');
  if (alertBox) {
    alertBox.innerHTML = '';
    alertBox.classList.add('hidden');
  }

  document.getElementById('f-phone')?.focus();
}

function appendTag(tag) {
  if (openPrepField(tag)) return;
  const input = document.getElementById('f-notes');
  if (!input) return;
  const current = input.value.trim();
  if (current.includes(tag)) return;
  input.value = current ? `${current} · ${tag}` : tag;
}

async function addManualBooking(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-booking');
  if (submitBtn?.disabled) return;

  const phone = cleanPhone(document.getElementById('f-phone').value);
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();
  const permanentNotes = document.getElementById('f-crm-notes').value.trim();
  const fecha = document.getElementById('service-date').value;
  const currentTurno = zoneStore.currentTurno;

  const prep = readPrepFields('f');

  const { isValid, errors } = validateBookingForm({ phone, name, time, pax, zone, fecha, turno: currentTurno });
  if (!isValid || prep.error) {
    showToast(Object.values(errors)[0] || prep.error, true);
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Guardando...';
  }

  try {
    const db = getDB();
    const { data: newId, error } = await db.rpc('crear_reserva_con_cliente', {
      p_fecha: fecha,
      p_turno: currentTurno,
      p_hora: time,
      p_nombre: name,
      p_telefono: phone,
      p_personas: pax,
      p_zona: zone,
      p_notas_reserva: notes,
      p_notas_crm: permanentNotes
    });

    if (error) {
      showError('Error al guardar reserva', error, 'bookings');
      return;
    }

    const { error: prepError } = getPreparation(prep).length > 0
      ? await db.from('reservas').update(prepToRow(prep)).eq('id', newId)
      : {};

    await reloadBookingsAndCustomers();
    clearBookingForm();
    toggleBookingForm(false); // guardada: a la vista queda la lista
    if (prepError) showError(`Reserva de ${name} añadida, pero sin el menú ni las alergias: ponlos en Editar`, prepError, 'bookings');
    else showToast(`Reserva de ${name} añadida`);
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = '+ Añadir Reserva';
    }
  }
}

export async function lookupCustomer(rawPhone) {
  const seq = ++lookupSeq;
  const clean = cleanPhone(rawPhone);
  const alertBox = document.getElementById('crm-alert');
  if (!alertBox) return;
  if (clean.length < 9) {
    alertBox.classList.add('hidden');
    return;
  }

  let found = customerStore.findByPhone(clean);

  if (!found && isValidPhone(clean)) {
    const db = getDB();
    const { data } = await db
      .from('clientes')
      .select('id, telefono, nombre, visitas, zona_favorita, notas')
      .eq('tenant_id', TENANT_ID)
      .eq('telefono', clean)
      .maybeSingle();

    if (seq !== lookupSeq) return; // ya se ha escrito otro teléfono

    if (data) {
      found = {
        id: data.id,
        phone: data.telefono || '',
        name: data.nombre || 'Sin nombre',
        visits: data.visitas || 1,
        favZone: data.zona_favorita || 'La Casona',
        notes: data.notas || ''
      };
    }
  }

  if (found) {
    document.getElementById('f-name').value = found.name;
    const zoneSelect = document.getElementById('f-zone');
    if (zoneSelect && zoneStore.zones.some(z => z.name === found.favZone)) {
      zoneSelect.value = found.favZone;
    }
    const crmNotesInput = document.getElementById('f-crm-notes');
    if (crmNotesInput && !crmNotesInput.value) crmNotesInput.value = found.notes || '';
    alertBox.classList.remove('hidden');
    alertBox.innerHTML = `<strong>Cliente habitual (${Number(found.visits)} visitas)</strong> · Suele reservar en <strong>${escapeHTML(found.favZone)}</strong>.${found.notes ? `<br><span class="text-[11px]">"${escapeHTML(found.notes)}"</span>` : ''}`;
  } else {
    alertBox.classList.add('hidden');
  }
}

async function toggleZoneActive(zoneName) {
  const zone = zoneStore.getZoneByName(zoneName);
  if (!zone) return;

  const newActive = !zone.active;
  if (zone.env === 'Exterior') { await setOutdoor([zoneName], newActive); return; } // manda la lluvia
  const selectedDate = document.getElementById('service-date').value;

  zoneStore.setZoneActive(zoneName, newActive);
  syncZoneSelects(zoneStore.zones);

  const db = getDB();
  const { error } = await db.from('cierres_zona').upsert(
    { tenant_id: TENANT_ID, fecha: selectedDate, zona_nombre: zoneName, cerrada: !newActive },
    { onConflict: 'tenant_id,fecha,zona_nombre' }
  );

  if (error) {
    zoneStore.setZoneActive(zoneName, !newActive);
    syncZoneSelects(zoneStore.zones);
    showError('Error actualizando estado del salón', error, 'bookings');
    return;
  }

  showToast(`${zoneName} ${newActive ? 'activada' : 'cerrada'} para el ${selectedDate}`);
}

function renderShiftSummary() {
  const container = document.getElementById('shift-summary-bar');
  if (!container) return;

  const currentTurno = zoneStore.currentTurno;
  const allTurno = bookingStore.getByTurno(currentTurno);
  const turnoList = allTurno.filter(b => b.status !== 'Cancelada');
  const cancelledTurno = allTurno.filter(b => b.status === 'Cancelada').length;

  const totalPax = turnoList.reduce((sum, b) => sum + b.pax, 0);
  const waCount = turnoList.filter(b => b.origin === 'WhatsApp').length;
  const vozCount = turnoList.filter(b => b.origin === 'Voz IA').length;
  const telCount = turnoList.filter(b => b.origin === 'Teléfono').length;
  const confirmedAntiNoShow = turnoList.filter(b => b.waConfirmed).length;

  container.innerHTML = `
    <p class="w-full text-[var(--eg-ink-soft)] tabular-nums">${escapeHTML(openingLabel(getServiceDate()))}</p>
    <div class="bg-[var(--eg-surface-muted)] border border-[var(--eg-border)] px-3 py-1.5 rounded-lg tabular-nums">
      <span class="text-[var(--eg-ink-muted)]">Turno:</span>
      <strong class="text-[var(--eg-ink)] ml-1">${totalPax} pax</strong>
      <span class="text-[var(--eg-ink-muted)]">(${turnoList.length} res.)</span>
    </div>
    <div class="bg-[var(--eg-olive-soft)] border border-[var(--eg-olive)]/25 px-3 py-1.5 rounded-lg text-[var(--eg-olive)] tabular-nums">
      WA <strong>${waCount}</strong> · Voz <strong>${vozCount}</strong> · Tel <strong>${telCount}</strong>
    </div>
    <div class="bg-[var(--eg-surface-muted)] border border-[var(--eg-border)] px-3 py-1.5 rounded-lg text-[var(--eg-ink-soft)] tabular-nums">
      Reconf. <strong class="text-[var(--eg-ink)]">${confirmedAntiNoShow}/${turnoList.length}</strong>
    </div>
    ${cancelledTurno > 0 ? `<div class="bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-lg text-rose-800 tabular-nums">Canceladas <strong>${cancelledTurno}</strong></div>` : ''}
  `;
}

function renderZones() {
  const container = document.getElementById('zone-cards');
  if (!container) return;

  const currentTurno = zoneStore.currentTurno;

  container.innerHTML = zoneStore.zones.map(z => {
    const pax = bookingStore.getByTurnoAndZone(currentTurno, z.name)
      .filter(b => b.status !== 'Cancelada')
      .reduce((sum, b) => sum + b.pax, 0);

    const over = pax > z.capacity;
    const pct = Math.min(100, Math.round((pax / Math.max(1, z.capacity)) * 100));

    return `
      <div class="eg-card p-3 sm:p-4 transition ${!z.active ? 'border-dashed !bg-[var(--eg-surface-muted)]' : over ? 'border-[var(--eg-ochre)]' : ''}">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="eg-label inline-block px-1.5 py-0.5 rounded bg-[var(--eg-surface-muted)]">${escapeHTML(z.env)}</span>
            <h3 class="font-display font-semibold text-[var(--eg-ink)] text-base mt-1">${escapeHTML(z.name)}</h3>
          </div>
          <button type="button" data-toggle-zone="${escapeHTML(z.name)}"
            class="text-[11px] font-bold px-2.5 py-0.5 rounded-full border transition ${
              z.active
                ? 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)] border-[var(--eg-olive)]/25'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }">
            ${z.active ? 'Activa' : 'Cerrada'}
          </button>
        </div>
        <div class="mt-3 flex items-baseline justify-between tabular-nums">
          <span class="font-display text-2xl font-semibold ${over ? 'text-[var(--eg-ochre)]' : 'text-[var(--eg-ink)]'}">
            ${pax} <span class="font-sans text-xs font-medium text-[var(--eg-ink-muted)]">/ ${Number(z.capacity)} orient.</span>
          </span>
          ${over ? '<span class="text-[10px] font-bold bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)] px-1.5 py-0.5 rounded">Aforo flexible</span>' : ''}
        </div>
        <div class="w-full bg-[var(--eg-surface-muted)] h-1.5 rounded-full mt-2.5 overflow-hidden">
          <div class="h-full rounded-full transition-all duration-300 ${over ? 'bg-[var(--eg-ochre-fill)]' : 'bg-[var(--eg-olive)]'}" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }).join('');
}

function toMinutes(hhmm) {
  const parts = normalizeTime(hhmm).split(':');
  if (parts.length !== 2) return -1;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
}

function renderTimeline() {
  const badge = document.getElementById('peak-badge');
  const container = document.getElementById('arrival-timeline');
  if (!badge || !container) return;

  const currentTurno = zoneStore.currentTurno;
  // Cada tramo es de media hora: "14:00" son las entradas de 14:00 a 14:29
  const slots = getSlots(getServiceDate(), currentTurno, 30).map(label => ({ label, from: toMinutes(label) }));

  const counts = slots.map(() => 0);
  const turnoBookings = bookingStore.getActiveByTurno(currentTurno);

  turnoBookings.forEach(b => {
    const mins = toMinutes(b.time);
    if (mins < 0) return;
    const idx = slots.findLastIndex(s => mins >= s.from);
    counts[Math.max(0, idx)] += b.pax;
  });

  let maxPax = 0;
  let peakSlot = '—';

  const slotData = slots.map((s, i) => {
    const pax = counts[i];
    if (pax > maxPax) {
      maxPax = pax;
      peakSlot = s.label;
    }
    return { time: s.label, pax };
  });

  badge.textContent = maxPax > 0 ? `Hora punta: ${peakSlot}, ${maxPax} ${maxPax === 1 ? 'persona' : 'personas'}` : 'Sin reservas en este turno';

  container.innerHTML = slotData.map(item => {
    const isPeak = item.pax === maxPax && maxPax > 0;
    return `
      <div class="rounded-lg border p-2.5 text-center tabular-nums transition ${
        isPeak
          ? 'border-[var(--eg-accent)] bg-[var(--eg-accent-soft)]'
          : 'border-[var(--eg-border)] bg-[var(--eg-surface-muted)]'
      }">
        <p class="text-[11px] font-mono font-semibold text-[var(--eg-ink-soft)]">${escapeHTML(item.time)}</p>
        <p class="text-base font-bold mt-0.5 ${isPeak ? 'text-[var(--eg-accent)]' : 'text-[var(--eg-ink)]'}">
          ${Number(item.pax)} <span class="text-[10px] font-normal text-[var(--eg-ink-muted)]">pax</span>
        </p>
      </div>
    `;
  }).join('');
}

const customerNotes = (b) => customerStore.findByPhone(b.phone)?.notes || '';

function renderBookings() {
  const tbody = document.getElementById('bookings-tbody');
  const mobileList = document.getElementById('bookings-mobile-list');
  if (!tbody && !mobileList) return;

  const currentTurno = zoneStore.currentTurno;
  const currentZoneFilter = zoneStore.currentZoneFilter;
  const query = (document.getElementById('booking-search')?.value || '').trim();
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
    list = list.filter(b => matchesSearch(query, [b.name, b.notes], b.phone));
  }

  list.sort((a, b) => a.time.localeCompare(b.time));

  if (list.length === 0) {
    const isFiltered = Boolean(query) || statusFilter !== 'TODOS' || currentZoneFilter !== 'TODAS';
    const empty = isFiltered
      ? emptyStateHTML({ text: 'Ninguna reserva coincide con los filtros.', action: 'clear-booking-filters', label: 'Quitar filtros' })
      : emptyStateHTML({ text: `Todavía no hay reservas para ${currentTurno}.`, action: 'new-booking', label: 'Nueva reserva', iconName: 'calendar' });
    if (tbody) tbody.innerHTML = `<tr><td colspan="6">${empty}</td></tr>`;
    if (mobileList) mobileList.innerHTML = empty;
    return;
  }

  const zoneOptions = (selectedZone) =>
    zoneStore.zones.map(z => `<option value="${escapeHTML(z.name)}" ${selectedZone === z.name ? 'selected' : ''}>${escapeHTML(z.name)}</option>`).join('');

  if (tbody) {
    tbody.innerHTML = list.map(b => {
      const isPending = b.status === 'Pendiente grupo';
      const isCancelled = b.status === 'Cancelada';
      const printState = getBookingPrintState(b);
      const printTag = printState === 'new'
        ? '<span class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-300 text-stone-950 ml-1.5">NUEVA TRAS IMPRIMIR</span>'
        : printState === 'modified'
          ? '<span class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-200 text-sky-950 ml-1.5">EDITADA</span>'
          : '';
      const statusBadgeClass = isCancelled
        ? 'bg-rose-100 text-rose-800'
        : isPending
          ? 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]'
          : 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]';

      const tags = preparationTagsHTML(b, customerNotes(b));
      const rowClass = `transition ${isCancelled ? 'bg-rose-50/40' : isPending ? 'bg-amber-50/60' : 'hover:bg-[var(--eg-surface-muted)]/70'}`;

      return `
        <tr class="${rowClass} ${tags ? 'border-b-0!' : ''}">
          <td class="py-2.5 px-3 font-mono font-semibold text-xs text-[var(--eg-ink)] tabular-nums">${escapeHTML(b.time)}</td>
          <td class="py-2.5 px-3">
            <div class="font-semibold text-[var(--eg-ink)] text-sm ${isCancelled ? 'line-through' : ''}">${escapeHTML(b.name)}${printTag}</div>
            <div class="text-xs text-[var(--eg-ink-muted)] font-mono">${escapeHTML(b.phone)}${b.notes ? ` · <span class="text-[var(--eg-ink-soft)] font-sans">${escapeHTML(b.notes)}</span>` : ''}</div>
          </td>
          <td class="py-2.5 px-3 text-center tabular-nums">
            <span class="inline-block font-bold text-xs px-2 py-0.5 rounded-md bg-[var(--eg-surface-muted)] border border-[var(--eg-border)] text-[var(--eg-ink)]">${Number(b.pax)}</span>
          </td>
          <td class="py-2.5 px-3">
            <select ${isCancelled ? 'disabled' : ''} data-action="move-zone" aria-label="Cambiar de salón a ${escapeHTML(b.nombre)}" data-id="${Number(b.id)}" class="eg-input px-2 py-1 text-xs font-medium">
              ${zoneOptions(b.zone)}
            </select>
          </td>
          <td class="py-2.5 px-3">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${statusBadgeClass}">${escapeHTML(b.status)}</span>
              ${!isCancelled ? (b.waConfirmed
                ? `<span class="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]">${icon('check', 'w-3 h-3')} Asiste</span>`
                : `<button type="button" data-action="reconfirm" data-id="${Number(b.id)}" class="text-[10px] font-semibold px-2 py-0.5 rounded border border-[var(--eg-border-strong)] hover:border-[var(--eg-accent)] hover:text-[var(--eg-accent)] bg-[var(--eg-surface)] transition">Reconfirmar</button>`) : ''}
            </div>
            <span class="block text-[10px] text-[var(--eg-ink-muted)] mt-0.5">Vía ${escapeHTML(b.origin)}</span>
          </td>
          <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
            ${isCancelled
              ? `<button type="button" data-action="restore" data-id="${Number(b.id)}" class="eg-btn-primary text-[11px] px-2.5 py-1">Reactivar</button>`
              : `${isPending ? `<button type="button" data-action="approve" data-id="${Number(b.id)}" class="bg-[var(--eg-ochre-fill)] hover:opacity-90 text-white text-[11px] font-semibold px-2.5 py-1 rounded-md">Aprobar</button>` : ''}
                 <button type="button" data-action="edit" data-id="${Number(b.id)}" class="eg-btn-secondary text-xs px-2.5 py-1">Editar</button>
                 <button type="button" data-action="cancel" data-id="${Number(b.id)}" title="Cancelar reserva" class="text-[var(--eg-ink-muted)] hover:text-rose-700 text-xs font-bold px-1.5 py-1">&times;</button>`}
          </td>
        </tr>
        ${tags ? `<tr class="${rowClass}"><td></td><td colspan="5" class="pb-2.5 px-3">${tags}</td></tr>` : ''}
      `;
    }).join('');
  }

  if (mobileList) {
    mobileList.innerHTML = list.map(b => {
      const isPending = b.status === 'Pendiente grupo';
      const isCancelled = b.status === 'Cancelada';
      const printState = getBookingPrintState(b);
      const printTag = printState === 'new'
        ? '<span class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-300 text-stone-950">NUEVA</span>'
        : printState === 'modified'
          ? '<span class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-200 text-sky-950">EDITADA</span>'
          : '';
      const statusBadgeClass = isCancelled
        ? 'bg-rose-100 text-rose-800'
        : isPending
          ? 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]'
          : 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]';

      return `
        <div class="p-3.5 space-y-2.5 ${isCancelled ? 'bg-rose-50/40' : isPending ? 'bg-amber-50/60' : ''}">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[var(--eg-surface-muted)] border border-[var(--eg-border)] text-[var(--eg-ink)] tabular-nums">${escapeHTML(b.time)}</span>
                <span class="font-semibold text-sm text-[var(--eg-ink)] truncate ${isCancelled ? 'line-through' : ''}">${escapeHTML(b.name)}</span>
                ${printTag}
              </div>
              <p class="text-xs text-[var(--eg-ink-muted)] font-mono mt-1 tabular-nums">
                ${escapeHTML(b.phone)} · <span class="font-sans">Vía ${escapeHTML(b.origin)}</span>
              </p>
            </div>
            <span class="shrink-0 font-bold text-xs px-2.5 py-1 rounded-lg bg-[var(--eg-accent-soft)] text-[var(--eg-accent)] tabular-nums">${Number(b.pax)} pax</span>
          </div>

          ${b.notes ? `<p class="text-xs text-[var(--eg-ink-soft)] bg-[var(--eg-surface-muted)] px-2.5 py-1.5 rounded-lg border border-[var(--eg-border)]">${escapeHTML(b.notes)}</p>` : ''}
          ${preparationTagsHTML(b, customerNotes(b))}

          <div class="flex items-center justify-between gap-2">
            <select ${isCancelled ? 'disabled' : ''} data-action="move-zone" aria-label="Cambiar de salón a ${escapeHTML(b.nombre)}" data-id="${Number(b.id)}" class="eg-input flex-1 px-2.5 py-1.5 text-xs font-medium">
              ${zoneOptions(b.zone)}
            </select>
            <span class="shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-full ${statusBadgeClass}">${escapeHTML(b.status)}</span>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
            ${isCancelled
              ? `<button type="button" data-action="restore" data-id="${Number(b.id)}" class="eg-btn-primary min-h-[38px] flex-1 text-xs px-3 py-1.5">Reactivar reserva</button>`
              : `${!b.waConfirmed
                  ? `<button type="button" data-action="reconfirm" data-id="${Number(b.id)}" class="eg-btn-secondary min-h-[38px] flex-1 text-xs px-2.5 py-1.5">Reconfirmar</button>`
                  : `<span class="inline-flex items-center justify-center gap-1 min-h-[38px] px-2.5 rounded-lg text-xs font-bold bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]">${icon('check', 'w-3.5 h-3.5')} Asiste</span>`}
                 ${isPending ? `<button type="button" data-action="approve" data-id="${Number(b.id)}" class="bg-[#a35c17] text-white min-h-[38px] text-xs font-semibold px-3 py-1.5 rounded-lg">Aprobar</button>` : ''}
                 <button type="button" data-action="edit" data-id="${Number(b.id)}" class="eg-btn-secondary min-h-[38px] text-xs px-3 py-1.5">Editar</button>
                 <button type="button" data-action="cancel" data-id="${Number(b.id)}" title="Cancelar reserva" class="min-h-[38px] px-3 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">&times;</button>`}
          </div>
        </div>
      `;
    }).join('');
  }
}

function renderAll() {
  renderShiftSummary();
  renderZones();
  renderTimeline();
  renderBookings();
}

async function markReconfirmed(id) {
  const booking = bookingStore.getById(id);
  if (!booking) return;
  const oldWaConfirmed = booking.waConfirmed;
  bookingStore.updateBooking(id, { waConfirmed: true });

  const db = getDB();
  const { error } = await db.from('reservas').update({ confirmada_wa: true }).eq('id', id);
  if (error) {
    bookingStore.updateBooking(id, { waConfirmed: oldWaConfirmed });
    showError('Error al reconfirmar', error, 'bookings');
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
    showError('Error moviendo reserva', error, 'bookings');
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
    showError('Error confirmando grupo', error, 'bookings');
    return;
  }
  if (booking.origin !== 'WhatsApp') {
    showToast('Grupo confirmado');
    return;
  }
  showToast('Grupo confirmado. Avisando al cliente...');
  try {
    await askWhatsApp({ accion: 'grupo', id });
    showToast('Avisado por WhatsApp', 'success');
  } catch (err) {
    showToast(`Grupo confirmado, pero sin avisar. Llama al ${booking.phone}. ${err.message}`, 'error');
  }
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
    showError('Error al cancelar reserva', error, 'bookings');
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
    showError('Error al reactivar reserva', error, 'bookings');
    return;
  }
  showToast('Reserva reactivada');
}

function openEditModal(id) {
  const b = bookingStore.getById(id);
  if (!b) return;
  document.getElementById('edit-id').value = b.id;
  document.getElementById('edit-name').value = b.name;
  document.getElementById('edit-date').value = getServiceDate();
  document.getElementById('edit-turno').value = TURNOS.includes(b.turno) ? b.turno : 'Mediodía';
  fillTimeSelect(document.getElementById('edit-time'), getServiceDate(), document.getElementById('edit-turno').value, b.time, { keep: true });
  document.getElementById('edit-day-info').textContent = openingLabel(getServiceDate());
  writePrepFields('edit', b);
  document.getElementById('edit-pax').value = b.pax;
  document.getElementById('edit-zone').value = b.zone;
  document.getElementById('edit-notes').value = b.notes || '';
  document.getElementById('edit-modal')?.classList.remove('hidden');
}

/** Al mover una reserva de día o de turno cambian las horas que se pueden elegir. */
function syncEditTimes() {
  const date = document.getElementById('edit-date').value;
  if (!date) return;
  const select = document.getElementById('edit-time');
  fillTimeSelect(select, date, document.getElementById('edit-turno').value, select.value);
  document.getElementById('edit-day-info').textContent = openingLabel(date);
}

async function isZoneClosed(fecha, zona) {
  const { data, error } = await getDB().from('cierres_zona').select('cerrada')
    .eq('tenant_id', TENANT_ID).eq('fecha', fecha).eq('zona_nombre', zona).maybeSingle();
  return !error && Boolean(data?.cerrada);
}

async function saveEditedBooking(e) {
  e.preventDefault();
  const saveBtn = document.getElementById('btn-save-edit');
  if (saveBtn?.disabled) return;

  const id = Number(document.getElementById('edit-id').value);
  const booking = bookingStore.getById(id);
  if (!booking) return;

  const nombre = document.getElementById('edit-name').value.trim();
  const hora = document.getElementById('edit-time').value;
  const personas = parseInt(document.getElementById('edit-pax').value, 10);
  const zona = document.getElementById('edit-zone').value;
  const notas = document.getElementById('edit-notes').value.trim();

  if (!nombre) { showToast('El nombre es obligatorio', true); return; }
  if (!hora) { showToast('La hora es obligatoria', true); return; }
  const fecha = document.getElementById('edit-date').value;
  const turno = document.getElementById('edit-turno').value;
  if (!fecha) { showToast('Elige el día', true); return; }
  const viewedDate = getServiceDate();
  const newDay = fecha !== viewedDate;
  const moved = newDay || turno !== booking.turno;
  if (newDay && fecha < getLocalDateString()) { showToast('Ese día ya ha pasado', true); return; }
  const timeError = (moved || hora !== normalizeTime(booking.time)) && getScheduleError(fecha, turno, hora);
  if (timeError) { showToast(timeError, true); return; }
  if (!Number.isFinite(personas) || personas < 1 || personas > 200) {
    showToast('Comensales entre 1 y 200', true);
    return;
  }

  const prep = readPrepFields('edit');
  if (prep.error) { showToast(prep.error, true); return; }

  const newData = { nombre, hora, personas, zona, notas, ...(preparationReady() ? prepToRow(prep) : {}) };
  if (moved) Object.assign(newData, { fecha, turno });
  if (newDay) newData.confirmada_wa = false; // confirmó para el otro día
  const oldData = { ...booking };

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';
  }

  if (newDay && await isZoneClosed(fecha, zona)) {
    showToast(`${zona} está cerrada ese día: elige otro salón`, true);
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Guardar cambios';
    }
    return;
  }

  bookingStore.updateBooking(id, {
    turno,
    name: nombre,
    time: normalizeTime(hora),
    pax: personas,
    zone: zona,
    notes: notas,
    ...(preparationReady() ? rowToPrep(newData) : {})
  });

  try {
    const db = getDB();
    const { error } = await db.from('reservas').update(newData).eq('id', id);
    if (error) {
      bookingStore.updateBooking(id, oldData);
      showError('Error actualizando reserva', error, 'bookings');
      return;
    }

    closeEditModal();
    if (newDay && getServiceDate() === viewedDate) bookingStore.setBookings(bookingStore.bookings.filter(b => b.id !== id));
    const day = new Date(`${fecha}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    showToast(moved ? `${nombre}: movida al ${day}, ${turno}, ${hora}` : 'Reserva actualizada');
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Guardar cambios';
    }
  }
}