// El Guerra · Gestión Integral & CRM — lógica de interfaz.
// Los datos pasan siempre por Store (js/store.js); app.js nunca toca localStorage.
const ZONES_CONFIG = APP_CONFIG.zones;

let customers = [];
let bookings = [];
let stockItems = [];
let waitlist = [];
let cancelledCount = 0;

let currentTurno = 'Mediodía';
let currentZoneFilter = 'TODAS';
let stockFilterMode = 'TODOS';

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('service-date').value = new Date().toISOString().split('T')[0];
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + 30);
  document.getElementById('st-expiry').value = futureDate.toISOString().split('T')[0];
  await loadInitialData();
  renderAll();
});

async function loadInitialData() {
  try {
    [customers, bookings, waitlist, stockItems] = await Promise.all([
      Store.list('customers'), Store.list('bookings'), Store.list('waitlist'), Store.list('stock')
    ]);
    cancelledCount = (await Store.getMeta()).cancelledCount || 0;
    stockItems = stockItems.map(i => ({ ...i, daysLeft: calculateDaysLeft(i.expiry) }));
  } catch (error) {
    console.error('Error cargando datos:', error);
    showToast('Aviso: ejecuta la web con Live Server o GitHub Pages para cargar los JSON.');
  }
}

async function persist(...cols) {
  const map = { customers, bookings, waitlist, stock: stockItems };
  await Promise.all(cols.map(c => (c === 'meta' ? Store.setMeta({ cancelledCount }) : Store.replaceAll(c, map[c]))));
}

async function resetDemoData() {
  if (!confirm('¿Restaurar los datos demo? Se perderán los cambios guardados en este navegador.')) return;
  await Store.resetDemo();
  await loadInitialData();
  renderAll();
  showToast('Datos demo restaurados');
}

function calculateDaysLeft(expiryStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(expiryStr + 'T00:00:00');
  return Math.max(0, Math.ceil((exp - today) / (1000 * 60 * 60 * 24)));
}

function renderAll() {
  renderShiftSummary();
  renderZones();
  renderTimeline();
  renderBookings();
  renderWaitlist();
  renderCrmTable();
  renderStockTable();
}

// ==================== NAVEGACIÓN ENTRE PESTAÑAS ====================
function switchTab(tab) {
  ['servicio', 'crm', 'stock'].forEach(t => {
    document.getElementById('view-' + t).classList.toggle('hidden', t !== tab);
    const btn = document.getElementById('tab-' + t);
    if (t === tab) {
      btn.className = 'px-3.5 py-1.5 rounded-lg bg-brand-600 text-white shadow transition flex items-center gap-1.5';
    } else {
      btn.className = 'px-3.5 py-1.5 rounded-lg text-stone-300 hover:text-white transition flex items-center gap-1.5';
    }
  });
}

// ==================== RESUMEN DE CIERRE DE TURNO ====================
function renderShiftSummary() {
  const turnoList = bookings.filter(b => b.turno === currentTurno);
  const totalPax = turnoList.reduce((sum, b) => sum + b.pax, 0);
  const waCount = turnoList.filter(b => b.origin === 'WhatsApp').length;
  const telCount = turnoList.filter(b => b.origin === 'Teléfono').length;
  const confirmedAntiNoShow = turnoList.filter(b => b.waConfirmed).length;

  document.getElementById('shift-summary-bar').innerHTML = `
    <div class="bg-stone-100 border border-stone-200 px-3 py-1.5 rounded-lg">
      <span class="text-stone-500">Total turno:</span>
      <strong class="text-stone-900 ml-1">${totalPax} pax</strong> <span class="text-stone-500">(${turnoList.length} res.)</span>
    </div>
    <div class="bg-brand-50 border border-brand-200 px-3 py-1.5 rounded-lg text-brand-900">
      <span>WA: <strong>${waCount}</strong> · Tel: <strong>${telCount}</strong></span>
    </div>
    <div class="bg-sky-50 border border-sky-200 px-3 py-1.5 rounded-lg text-sky-900">
      <span>Reconfirmadas: <strong>${confirmedAntiNoShow}/${turnoList.length}</strong></span>
    </div>
    ${
      cancelledCount > 0
        ? `<div class="bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-lg text-rose-800">Canceladas: <strong>${cancelledCount}</strong></div>`
        : ''
    }
  `;
}

// ==================== SERVICIO: SALONES, TIMELINE Y RESERVAS ====================
function setTurno(turno) {
  currentTurno = turno;
  document.getElementById('list-turno-label').textContent = turno;
  document.getElementById('btn-mediodia').className =
    turno === 'Mediodía'
      ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
      : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  document.getElementById('btn-noche').className =
    turno === 'Noche'
      ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
      : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  renderAll();
}

function setZoneFilter(zone) {
  currentZoneFilter = zone;
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.className =
      btn.id === 'filter-' + zone
        ? 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-brand-700 text-white'
        : 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-stone-100 text-stone-700 hover:bg-stone-200';
  });
  renderBookings();
}

