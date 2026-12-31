// src/modules/servicio/bookings.js
import { areBookingsLoading } from '../app/connection.js';
import { meterHTML } from '../../utils/meter.js';
import { skeletonHTML } from '../../utils/skeleton.js';
import { getBookingPrintState } from './print.js';
import { zoneStore } from '../../stores/ZoneStore.js';
import { bookingStore } from '../../stores/BookingStore.js';
import { customerStore } from '../../stores/CustomerStore.js';
import { getDB, reloadBookingsAndCustomers } from '../app/auth.js';
import { closeEditModal } from '../app/ui.js';
import { showToast, showError, escapeHTML, syncZoneSelects } from '../../utils/dom.js';
import { getLocalDateString, normalizeTime } from '../../utils/date.js';
import { isValidPhone, cleanPhone, validateBookingForm } from '../../utils/validation.js';
import { fillTimeSelect, getScheduleError, getSlots, isOpen, openingLabel, TURNOS } from '../../utils/schedule.js';
import { getPreparation, preparationTagsHTML, prepToRow, rowToPrep } from '../../utils/preparation.js';
import { clearPrepFields, initPrepFields, openPrepField, preparationReady, readPrepFields, writePrepFields } from './preparar.js';
import { matchesSearch, debounce, plural } from '../../utils/text.js';
import { emptyStateHTML, focusBookingForm, toggleBookingForm } from '../../utils/emptyState.js';
import { icon } from '../../utils/icons.js';
import { TENANT_ID } from '../../config.js';
import { askWhatsApp } from '../direccion/wa.js';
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
  document.addEventListener('bookings:loading-changed', () => renderBookings());
  // En PC hay sitio: los salones salen desplegados
  if (window.matchMedia('(min-width: 768px)').matches) document.getElementById('zones-card').open = true;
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

  const btnMed = document.getElementById('btn-mediodia');
  const btnNoc = document.getElementById('btn-noche');
  for (const [btn, name, closed] of [[btnMed, 'Mediodía', 'Sin comidas'], [btnNoc, 'Noche', 'Sin cenas']]) {
    if (!btn) continue;
    const open = isTurnoAvailable(name);
    btn.setAttribute('aria-pressed', String(turno === name));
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
    btn.setAttribute('aria-pressed', String(btn.dataset.zone === activeZone));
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
      submitBtn.textContent = 'Añadir reserva';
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
    alertBox.innerHTML = `<strong>Cliente habitual (${Number(found.visits)} visitas)</strong> · Suele reservar en <strong>${escapeHTML(found.favZone)}</strong>.${found.notes ? `<br><span class="text-xs">"${escapeHTML(found.notes)}"</span>` : ''}`;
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
  const confirmedAntiNoShow = turnoList.filter(b => b.waConfirmed).length;

  const origins = [['WhatsApp', 'WhatsApp'], ['Voz IA', 'voz'], ['Teléfono', 'teléfono']]
    .map(([origin, name]) => [name, turnoList.filter(b => b.origin === origin).length])
    .filter(([, n]) => n > 0).map(([name, n]) => `${name} ${n}`);
  const own = [
    turnoList.length > 0 && `${confirmedAntiNoShow} de ${plural(turnoList.length, 'reconfirmada', 'reconfirmadas')}`,
    cancelledTurno > 0 && plural(cancelledTurno, 'cancelada', 'canceladas'),
  ].filter(Boolean).join(' · ');

  container.innerHTML = `
    <p class="flex items-baseline gap-2 tabular-nums text-[var(--eg-ink)]">
      <strong class="font-display text-3xl font-semibold leading-none">${totalPax}</strong>
      <span class="text-sm font-semibold">${totalPax === 1 ? 'comensal' : 'comensales'} en ${plural(turnoList.length, 'reserva', 'reservas')}</span>
    </p>
    <p class="mt-1 text-sm text-[var(--eg-ink-soft)] tabular-nums">${escapeHTML(openingLabel(getServiceDate()))}</p>
    ${own ? `<p class="text-xs text-[var(--eg-ink-muted)] tabular-nums">${own}${origins.length > 0 ? `<span class="max-md:hidden"> · ${origins.join(' · ')}</span>` : ''}</p>` : ''}
  `;
}

