// ==================== CONFIGURACIÓN Y ESTADO ====================
const ZONES_CONFIG = [
  { name: 'La Casona', env: 'Interior', capacity: 130, active: true },
  { name: 'Salón Andalucía', env: 'Interior', capacity: 400, active: true },
  { name: 'Terraza', env: 'Exterior', capacity: 60, active: true },
  { name: 'Los Toneles', env: 'Exterior', capacity: 35, active: true }
];

let customers = [];
let bookings = [];
let stockItems = [];

let currentTurno = 'Mediodía';
let currentZoneFilter = 'TODAS';
let stockFilterMode = 'TODOS';

// ==================== INICIALIZACIÓN Y CARGA DE JSON ====================
document.addEventListener('DOMContentLoaded', async () => {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('service-date').value = today;

  await loadInitialData();
  renderAll();
});

async function loadInitialData() {
  try {
    const [resClientes, resReservas, resBebidas] = await Promise.all([
      fetch('data/clientes.json'),
      fetch('data/reservas.json'),
      fetch('data/bebidas.json')
    ]);

    customers = await resClientes.json();
    bookings = await resReservas.json();
    stockItems = await resBebidas.json();
  } catch (error) {
    console.error('Error cargando archivos JSON:', error);
    showToast('Aviso: ejecuta la web en servidor local o GitHub Pages para cargar los JSON.');
  }
}

function renderAll() {
  renderZones();
  renderTimeline();
  renderBookings();
  renderCrmTable();
  renderStockTable();
}

// ==================== NAVEGACIÓN ENTRE PESTAÑAS ====================
function switchTab(tab) {
  ['servicio', 'crm', 'stock'].forEach(t => {
    document.getElementById('view-' + t).classList.toggle('hidden', t !== tab);
    const btn = document.getElementById('tab-' + t);
    if (t === tab) {
      btn.className = 'px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white shadow transition flex items-center gap-1.5';
    } else {
      btn.className = 'px-3.5 py-1.5 rounded-lg text-slate-300 hover:text-white transition flex items-center gap-1.5';
    }
  });
}

// ==================== SERVICIO: SALONES, TIMELINE Y RESERVAS ====================
function setTurno(turno) {
  currentTurno = turno;
  document.getElementById('list-turno-label').textContent = turno;
  document.getElementById('btn-mediodia').className =
    turno === 'Mediodía'
      ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-slate-900 transition'
      : 'px-3 py-1 rounded-md text-xs font-semibold text-slate-600 hover:text-slate-900 transition';
  document.getElementById('btn-noche').className =
    turno === 'Noche'
      ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-slate-900 transition'
      : 'px-3 py-1 rounded-md text-xs font-semibold text-slate-600 hover:text-slate-900 transition';
  renderZones();
  renderTimeline();
  renderBookings();
}