function toggleZoneActive(zoneName) {
  const z = ZONES_CONFIG.find(item => item.name === zoneName);
  z.active = !z.active;
  renderZones();
  showToast(`${zoneName}: ${z.active ? 'Abierta en WhatsApp' : 'Cerrada en WhatsApp'}`);
}

function renderZones() {
  const container = document.getElementById('zone-cards');
  container.innerHTML = '';

  ZONES_CONFIG.forEach(z => {
    const pax = bookings
      .filter(b => b.turno === currentTurno && b.zone === z.name)
      .reduce((sum, b) => sum + b.pax, 0);

    const over = pax > z.capacity;
    const pct = Math.min(100, Math.round((pax / z.capacity) * 100));

    container.innerHTML += `
      <div class="bg-white rounded-xl border ${!z.active ? 'border-stone-300 opacity-65' : over ? 'border-amber-400' : 'border-stone-200'} p-3.5 shadow-sm">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${z.env === 'Exterior' ? 'bg-sky-100 text-sky-800' : 'bg-stone-100 text-stone-600'}">${z.env}</span>
            <h3 class="font-bold text-stone-900 text-sm mt-1">${z.name}</h3>
          </div>
          <button onclick="toggleZoneActive('${z.name}')" class="text-[11px] font-semibold px-2 py-0.5 rounded border ${z.active ? 'bg-green-50 text-green-800 border-green-300' : 'bg-rose-50 text-rose-700 border-rose-200'}">
            ${z.active ? 'Activa' : 'Cerrada'}
          </button>
        </div>
        <div class="mt-3 flex items-baseline justify-between">
          <span class="text-xl font-black ${over ? 'text-amber-600' : 'text-stone-900'}">${pax} <span class="text-xs font-normal text-stone-400">/ ${z.capacity} orient.</span></span>
          ${over ? '<span class="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">+Aforo flexible</span>' : ''}
        </div>
        <div class="w-full bg-stone-100 h-1.5 rounded-full mt-2 overflow-hidden">
          <div class="h-full ${over ? 'bg-amber-500' : 'bg-brand-500'}" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  });
}

function renderTimeline() {
  const slots =
    currentTurno === 'Mediodía'
      ? ['13:30', '13:45', '14:00', '14:15', '14:30', '15:00', '15:30']
      : ['20:30', '21:00', '21:15', '21:30', '21:45', '22:00', '22:30'];

  const turnoBookings = bookings.filter(b => b.turno === currentTurno);
  let maxPax = 0;
  let peakSlot = '—';

  const slotData = slots.map(s => {
    const pax = turnoBookings.filter(b => b.time === s).reduce((acc, b) => acc + b.pax, 0);
    if (pax > maxPax) {
      maxPax = pax;
      peakSlot = s;
    }
    return { time: s, pax };
  });

  document.getElementById('peak-badge').textContent =
    maxPax > 0 ? `Hora punta: ${peakSlot} (${maxPax} pax)` : 'Sin picos registrados';

  const container = document.getElementById('arrival-timeline');
  container.innerHTML = slotData
    .map(item => {
      const isPeak = item.pax === maxPax && maxPax > 0;
      return `
        <div class="rounded-lg border ${isPeak ? 'border-amber-400 bg-amber-50' : 'border-stone-200 bg-stone-50'} p-2 text-center">
          <p class="text-xs font-mono font-bold text-stone-700">${esc(item.time)}</p>
          <p class="text-sm font-black ${isPeak ? 'text-amber-700' : 'text-stone-900'} mt-0.5">${item.pax} <span class="text-[10px] font-normal">pax</span></p>
        </div>
      `;
    })
    .join('');
}

function renderBookings() {
  const tbody = document.getElementById('bookings-tbody');
  const query = (document.getElementById('booking-search')?.value || '').toLowerCase();
  const statusFilter = document.getElementById('status-filter')?.value || 'TODOS';

  let list = bookings.filter(b => b.turno === currentTurno);

  if (currentZoneFilter !== 'TODAS') {
    list = list.filter(b => b.zone === currentZoneFilter);
  }
  if (query) {
    list = list.filter(
      b => b.name.toLowerCase().includes(query) || b.phone.includes(query) || (b.notes && b.notes.toLowerCase().includes(query))
    );
  }
  if (statusFilter === 'PENDIENTE') {
    list = list.filter(b => b.status === 'Pendiente grupo');
  } else if (statusFilter === 'ANTI_NO_SHOW') {
    list = list.filter(b => b.waConfirmed);
  }

  list.sort((a, b) => a.time.localeCompare(b.time));

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-stone-400 text-sm">No hay reservas que coincidan con este filtro.</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map(b => {
      const isPending = b.status === 'Pendiente grupo';
      return `
        <tr class="${isPending ? 'bg-amber-50/70' : 'hover:bg-stone-50'}">
          <td class="py-2.5 px-3 font-mono font-bold text-stone-800">${esc(b.time)}</td>
          <td class="py-2.5 px-3">
            <div class="font-semibold text-stone-900">${esc(b.name)}</div>
            <div class="text-xs text-stone-500 font-mono">${esc(b.phone)} ${b.notes ? `· <span class="text-stone-700 font-sans">${esc(b.notes)}</span>` : ''}</div>
          </td>
          <td class="py-2.5 px-3 text-center">
            <span class="inline-block font-bold px-2 py-0.5 rounded bg-stone-100 text-stone-800">${b.pax}</span>
          </td>
          <td class="py-2.5 px-3">
            <select onchange="moveBookingZone(${b.id}, this.value)" class="border border-stone-300 rounded-md px-2 py-1 text-xs font-medium bg-white">
              ${ZONES_CONFIG.map(z => `<option value="${z.name}" ${b.zone === z.name ? 'selected' : ''}>${z.name}</option>`).join('')}
            </select>
          </td>
          <td class="py-2.5 px-3">
            <div class="flex flex-wrap items-center gap-1">
              <span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${isPending ? 'bg-amber-200 text-amber-900' : 'bg-brand-100 text-brand-800'}">
                ${esc(b.status)}
              </span>
              ${
                b.waConfirmed
                  ? '<span class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-800" title="Asistencia reconfirmada por WhatsApp">✓ Asiste</span>'
                  : `<button onclick="sendAntiNoShowWa(${b.id})" class="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-stone-300 hover:border-sky-500 hover:text-sky-700 bg-white" title="Lanzar WhatsApp anti-plantón">Pedir Conf. WA</button>`
              }
            </div>
            <span class="block text-[10px] text-stone-400 mt-0.5">Vía ${esc(b.origin)}</span>
          </td>
          <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
            ${isPending ? `<button onclick="confirmGroup(${b.id})" class="bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold px-2 py-1 rounded">Aprobar</button>` : ''}
            <button onclick="openEditModal(${b.id})" title="Editar reserva" class="text-stone-600 hover:text-stone-900 bg-stone-100 hover:bg-stone-200 text-xs font-semibold px-2 py-1 rounded">Editar</button>
            <button onclick="deleteBooking(${b.id})" title="Cancelar reserva" class="text-stone-400 hover:text-rose-600 text-xs font-bold px-1.5 py-1">✕</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function sendAntiNoShowWa(id) {
  const b = bookings.find(item => item.id === id);
  if (b) {
    b.waConfirmed = true;
    await persist('bookings');
    renderShiftSummary();
    renderBookings();
    showToast(`Recordatorio anti-plantón enviado a ${b.name} (${b.phone})`);
  }
}

async function moveBookingZone(id, newZone) {
  const b = bookings.find(item => item.id === id);
  if (b) {
    b.zone = newZone;
    await persist('bookings');
    renderZones();
    showToast(`Reserva de ${b.name} movida a ${newZone}`);
  }
}

async function confirmGroup(id) {
  const b = bookings.find(item => item.id === id);
  if (b) {
    b.status = 'Confirmada';
    await persist('bookings');
    renderBookings();
    showToast(`Grupo de ${b.name} confirmado y notificado por WhatsApp`);
  }
}

async function deleteBooking(id) {
  const removed = bookings.find(item => item.id === id);
  bookings = bookings.filter(item => item.id !== id);
  cancelledCount += 1;
  await persist('bookings', 'meta');
  renderAll();

  if (removed) {
    const waitingForZone = waitlist.find(w => w.turno === currentTurno && w.zone === removed.zone);
    if (waitingForZone) {
      showToast(`Hueco libre en ${removed.zone}: ${waitingForZone.name} (${waitingForZone.pax} pax) está en Lista de Espera`);
      return;
    }
  }
  showToast('Reserva cancelada');
}

// ==================== EDICIÓN RÁPIDA DE RESERVA ====================
function openEditModal(id) {
  const b = bookings.find(item => item.id === id);
  if (!b) return;
  document.getElementById('edit-id').value = b.id;
  document.getElementById('edit-name').value = b.name;
  document.getElementById('edit-time').value = b.time;
  document.getElementById('edit-pax').value = b.pax;
  document.getElementById('edit-zone').value = b.zone;
  document.getElementById('edit-notes').value = b.notes || '';
  document.getElementById('edit-modal').classList.remove('hidden');
}

function closeEditModal() {
  document.getElementById('edit-modal').classList.add('hidden');
}

async function saveEditedBooking(e) {
  e.preventDefault();
  const id = parseInt(document.getElementById('edit-id').value, 10);
  const b = bookings.find(item => item.id === id);
  const vErr = validateBooking({
    phone: b ? b.phone : '',
    name: document.getElementById('edit-name').value.trim(),
    time: document.getElementById('edit-time').value,
    pax: parseInt(document.getElementById('edit-pax').value, 10),
    notes: document.getElementById('edit-notes').value.trim()
  });
  if (vErr) { showToast(vErr); return; }
  if (b) {
    b.name = document.getElementById('edit-name').value.trim();
    b.time = document.getElementById('edit-time').value;
    b.pax = parseInt(document.getElementById('edit-pax').value, 10);
    b.zone = document.getElementById('edit-zone').value;
    b.notes = document.getElementById('edit-notes').value.trim();
  }
  await persist('bookings');
  closeEditModal();
  renderAll();
  showToast('Reserva actualizada correctamente');
}

// ==================== LISTA DE ESPERA INTELIGENTE ====================
async function addFormToWaitlist() {
  const phone = normPhone(document.getElementById('f-phone').value);
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();
  const vErr = validateBooking({ phone, name, time, pax, notes });
  if (vErr) { showToast(vErr); return; }

  if (!phone || !name) {
    showToast('Rellena al menos teléfono y nombre para añadir a lista de espera');
    return;
  }

  waitlist.push({
    id: Date.now(),
    tenant_id: APP_CONFIG.tenantId,
    turno: currentTurno,
    time,
    name,
    phone,
    pax,
    zone,
    notes
  });

  document.getElementById('booking-form').reset();
  document.getElementById('f-time').value = currentTurno === 'Mediodía' ? '14:30' : '21:30';
  document.getElementById('f-pax').value = 4;
  document.getElementById('crm-alert').classList.add('hidden');

  await persist('waitlist');
  renderWaitlist();
  showToast(`${name} añadido a la lista de espera de ${zone}`);
}

function renderWaitlist() {
  const turnoWaitlist = waitlist.filter(w => w.turno === currentTurno);
  document.getElementById('waitlist-count').textContent = turnoWaitlist.length;
  const container = document.getElementById('waitlist-container');

  if (turnoWaitlist.length === 0) {
    container.innerHTML = '<p class="p-4 text-xs text-stone-400 text-center">No hay clientes en lista de espera para este turno.</p>';
    return;
  }

  container.innerHTML = turnoWaitlist
    .map(
      w => `
      <div class="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-amber-50/40">
        <div>
          <span class="font-mono font-bold text-xs text-stone-700">${esc(w.time)}</span> ·
          <strong class="text-stone-900">${esc(w.name)}</strong>
          <span class="text-xs font-bold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded ml-1">${w.pax} pax</span>
          <span class="text-xs text-stone-600 ml-1">(${esc(w.zone)})</span>
          <div class="text-[11px] text-stone-500 font-mono">${esc(w.phone)} ${w.notes ? `· <span class="font-sans text-stone-700">${esc(w.notes)}</span>` : ''}</div>
        </div>
        <div class="flex items-center gap-1.5">
          <button onclick="promoteWaitlist(${w.id})" class="bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-sm">
            Asignar Mesa + Avisar WA
          </button>
          <button onclick="removeWaitlist(${w.id})" class="text-stone-400 hover:text-rose-600 text-xs font-bold px-2 py-1">✕</button>
        </div>
      </div>
    `
    )
    .join('');
}

async function promoteWaitlist(id) {
  const item = waitlist.find(w => w.id === id);
  if (!item) return;

  bookings.push({
    id: Date.now(),
    tenant_id: APP_CONFIG.tenantId,
    turno: item.turno,
    time: item.time,
    name: item.name,
    phone: item.phone,
    pax: item.pax,
    zone: item.zone,
    status: 'Confirmada',
    origin: 'Teléfono',
    waConfirmed: true,
    notes: item.notes ? `${esc(item.notes)} · Desde espera` : 'Desde lista de espera'
  });

  waitlist = waitlist.filter(w => w.id !== id);
  await persist('waitlist', 'bookings');
  renderAll();
  showToast(`Mesa asignada a ${item.name} en ${item.zone} y aviso enviado por WhatsApp`);
}

async function removeWaitlist(id) {
  waitlist = waitlist.filter(w => w.id !== id);
  await persist('waitlist');
  renderWaitlist();
}

// ==================== MEMORIA CRM Y ALTA TELEFÓNICA ====================
function appendTag(tag) {
  const input = document.getElementById('f-notes');
  const current = input.value.trim();
  if (current.includes(tag)) return;
  input.value = current ? `${current} · ${tag}` : tag;
}

function fillTestPhone(phone) {
  const input = document.getElementById('f-phone');
  input.value = phone;
  lookupCustomer(phone);
}

function lookupCustomer(rawPhone) {
  const clean = normPhone(rawPhone);
  const found = customers.find(c => c.phone === clean);
  const alertBox = document.getElementById('crm-alert');

  if (found) {
    document.getElementById('f-name').value = found.name;
    document.getElementById('f-zone').value = found.favZone;
    alertBox.classList.remove('hidden');
    alertBox.innerHTML = `<strong>Cliente habitual (${found.visits} visitas)</strong> · Suele reservar en <strong>${esc(found.favZone)}</strong>.<br><span class="text-[11px]">"${esc(found.notes)}"</span>`;
  } else {
    alertBox.classList.add('hidden');
  }
}

async function addManualBooking(e) {
  e.preventDefault();
  const phone = normPhone(document.getElementById('f-phone').value);
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();
  const vErr = validateBooking({ phone, name, time, pax, notes });
  if (vErr) { showToast(vErr); return; }

  let customer = customers.find(c => c.phone === phone);
  if (customer) {
    customer.visits += 1;
    customer.favZone = zone;
  } else {
    customers.push({ tenant_id: APP_CONFIG.tenantId, phone, name, visits: 1, favZone: zone, notes: notes || 'Sin notas' });
  }

  bookings.push({
    id: Date.now(),
    tenant_id: APP_CONFIG.tenantId,
    turno: currentTurno,
    time,
    name,
    phone,
    pax,
    zone,
    status: 'Confirmada',
    origin: 'Teléfono',
    waConfirmed: false,
    notes: customer && customer.visits > 1 ? `Habitual${notes ? ' · ' + notes : ''}` : notes
  });

  document.getElementById('booking-form').reset();
  document.getElementById('f-time').value = currentTurno === 'Mediodía' ? '14:30' : '21:30';
  document.getElementById('f-pax').value = 4;
  document.getElementById('crm-alert').classList.add('hidden');

  await persist('customers', 'bookings');
  renderAll();
  showToast(`Reserva guardada (${name}) y confirmación enviada por WhatsApp`);
}

// ==================== PROTOCOLO LLUVIA ====================
function handleRainToggle() {
  const exteriorZones = ZONES_CONFIG.filter(z => z.env === 'Exterior');
  const anyActive = exteriorZones.some(z => z.active);

  if (anyActive) {
    exteriorZones.forEach(z => (z.active = false));
    renderZones();

    const affected = bookings.filter(
      b => b.turno === currentTurno && (b.zone === 'Terraza' || b.zone === 'Los Toneles')
    );

    if (affected.length > 0) {
      document.getElementById('rain-count').textContent = `${affected.length} reservas`;
      document.getElementById('rain-affected-list').innerHTML = affected
        .map(
          a => `
          <div class="p-2.5 flex justify-between items-center bg-stone-50">
            <div><strong>${esc(a.time)} · ${esc(a.name)}</strong> (${a.pax} pax)</div>
            <span class="text-sky-700 font-semibold">${esc(a.zone)}</span>
          </div>
        `
        )
        .join('');
      document.getElementById('rain-modal').classList.remove('hidden');
    } else {
      showToast('Exterior cerrado en WhatsApp. Sin reservas afectadas.');
    }
  } else {
    exteriorZones.forEach(z => (z.active = true));
    renderZones();
    showToast('Terraza y Los Toneles reactivados');
  }
}

function closeRainModal() {
  document.getElementById('rain-modal').classList.add('hidden');
}

async function relocateAllTo(targetZone) {
  bookings.forEach(b => {
    if (b.turno === currentTurno && (b.zone === 'Terraza' || b.zone === 'Los Toneles')) {
      b.zone = targetZone;
      b.notes = b.notes ? `${esc(b.notes)} · Reubicado lluvia` : 'Reubicado lluvia';
    }
  });
  await persist('bookings');
  closeRainModal();
  renderZones();
  renderBookings();
  showToast(`Reservas movidas a ${targetZone} y aviso enviado por WhatsApp`);
}

// ==================== VISTA CRM ====================
function renderCrmTable() {
  const q = (document.getElementById('crm-search')?.value || '').toLowerCase();
  const filtered = customers.filter(
    c => c.name.toLowerCase().includes(q) || c.phone.includes(q)
  );

  if (filtered.length === 0) {
    document.getElementById('crm-tbody').innerHTML = '<tr><td colspan="6" class="py-10 text-center text-stone-400 text-sm">Ningún cliente coincide. Los clientes nuevos se guardan solos al crear su primera reserva.</td></tr>';
    return;
  }
  document.getElementById('crm-tbody').innerHTML = filtered
    .map(
      c => `
      <tr class="hover:bg-stone-50">
        <td class="py-3 px-4 font-semibold text-stone-900">${esc(c.name)}</td>
        <td class="py-3 px-4 font-mono text-xs text-stone-600">${esc(c.phone)}</td>
        <td class="py-3 px-4 text-center"><span class="bg-brand-100 text-brand-800 font-bold text-xs px-2 py-0.5 rounded-full">${c.visits}</span></td>
        <td class="py-3 px-4 font-medium text-stone-700">${esc(c.favZone)}</td>
        <td class="py-3 px-4 text-xs text-stone-600">${esc(c.notes)}</td>
        <td class="py-3 px-4 text-right">
          <button data-phone="${esc(c.phone)}" onclick="quickBookFromCrm(this.dataset.phone)" class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            Reservar en ${esc(c.favZone)}
          </button>
        </td>
      </tr>
    `
    )
    .join('');
}

function quickBookFromCrm(phone) {
  switchTab('servicio');
  fillTestPhone(phone);
  showToast('Datos cargados en recepción');
}

// ==================== VISTA STOCK BEBIDAS ====================
async function addStockBatch(e) {
  e.preventDefault();
  const name = document.getElementById('st-name').value.trim();
  const location = document.getElementById('st-location').value.trim();
  const boxesCount = parseInt(document.getElementById('st-boxes').value, 10);
  const expiry = document.getElementById('st-expiry').value;
  const vErr = validateStockBatch({ name, location, boxes: boxesCount, expiry });
  if (vErr) { showToast(vErr); return; }

  stockItems.unshift({
    id: Date.now(),
    tenant_id: APP_CONFIG.tenantId,
    name,
    location,
    boxesCount,
    unitLabel: 'cajas',
    expiry,
    daysLeft: calculateDaysLeft(expiry),
    promoted: false
  });

  document.getElementById('st-name').value = '';
  document.getElementById('st-location').value = '';
  await persist('stock');
  renderStockTable();
  showToast(`Lote añadido: ${name} (${boxesCount} cajas)`);
}

async function consumeStockBox(id) {
  const item = stockItems.find(i => i.id === id);
  if (!item) return;

  if (item.boxesCount > 1) {
    item.boxesCount -= 1;
    await persist('stock');
    renderStockTable();
    showToast(`-1 ${item.unitLabel === 'botellas' ? 'botella' : 'caja'} de ${item.name}`);
  } else {
    stockItems = stockItems.filter(i => i.id !== id);
    await persist('stock');
    renderStockTable();
    showToast(`Lote agotado y retirado: ${item.name}`);
  }
}

function filterStock(mode) {
  stockFilterMode = mode;
  document.getElementById('st-TODOS').className =
    mode === 'TODOS'
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-700 text-white'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-stone-100 text-stone-700';
  document.getElementById('st-ALERTA').className =
    mode === 'ALERTA'
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-100 text-rose-800';
  renderStockTable();
}

function renderStockTable() {
  const alertsCount = stockItems.filter(i => i.daysLeft <= 45).length;
  document.getElementById('badge-caducidad').textContent = alertsCount;

  const list =
    stockFilterMode === 'ALERTA'
      ? stockItems.filter(i => i.daysLeft <= 45)
      : stockItems;

  if (list.length === 0) {
    document.getElementById('stock-tbody').innerHTML = '<tr><td colspan="6" class="py-10 text-center text-stone-400 text-sm">No hay lotes en este filtro. Registra uno nuevo arriba.</td></tr>';
    return;
  }
  document.getElementById('stock-tbody').innerHTML = list
    .map(item => {
      const urgent = item.daysLeft <= 20;
      const warn = item.daysLeft > 20 && item.daysLeft <= 45;
      return `
        <tr class="${urgent ? 'bg-rose-50/70' : warn ? 'bg-amber-50/60' : ''}">
          <td class="py-3 px-4 font-semibold text-stone-900">${esc(item.name)}</td>
          <td class="py-3 px-4 text-xs text-stone-600">${esc(item.location)}</td>
          <td class="py-3 px-4 text-center font-bold text-stone-800">${item.boxesCount} ${item.unitLabel}</td>
          <td class="py-3 px-4 font-mono text-xs">${esc(item.expiry)}</td>
          <td class="py-3 px-4">
            ${
              urgent
                ? `<span class="text-[11px] font-bold bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full">Caduca en ${item.daysLeft} días</span>`
                : warn
                ? `<span class="text-[11px] font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full">Vence en ${item.daysLeft} días</span>`
                : `<span class="text-[11px] font-semibold bg-green-100 text-green-800 px-2 py-0.5 rounded-full">OK (${item.daysLeft} d)</span>`
            }
          </td>
          <td class="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
            <button onclick="consumeStockBox(${item.id})" class="text-xs font-bold px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300" title="Descontar unidad gastada">
              -1 ${item.unitLabel === 'botellas' ? 'bot.' : 'caja'}
            </button>
            <button onclick="promoteBeverage(${item.id})" class="text-xs font-semibold px-2.5 py-1 rounded-lg ${item.promoted ? 'bg-brand-600 text-white' : 'bg-stone-200 hover:bg-stone-300 text-stone-800'}">
              ${item.promoted ? 'Prioridad Barra' : 'Priorizar'}
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function promoteBeverage(id) {
  const item = stockItems.find(i => i.id === id);
  if (item) {
    item.promoted = !item.promoted;
    await persist('stock');
    renderStockTable();
    showToast(item.promoted ? `Marcado para salida prioritaria: ${item.name}` : 'Prioridad retirada');
  }
}

// ==================== SIMULADOR WHATSAPP EN VIVO ====================
function openWaSimulator() {
  document.getElementById('wa-modal').classList.remove('hidden');
  resetWaChat();
}

function closeWaSimulator() {
  document.getElementById('wa-modal').classList.add('hidden');
}

function addWaBubble(sender, text) {
  const body = document.getElementById('wa-chat-body');
  const align = sender === 'user' ? 'justify-end' : 'justify-start';
  const bg = sender === 'user' ? 'bg-[#DCF8C6] text-stone-900' : 'bg-white text-stone-800';
  body.innerHTML += `
    <div class="flex ${align}">
      <div class="${bg} px-3 py-2 rounded-xl shadow-sm max-w-[85%] text-xs leading-relaxed">
        ${text}
      </div>
    </div>
  `;
  body.scrollTop = body.scrollHeight;
}

function setWaButtons(buttons) {
  const area = document.getElementById('wa-buttons-area');
  area.innerHTML = buttons
    .map(
      b => `<button onclick="${b.action}" class="bg-white hover:bg-brand-50 text-brand-800 border border-brand-300 font-semibold text-xs px-3 py-1.5 rounded-full shadow-sm transition">${b.label}</button>`
    )
    .join('');
}

function resetWaChat() {
  const persona = document.getElementById('wa-persona').value;
  document.getElementById('wa-chat-body').innerHTML = '';

  if (persona === 'habitual') {
    addWaBubble('user', 'Hola, buenas! Quería reservar para hoy al mediodía, somos 6.');
    setTimeout(() => {
      addWaBubble(
        'bot',
        '¡Hola de nuevo, <strong>Carlos</strong>! Qué alegría verte por aquí. ¿Miramos mesa de 6 en <strong>La Casona</strong> como siempre, o prefieres cambiar de zona hoy?'
      );
      setWaButtons([
        { label: 'En La Casona (14:30)', action: "waConfirmHabitual('La Casona')" },
        { label: 'Cambiar a Terraza', action: "waConfirmHabitual('Terraza')" }
      ]);
    }, 350);
  } else if (persona === 'nuevo') {
    addWaBubble('user', 'Hola, quiero reservar mesa para 4 personas esta noche.');
    setTimeout(() => {
      addWaBubble('bot', '¡Hola! Encantados de recibirte. ¿Dónde preferís sentaros hoy?');
      setWaButtons([
        { label: 'Interior', action: 'waChooseInterior()' },
        { label: 'Exterior', action: 'waChooseExterior()' }
      ]);
    }, 350);
  } else if (persona === 'grupo') {
    addWaBubble('user', 'Buenas tardes, somos un grupo de 16 personas para comer hoy.');
    setTimeout(() => {
      addWaBubble(
        'bot',
        '¡Hola! Al ser un grupo de <strong>16 personas</strong>, dejo vuestra solicitud en manos del encargado para prepararos el montaje ideal. ¿Qué salón preferís?'
      );
      setWaButtons([
        { label: 'Salón Andalucía (14:30)', action: "waSubmitGroup('Salón Andalucía')" },
        { label: 'La Casona (14:30)', action: "waSubmitGroup('La Casona')" }
      ]);
    }, 350);
  } else {
    addWaBubble(
      'bot',
      '¡Hola, <strong>Elena</strong>! Te recordamos tu reserva de hoy a las <strong>13:45</strong> para <strong>6 personas</strong> en <strong>Los Toneles</strong>. ¿Confirmas asistencia?'
    );
    setTimeout(() => {
      setWaButtons([
        { label: 'Sí, asistimos ✓', action: 'waReplyAntiNoShow(true)' },
        { label: 'Cancelar mesa ✕', action: 'waReplyAntiNoShow(false)' }
      ]);
    }, 350);
  }
}

async function waReplyAntiNoShow(confirmed) {
  const elenaBooking = bookings.find(b => b.phone === '644555666' && b.turno === 'Mediodía');
  if (confirmed) {
    addWaBubble('user', 'Sí, asistimos ✓');
    if (elenaBooking) {
      elenaBooking.waConfirmed = true;
      await persist('bookings');
      renderAll();
    }
    setTimeout(() => {
      addWaBubble('bot', '¡Genial, Elena! Mesa reconfirmada. ¡Nos vemos en un rato!');
      setWaButtons([]);
      showToast('Elena Navarro reconfirmó asistencia por WhatsApp');
    }, 300);
  } else {
    addWaBubble('user', 'Cancelar mesa ✕');
    if (elenaBooking) {
      await deleteBooking(elenaBooking.id);
    }
    setTimeout(() => {
      addWaBubble('bot', 'Mesa liberada correctamente. ¡Gracias por avisar con tiempo!');
      setWaButtons([]);
    }, 300);
  }
}

async function waConfirmHabitual(zone) {
  addWaBubble('user', `En ${zone} a las 14:30 perfecto.`);
  bookings.push({
    id: Date.now(),
    tenant_id: APP_CONFIG.tenantId,
    turno: 'Mediodía',
    time: '14:30',
    name: 'Carlos Ruiz',
    phone: '611222333',
    pax: 6,
    zone,
    status: 'Confirmada',
    origin: 'WhatsApp',
    waConfirmed: true,
    notes: 'Habitual · Atajo WA'
  });
  await persist('bookings');
  setTurno('Mediodía');
  setTimeout(() => {
    addWaBubble('bot', `¡Listo, Carlos! Reserva confirmada para <strong>6 personas</strong> hoy a las <strong>14:30</strong> en <strong>${zone}</strong>.`);
    setWaButtons([]);
    showToast('Nueva reserva recibida desde WhatsApp');
  }, 300);
}

function waChooseInterior() {
  addWaBubble('user', 'Interior');
  setTimeout(() => {
    addWaBubble('bot', 'Genial. En interior tenemos dos ambientes: ¿alguna preferencia?');
    setWaButtons([
      { label: 'La Casona (21:30)', action: "waConfirmNew('La Casona')" },
      { label: 'Salón Andalucía (21:30)', action: "waConfirmNew('Salón Andalucía')" }
    ]);
  }, 300);
}

function waChooseExterior() {
  addWaBubble('user', 'Exterior');
  const extActive = ZONES_CONFIG.find(z => z.name === 'Terraza').active;
  setTimeout(() => {
    if (!extActive) {
      addWaBubble('bot', 'Hoy tenemos el exterior cerrado por previsión de lluvia. ¿Te buscamos sitio en Interior?');
      setWaButtons([{ label: 'Ver Interior', action: 'waChooseInterior()' }]);
    } else {
      addWaBubble('bot', 'En exterior puedes elegir entre mesas bajas en Terraza o mesas altas en Los Toneles:');
      setWaButtons([
        { label: 'Terraza (21:30)', action: "waConfirmNew('Terraza')" },
        { label: 'Los Toneles (21:30)', action: "waConfirmNew('Los Toneles')" }
      ]);
    }
  }, 300);
}

async function waConfirmNew(zone) {
  addWaBubble('user', `${zone} a las 21:30.`);
  bookings.push({
    id: Date.now(),
    tenant_id: APP_CONFIG.tenantId,
    turno: 'Noche',
    time: '21:30',
    name: 'Marta Gómez',
    phone: '600998877',
    pax: 4,
    zone,
    status: 'Confirmada',
    origin: 'WhatsApp',
    waConfirmed: true,
    notes: 'Primera visita'
  });
  await persist('bookings');
  setTurno('Noche');
  setTimeout(() => {
    addWaBubble('bot', `¡Confirmada! Mesa para <strong>4 personas</strong> esta noche a las <strong>21:30</strong> en <strong>${zone}</strong>.`);
    setWaButtons([]);
    showToast('Reserva nocturna añadida desde WhatsApp');
  }, 300);
}

async function waSubmitGroup(zone) {
  addWaBubble('user', `${zone} a las 14:30.`);
  bookings.push({
    id: Date.now(),
    tenant_id: APP_CONFIG.tenantId,
    turno: 'Mediodía',
    time: '14:30',
    name: 'Peña Granada',
    phone: '655443322',
    pax: 16,
    zone,
    status: 'Pendiente grupo',
    origin: 'WhatsApp',
    waConfirmed: false,
    notes: 'Grupo grande desde bot'
  });
  await persist('bookings');
  setTurno('Mediodía');
  setTimeout(() => {
    addWaBubble('bot', `Recibido. He pasado vuestra solicitud de <strong>16 personas</strong> en <strong>${zone}</strong> al encargado. En breve os confirmamos por aquí.`);
    setWaButtons([]);
    showToast('Grupo pendiente recibido desde WhatsApp');
  }, 300);
}

// ==================== IMPRESIÓN A4 ====================
function preparePrint() {
  document.getElementById('print-date').textContent = document.getElementById('service-date').value;
  document.getElementById('print-turno').textContent = currentTurno;

  const turnoList = bookings.filter(b => b.turno === currentTurno);
  const totalPax = turnoList.reduce((acc, b) => acc + b.pax, 0);
  document.getElementById('print-total-pax').textContent = totalPax;

  const container = document.getElementById('print-zones-container');
  container.innerHTML = ZONES_CONFIG.map(z => {
    const zList = turnoList
      .filter(b => b.zone === z.name)
      .sort((a, b) => a.time.localeCompare(b.time));
    const zPax = zList.reduce((acc, b) => acc + b.pax, 0);

    return `
      <div class="zone-print-block border border-black rounded p-3">
        <div class="flex justify-between items-center border-b border-black pb-1.5 mb-2">
          <h2 class="font-black text-base uppercase">${z.name} (${z.env})</h2>
          <span class="font-bold text-sm">${zList.length} reservas · ${zPax} personas</span>
        </div>
        ${
          zList.length === 0
            ? '<p class="text-xs italic py-2">Sin reservas asignadas en este turno.</p>'
            : `<table class="w-full text-xs border-collapse">
                <thead>
                  <tr class="border-b border-black text-left">
                    <th class="py-1 w-16">MESA Nº</th>
                    <th class="py-1 w-16">HORA</th>
                    <th class="py-1">NOMBRE</th>
                    <th class="py-1 w-14 text-center">PAX</th>
                    <th class="py-1 w-28">TELÉFONO</th>
                    <th class="py-1">NOTAS</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-300">
                  ${zList
                    .map(
                      r => `
                    <tr>
                      <td class="py-2 pr-2"><div class="border border-black h-5 w-12"></div></td>
                      <td class="py-2 font-bold">${esc(r.time)}</td>
                      <td class="py-2 font-semibold">${esc(r.name)}</td>
                      <td class="py-2 text-center font-bold">${r.pax}</td>
                      <td class="py-2 font-mono">${esc(r.phone)}</td>
                      <td class="py-2">${esc(r.notes || '')}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>`
        }
      </div>
    `;
  }).join('');

  setTimeout(() => window.print(), 150);
}

// ==================== UTILIDADES ====================
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('opacity-0');
  setTimeout(() => t.classList.add('opacity-0'), 3000);
}