const shortZone = (name) => name.replace(/^(La|Las|El|Los|Salón)\s+/, '');

function renderZones() {
  const container = document.getElementById('zone-cards');
  if (!container) return;

  const currentTurno = zoneStore.currentTurno;
  const active = bookingStore.getActiveByTurno(currentTurno);
  const rows = zoneStore.zones.map(z => ({
    ...z,
    pax: active.filter(b => b.zone === z.name).reduce((sum, b) => sum + b.pax, 0),
    limit: Math.max(1, Number(z.capacity)),
  }));
  // Todas las barras con la misma escala: el aforo de cada salón es el 100 %, y si alguno se pasa, se ve cuánto
  const top = Math.min(2.5, Math.max(1, ...rows.map(r => r.pax / r.limit)));
  const bar = (r) => meterHTML({
    value: r.pax, limit: r.limit, scale: r.limit * top, tone: r.active ? 'ok' : 'off', overTone: 'warn',
    label: `${r.name}: ${r.pax} de ${r.limit}`,
  });
  const ink = (r) => (r.pax > r.limit ? 'text-[var(--eg-ochre)]' : r.active ? 'text-[var(--eg-ink)]' : 'text-[var(--eg-ink-muted)]');

  document.getElementById('zone-mini').innerHTML = rows.map(r => `
    <div class="min-w-0">
      <span class="block text-xs text-[var(--eg-ink-soft)] truncate">${escapeHTML(shortZone(r.name))}</span>
      <strong class="block text-base leading-tight tabular-nums ${ink(r)}">${r.active || r.pax > 0 ? r.pax : 'Cerrado'}</strong>
      <span class="block mt-1">${bar(r)}</span>
    </div>`).join('');

  const open = rows.filter(r => r.active);
  document.getElementById('zone-total').textContent = `${rows.reduce((sum, r) => sum + r.pax, 0)} comensales de ${open.reduce((sum, r) => sum + Number(r.capacity), 0)} orientativos`;

  container.innerHTML = rows.map(r => `
    <li class="px-4 py-2 grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[12rem_minmax(0,1fr)_11rem_auto] items-center gap-x-4 gap-y-1">
      <h3 class="min-w-0 text-sm font-semibold text-[var(--eg-ink)]">${escapeHTML(r.name)} <span class="block font-normal text-xs text-[var(--eg-ink-muted)]">${escapeHTML(r.env)}</span></h3>
      <div class="max-md:order-3">${bar(r)}</div>
      <p class="max-md:order-4 text-sm tabular-nums text-right md:text-left text-[var(--eg-ink-soft)]"><strong class="text-base ${ink(r)}">${r.pax}</strong> de ${Number(r.capacity)}${r.pax > r.limit ? `<span class="font-semibold text-[var(--eg-ochre)]"> · ${r.pax - r.limit} de más</span>` : ''}</p>
      <button type="button" data-toggle-zone="${escapeHTML(r.name)}" title="${r.active ? 'Cerrar' : 'Abrir'} ${escapeHTML(r.name)}"
        class="eg-btn-secondary min-w-[5.5rem] min-h-[44px] px-3 text-sm ${r.active ? 'is-ok' : 'is-danger'}">${r.active ? 'Activa' : 'Cerrada'}</button>
    </li>`).join('');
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
        <p class="text-xs font-mono font-semibold text-[var(--eg-ink-soft)]">${escapeHTML(item.time)}</p>
        <p class="text-base font-bold mt-0.5 ${isPeak ? 'text-[var(--eg-accent)]' : 'text-[var(--eg-ink)]'}">
          ${Number(item.pax)} <span class="text-xs font-normal text-[var(--eg-ink-muted)]">pax</span>
        </p>
      </div>
    `;
  }).join('');
}

const customerNotes = (b) => customerStore.findByPhone(b.phone)?.notes || '';

const STATUS_LOOK = {
  Cancelada: { chip: 'is-danger', row: 'eg-toned bg-[var(--eg-danger-soft)]' },
  'Pendiente grupo': { chip: 'is-warn', row: 'eg-toned bg-[var(--eg-ochre-soft)]' },
};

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
    if (areBookingsLoading()) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="6">${skeletonHTML()}</td></tr>`;
      if (mobileList) mobileList.innerHTML = skeletonHTML();
      return;
    }
    const isFiltered = Boolean(query) || statusFilter !== 'TODOS' || currentZoneFilter !== 'TODAS';
    const empty = isFiltered
      ? emptyStateHTML({ text: 'Ninguna reserva coincide con los filtros.', action: 'clear-booking-filters', label: 'Quitar filtros' })
      : emptyStateHTML({ text: `Todavía no hay reservas para ${currentTurno}.`, action: 'new-booking', label: 'Nueva reserva', iconName: 'calendar' });
    if (tbody) tbody.innerHTML = `<tr><td colspan="6">${empty}</td></tr>`;
    if (mobileList) mobileList.innerHTML = empty;
    return;
  }

  const zoneSelect = (b, cls, name) => `
    <select ${b.status === 'Cancelada' ? 'disabled' : ''} data-action="move-zone" aria-label="Cambiar de salón a ${escapeHTML(b.name)}" data-id="${Number(b.id)}" class="eg-input ${cls}">
      ${zoneStore.zones.map(z => `<option value="${escapeHTML(z.name)}" ${b.zone === z.name ? 'selected' : ''}>${escapeHTML(name(z.name))}</option>`).join('')}
    </select>`;
  const printChip = (b) => ({
    new: '<span class="eg-chip is-warn shrink-0">Nueva</span>',
    modified: '<span class="eg-chip is-info shrink-0">Editada</span>',
  }[getBookingPrintState(b)] || '');
  const statusChip = (b) => `<span class="eg-chip ${STATUS_LOOK[b.status]?.chip || 'is-ok'}">${escapeHTML(b.status)}</span>`;
  const rowTone = (b) => STATUS_LOOK[b.status]?.row || '';
  const button = (b, action, content, cls, title = '') =>
    `<button type="button" data-action="${action}" data-id="${Number(b.id)}" ${title ? `title="${title}" aria-label="${title} de ${escapeHTML(b.name)}"` : ''} class="inline-flex items-center justify-center gap-1 text-sm ${cls}">${content}</button>`;
  const attends = (cls = '') => `<span class="inline-flex items-center gap-1 text-sm font-semibold text-[var(--eg-olive)] ${cls}">${icon('check', 'w-4 h-4 shrink-0')}Asiste</span>`;

  if (tbody) {
    tbody.innerHTML = list.map(b => {
      const isCancelled = b.status === 'Cancelada';
      const tags = preparationTagsHTML(b, customerNotes(b));
      const small = 'min-h-[36px] px-2.5';
      return `
        <tr class="transition ${rowTone(b) || 'hover:bg-[var(--eg-surface-muted)]/70'}">
          <td class="py-2.5 pl-4 pr-3 align-top font-mono font-semibold text-sm leading-6 text-[var(--eg-ink)] tabular-nums">${escapeHTML(b.time)}</td>
          <td class="py-2.5 px-3 text-right align-top font-bold text-base leading-6 tabular-nums text-[var(--eg-ink)]">${Number(b.pax)}</td>
          <td class="py-2.5 px-3 align-top">
            <div class="flex items-center gap-2 text-base leading-6 font-semibold text-[var(--eg-ink)] ${isCancelled ? 'line-through' : ''}">${escapeHTML(b.name)}${printChip(b)}</div>
            <p class="text-sm text-[var(--eg-ink-soft)]"><span class="tabular-nums">${escapeHTML(b.phone)}</span> · ${escapeHTML(b.origin)}${b.notes ? ` · ${escapeHTML(b.notes)}` : ''}</p>
            ${tags ? `<div class="mt-1">${tags}</div>` : ''}
          </td>
          <td class="py-2.5 px-3">${zoneSelect(b, 'min-h-[36px] px-2 text-sm', n => n)}</td>
          <td class="py-2.5 px-3">
            <div class="flex items-center gap-2 whitespace-nowrap">${statusChip(b)}${isCancelled ? '' : b.waConfirmed ? attends() : button(b, 'reconfirm', 'Reconfirmar', `eg-btn-secondary ${small}`)}</div>
          </td>
          <td class="py-2.5 pl-3 pr-4">
            <div class="flex items-center justify-end gap-1.5">
              ${isCancelled ? button(b, 'restore', 'Reactivar', `eg-btn-primary ${small}`) : `
              ${b.status === 'Pendiente grupo' ? button(b, 'approve', 'Aprobar', `eg-btn-primary ${small}`) : ''}
              ${button(b, 'edit', 'Editar', `eg-btn-secondary ${small}`)}
              ${button(b, 'cancel', icon('x'), 'eg-icon-btn w-9 h-9 hover:text-[var(--eg-danger)]', 'Cancelar reserva')}`}
            </div>
          </td>
        </tr>`;
    }).join('');
  }

  if (mobileList) {
    mobileList.innerHTML = list.map(b => {
      const isCancelled = b.status === 'Cancelada';
      const isPending = b.status === 'Pendiente grupo';
      return `
        <article class="px-3 py-2.5 space-y-1.5 ${rowTone(b)}">
          <div class="flex items-baseline gap-2 text-[var(--eg-ink)]">
            <span class="shrink-0 font-mono font-semibold text-base tabular-nums">${escapeHTML(b.time)}</span>
            <h3 class="flex-1 min-w-0 font-semibold text-base leading-snug break-words ${isCancelled ? 'line-through' : ''}">${escapeHTML(b.name)}</h3>
            <span class="shrink-0 text-xs text-[var(--eg-ink-soft)] tabular-nums"><strong class="text-xl leading-none text-[var(--eg-ink)]">${Number(b.pax)}</strong> pax</span>
          </div>
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--eg-ink-soft)]">
            <span class="tabular-nums">${escapeHTML(b.phone)} · ${escapeHTML(b.origin)}</span>
            ${printChip(b)}${isPending || isCancelled ? statusChip(b) : ''}
          </div>
          ${b.notes ? `<p class="text-sm text-[var(--eg-ink)] break-words">${escapeHTML(b.notes)}</p>` : ''}
          ${preparationTagsHTML(b, customerNotes(b))}
          <div class="flex items-center gap-1.5">
            ${zoneSelect(b, 'flex-1 min-w-0 min-h-[44px] pl-2 pr-1', shortZone)}
            ${isCancelled ? button(b, 'restore', 'Reactivar', 'eg-btn-primary min-h-[44px] px-4') : `
            ${b.waConfirmed ? attends('justify-center min-w-[6.75rem]') : button(b, 'reconfirm', 'Reconfirmar', 'eg-btn-secondary min-h-[44px] min-w-[6.75rem] px-2')}
            ${button(b, 'edit', icon('pencil'), 'eg-icon-btn w-11 h-11 shrink-0', 'Editar reserva')}
            ${button(b, 'cancel', icon('x'), 'eg-icon-btn w-11 h-11 shrink-0 is-danger', 'Cancelar reserva')}`}
          </div>
          ${isPending ? button(b, 'approve', 'Aprobar grupo', 'eg-btn-primary w-full min-h-[44px]') : ''}
        </article>`;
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