function setZoneFilter(zone) {
  currentZoneFilter = zone;
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.className =
      btn.id === 'filter-' + zone
        ? 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-900 text-white'
        : 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200';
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
      <div class="bg-white rounded-xl border ${!z.active ? 'border-slate-300 opacity-65' : over ? 'border-amber-400' : 'border-slate-200'} p-3.5 shadow-sm">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${z.env === 'Exterior' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-600'}">${z.env}</span>
            <h3 class="font-bold text-slate-900 text-sm mt-1">${z.name}</h3>
          </div>
          <button onclick="toggleZoneActive('${z.name}')" class="text-[11px] font-semibold px-2 py-0.5 rounded border ${z.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}">
            ${z.active ? 'Activa' : 'Cerrada'}
          </button>
        </div>
        <div class="mt-3 flex items-baseline justify-between">
          <span class="text-xl font-black ${over ? 'text-amber-600' : 'text-slate-900'}">${pax} <span class="text-xs font-normal text-slate-400">/ ${z.capacity} orient.</span></span>
          ${over ? '<span class="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">+Aforo flexible</span>' : ''}
        </div>
        <div class="w-full bg-slate-100 h-1.5 rounded-full mt-2 overflow-hidden">
          <div class="h-full ${over ? 'bg-amber-500' : 'bg-emerald-500'}" style="width: ${pct}%"></div>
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
        <div class="rounded-lg border ${isPeak ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-slate-50'} p-2 text-center">
          <p class="text-xs font-mono font-bold text-slate-700">${item.time}</p>
          <p class="text-sm font-black ${isPeak ? 'text-amber-700' : 'text-slate-900'} mt-0.5">${item.pax} <span class="text-[10px] font-normal">pax</span></p>
        </div>
      `;
    })
    .join('');
}

function renderBookings() {
  const tbody = document.getElementById('bookings-tbody');
  let list = bookings.filter(b => b.turno === currentTurno);
  if (currentZoneFilter !== 'TODAS') {
    list = list.filter(b => b.zone === currentZoneFilter);
  }
  list.sort((a, b) => a.time.localeCompare(b.time));

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400 text-sm">No hay reservas en este filtro.</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map(b => {
      const isPending = b.status === 'Pendiente grupo';
      return `
        <tr class="${isPending ? 'bg-amber-50/70' : 'hover:bg-slate-50'}">
          <td class="py-2.5 px-3 font-mono font-bold text-slate-800">${b.time}</td>
          <td class="py-2.5 px-3">
            <div class="font-semibold text-slate-900">${b.name}</div>
            <div class="text-xs text-slate-500 font-mono">${b.phone} ${b.notes ? `· <span class="text-slate-700 font-sans">${b.notes}</span>` : ''}</div>
          </td>
          <td class="py-2.5 px-3 text-center">
            <span class="inline-block font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800">${b.pax}</span>
          </td>
          <td class="py-2.5 px-3">
            <select onchange="moveBookingZone(${b.id}, this.value)" class="border border-slate-300 rounded-md px-2 py-1 text-xs font-medium bg-white">
              ${ZONES_CONFIG.map(z => `<option value="${z.name}" ${b.zone === z.name ? 'selected' : ''}>${z.name}</option>`).join('')}
            </select>
          </td>
          <td class="py-2.5 px-3">
            <span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${isPending ? 'bg-amber-200 text-amber-900' : 'bg-emerald-100 text-emerald-800'}">
              ${b.status}
            </span>
            <span class="block text-[10px] text-slate-400 mt-0.5">Vía ${b.origin}</span>
          </td>
          <td class="py-2.5 px-3 text-right space-x-1">
            ${isPending ? `<button onclick="confirmGroup(${b.id})" class="bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold px-2 py-1 rounded">Confirmar</button>` : ''}
            <button onclick="deleteBooking(${b.id})" title="Cancelar reserva" class="text-slate-400 hover:text-rose-600 text-xs font-bold px-1.5 py-1">✕</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function moveBookingZone(id, newZone) {
  const b = bookings.find(item => item.id === id);
  if (b) {
    b.zone = newZone;
    renderZones();
    showToast(`Reserva de ${b.name} movida a ${newZone}`);
  }
}

function confirmGroup(id) {
  const b = bookings.find(item => item.id === id);
  if (b) {
    b.status = 'Confirmada';
    renderBookings();
    showToast(`Grupo de ${b.name} confirmado y notificado por WhatsApp`);
  }
}

function deleteBooking(id) {
  bookings = bookings.filter(item => item.id !== id);
  renderZones();
  renderTimeline();
  renderBookings();
  showToast('Reserva eliminada');
}

// ==================== MEMORIA CRM Y ALTA TELEFÓNICA ====================
function fillTestPhone(phone) {
  const input = document.getElementById('f-phone');
  input.value = phone;
  lookupCustomer(phone);
}

function lookupCustomer(rawPhone) {
  const clean = rawPhone.replace(/\s+/g, '');
  const found = customers.find(c => c.phone === clean);
  const alertBox = document.getElementById('crm-alert');

  if (found) {
    document.getElementById('f-name').value = found.name;
    document.getElementById('f-zone').value = found.favZone;
    alertBox.classList.remove('hidden');
    alertBox.innerHTML = `<strong>Cliente habitual (${found.visits} visitas)</strong> · Suele reservar en <strong>${found.favZone}</strong>.<br><span class="text-[11px]">"${found.notes}"</span>`;
  } else {
    alertBox.classList.add('hidden');
  }
}

function addManualBooking(e) {
  e.preventDefault();
  const phone = document.getElementById('f-phone').value.replace(/\s+/g, '');
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();

  let customer = customers.find(c => c.phone === phone);
  if (customer) {
    customer.visits += 1;
    customer.favZone = zone;
  } else {
    customers.push({ phone, name, visits: 1, favZone: zone, notes: notes || 'Sin notas' });
  }

  bookings.push({
    id: Date.now(),
    turno: currentTurno,
    time,
    name,
    phone,
    pax,
    zone,
    status: 'Confirmada',
    origin: 'Teléfono',
    notes: customer && customer.visits > 1 ? `Habitual${notes ? ' · ' + notes : ''}` : notes
  });

  document.getElementById('booking-form').reset();
  document.getElementById('f-time').value = currentTurno === 'Mediodía' ? '14:30' : '21:30';
  document.getElementById('f-pax').value = 4;
  document.getElementById('crm-alert').classList.add('hidden');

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
          <div class="p-2.5 flex justify-between items-center bg-slate-50">
            <div><strong>${a.time} · ${a.name}</strong> (${a.pax} pax)</div>
            <span class="text-sky-700 font-semibold">${a.zone}</span>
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

function relocateAllTo(targetZone) {
  bookings.forEach(b => {
    if (b.turno === currentTurno && (b.zone === 'Terraza' || b.zone === 'Los Toneles')) {
      b.zone = targetZone;
      b.notes = b.notes ? `${b.notes} · Reubicado lluvia` : 'Reubicado lluvia';
    }
  });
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

  document.getElementById('crm-tbody').innerHTML = filtered
    .map(
      c => `
      <tr class="hover:bg-slate-50">
        <td class="py-3 px-4 font-semibold text-slate-900">${c.name}</td>
        <td class="py-3 px-4 font-mono text-xs text-slate-600">${c.phone}</td>
        <td class="py-3 px-4 text-center"><span class="bg-emerald-100 text-emerald-800 font-bold text-xs px-2 py-0.5 rounded-full">${c.visits}</span></td>
        <td class="py-3 px-4 font-medium text-slate-700">${c.favZone}</td>
        <td class="py-3 px-4 text-xs text-slate-600">${c.notes}</td>
        <td class="py-3 px-4 text-right">
          <button onclick="quickBookFromCrm('${c.phone}')" class="bg-slate-900 hover:bg-slate-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            Reservar en ${c.favZone}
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
function filterStock(mode) {
  stockFilterMode = mode;
  document.getElementById('st-TODOS').className =
    mode === 'TODOS'
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700';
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

  document.getElementById('stock-tbody').innerHTML = list
    .map(item => {
      const urgent = item.daysLeft <= 20;
      const warn = item.daysLeft > 20 && item.daysLeft <= 45;
      return `
        <tr class="${urgent ? 'bg-rose-50/70' : warn ? 'bg-amber-50/60' : ''}">
          <td class="py-3 px-4 font-semibold text-slate-900">${item.name}</td>
          <td class="py-3 px-4 text-xs text-slate-600">${item.location}</td>
          <td class="py-3 px-4 text-center font-bold text-slate-800">${item.qty}</td>
          <td class="py-3 px-4 font-mono text-xs">${item.expiry}</td>
          <td class="py-3 px-4">
            ${
              urgent
                ? `<span class="text-[11px] font-bold bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full">Caduca en ${item.daysLeft} días</span>`
                : warn
                ? `<span class="text-[11px] font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full">Vence en ${item.daysLeft} días</span>`
                : `<span class="text-[11px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">OK (${item.daysLeft} d)</span>`
            }
          </td>
          <td class="py-3 px-4 text-right">
            <button onclick="promoteBeverage(${item.id})" class="text-xs font-semibold px-2.5 py-1 rounded-lg ${item.promoted ? 'bg-emerald-600 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-800'}">
              ${item.promoted ? 'Prioridad en Barra' : 'Dar salida en Barra'}
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function promoteBeverage(id) {
  const item = stockItems.find(i => i.id === id);
  if (item) {
    item.promoted = !item.promoted;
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
  const bg = sender === 'user' ? 'bg-[#DCF8C6] text-slate-900' : 'bg-white text-slate-800';
  body.innerHTML += `
    <div class="flex ${align}">
      <div class="${bg} px-3 py-2 rounded-xl shadow-xs max-w-[85%] text-xs leading-relaxed">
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
      b => `<button onclick="${b.action}" class="bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 font-semibold text-xs px-3 py-1.5 rounded-full shadow-2xs transition">${b.label}</button>`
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
  } else {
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
  }
}

function waConfirmHabitual(zone) {
  addWaBubble('user', `En ${zone} a las 14:30 perfecto.`);
  bookings.push({
    id: Date.now(),
    turno: 'Mediodía',
    time: '14:30',
    name: 'Carlos Ruiz',
    phone: '611222333',
    pax: 6,
    zone,
    status: 'Confirmada',
    origin: 'WhatsApp',
    notes: 'Habitual · Atajo WA'
  });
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

function waConfirmNew(zone) {
  addWaBubble('user', `${zone} a las 21:30.`);
  bookings.push({
    id: Date.now(),
    turno: 'Noche',
    time: '21:30',
    name: 'Marta Gómez',
    phone: '600998877',
    pax: 4,
    zone,
    status: 'Confirmada',
    origin: 'WhatsApp',
    notes: 'Primera visita'
  });
  setTurno('Noche');
  setTimeout(() => {
    addWaBubble('bot', `¡Confirmada! Mesa para <strong>4 personas</strong> esta noche a las <strong>21:30</strong> en <strong>${zone}</strong>.`);
    setWaButtons([]);
    showToast('Reserva nocturna añadida desde WhatsApp');
  }, 300);
}

function waSubmitGroup(zone) {
  addWaBubble('user', `${zone} a las 14:30.`);
  bookings.push({
    id: Date.now(),
    turno: 'Mediodía',
    time: '14:30',
    name: 'Peña Granada',
    phone: '655443322',
    pax: 16,
    zone,
    status: 'Pendiente grupo',
    origin: 'WhatsApp',
    notes: 'Grupo grande desde bot'
  });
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
                      <td class="py-2 font-bold">${r.time}</td>
                      <td class="py-2 font-semibold">${r.name}</td>
                      <td class="py-2 text-center font-bold">${r.pax}</td>
                      <td class="py-2 font-mono">${r.phone}</td>
                      <td class="py-2">${r.notes || ''}</td>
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