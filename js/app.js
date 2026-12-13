// ==================== CONEXIÓN SUPABASE ====================
const { SUPABASE_URL, SUPABASE_ANON_KEY, TENANT_ID } = window.ELGUERRA_CONFIG;

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ==================== ESTADO EN MEMORIA ====================
let ZONES_CONFIG = [
  { id: 1, name: 'La Casona', env: 'Interior', capacity: 130, active: true },
  { id: 2, name: 'Salón Andalucía', env: 'Interior', capacity: 400, active: true },
  { id: 3, name: 'Terraza', env: 'Exterior', capacity: 60, active: true },
  { id: 4, name: 'Los Toneles', env: 'Exterior', capacity: 35, active: true }
];

let customers = [];
let bookings = [];
let stockItems = [];
let waitlist = [];

let currentTurno = 'Mediodía';
let currentZoneFilter = 'TODAS';
let stockFilterMode = 'TODOS';
let currentUserRole = 'sala';
let currentUserEmail = '';
let realtimeChannel = null;

// ==================== AUTENTICACIÓN SEGURA ====================
document.addEventListener('DOMContentLoaded', async () => {
  applySavedTheme();

  const dateInput = document.getElementById('service-date');
  if (dateInput) {
    dateInput.value = getLocalDateString();
    dateInput.addEventListener('change', async () => {
      await loadInitialData();
      renderAll();
    });
  }

  const stExpiry = document.getElementById('st-expiry');
  if (stExpiry) stExpiry.value = getLocalDateString(30);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeWaSimulator();
      closeRainModal();
      closeEditModal();
    }
  });

  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      clearLocalSessionState();
    }
  });

  const { data: { session } } = await db.auth.getSession();
  if (session) {
    await unlockApp();
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});

async function clearLocalSessionState() {
  if (realtimeChannel) {
    await db.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  customers = [];
  bookings = [];
  stockItems = [];
  waitlist = [];
  currentUserRole = 'sala';
  currentUserEmail = '';

  const authScreen = document.getElementById('auth-screen');
  const forceModal = document.getElementById('force-password-modal');
  const passInput = document.getElementById('login-password');
  if (authScreen) authScreen.classList.remove('hidden');
  if (forceModal) forceModal.classList.add('hidden');
  if (passInput) passInput.value = '';
}

// Rate limiting simple: max 5 intentos fallidos por email cada 15 min
function checkRateLimit(email) {
  const key = `rl:${email.toLowerCase()}`;
  const data = JSON.parse(localStorage.getItem(key) || '{"count":0,"reset":0}');
  const now = Date.now();
  if (now > data.reset) {
    data.count = 0;
    data.reset = now + 15 * 60 * 1000; // 15 min
  }
  if (data.count >= 5) {
    const waitMin = Math.ceil((data.reset - now) / 60000);
    return { allowed: false, waitMin };
  }
  return { allowed: true };
}

function recordFailedAttempt(email) {
  const key = `rl:${email.toLowerCase()}`;
  const data = JSON.parse(localStorage.getItem(key) || '{"count":0,"reset":0}');
  const now = Date.now();
  if (now > data.reset) {
    data.count = 0;
    data.reset = now + 15 * 60 * 1000;
  }
  data.count++;
  localStorage.setItem(key, JSON.stringify(data));
}

function clearRateLimit(email) {
  localStorage.removeItem(`rl:${email.toLowerCase()}`);
}

async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');

  const rl = checkRateLimit(email);
  if (!rl.allowed) {
    errEl.textContent = `Demasiados intentos. Espera ${rl.waitMin} min.`;
    errEl.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Verificando...';
  errEl.classList.add('hidden');

  const { error } = await db.auth.signInWithPassword({ email, password });

  btn.disabled = false;
  btn.textContent = 'Entrar al Panel';

  if (error) {
    recordFailedAttempt(email);
    errEl.textContent = 'Credenciales incorrectas o usuario no autorizado.';
    errEl.classList.remove('hidden');
    return;
  }

  clearRateLimit(email);
  await unlockApp();
}

async function handleLogout() {
  await clearLocalSessionState();
  await db.auth.signOut();
}

async function unlockApp() {
  const { data: { user } } = await db.auth.getUser();
  if (!user) return;

  currentUserEmail = user.email || '';

  const { data: perfil, error } = await db
    .from('perfiles')
    .select('rol, debe_cambiar_password')
    .eq('id', user.id)
    .maybeSingle();

  if (error) {
    showToast('Error cargando perfil: ' + error.message, true);
  }

  currentUserRole = perfil?.rol || 'sala';
  document.getElementById('auth-screen').classList.add('hidden');

  if (perfil?.debe_cambiar_password) {
    document.getElementById('force-password-modal').classList.remove('hidden');
    return;
  }

  await initializePanelData();
}

async function handleForcePasswordChange(e) {
  e.preventDefault();
  const p1 = document.getElementById('new-pass-1').value;
  const p2 = document.getElementById('new-pass-2').value;
  const errEl = document.getElementById('new-pass-error');
  const btn = document.getElementById('new-pass-btn');

  errEl.classList.add('hidden');

  if (p1 !== p2) {
    errEl.textContent = 'Las contraseñas no coinciden.';
    errEl.classList.remove('hidden');
    return;
  }

  if (p1.length < 8) {
    errEl.textContent = 'La contraseña debe tener al menos 8 caracteres.';
    errEl.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Actualizando clave...';

  const { data: { user }, error: authError } = await db.auth.updateUser({ password: p1 });

  if (authError) {
    btn.disabled = false;
    btn.textContent = 'Guardar contraseña y entrar';
    errEl.textContent = 'Error: ' + authError.message;
    errEl.classList.remove('hidden');
    return;
  }

  const { error: perfilError } = await db
    .from('perfiles')
    .update({ debe_cambiar_password: false })
    .eq('id', user.id);

  if (perfilError) {
    btn.disabled = false;
    btn.textContent = 'Guardar contraseña y entrar';
    errEl.textContent = 'Clave cambiada, pero no se pudo actualizar el perfil: ' + perfilError.message;
    errEl.classList.remove('hidden');
    return;
  }

  document.getElementById('force-password-modal').classList.add('hidden');
  showToast('Contraseña actualizada correctamente');
  await initializePanelData();
}

async function initializePanelData() {
  const adminTab = document.getElementById('tab-admin');
  if (adminTab) {
    adminTab.classList.toggle('hidden', currentUserRole !== 'superadmin');
  }

  const badge = document.getElementById('admin-user-badge');
  if (badge) {
    badge.textContent = `${currentUserEmail} · ROL: ${currentUserRole.toUpperCase()}`;
  }

  await loadInitialData();
  renderAll();
  if (currentUserRole === 'superadmin') {
    renderAdminZones();
    await loadAdminUsers();
  }
  subscribeRealtime();
}

// ==================== CARGA DE DATOS Y REALTIME ====================
async function loadInitialData() {
  const selectedDate = document.getElementById('service-date').value;

  const [resZonas, resCierres, resClientes, resReservas, resEspera, resBebidas] = await Promise.all([
    db.from('zonas').select('*').eq('tenant_id', TENANT_ID).order('id'),
    db.from('cierres_zona').select('zona_nombre, cerrada').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    db.from('clientes').select('*').eq('tenant_id', TENANT_ID).order('visitas', { ascending: false }),
    db.from('reservas').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    db.from('lista_espera').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    db.from('bebidas').select('*').eq('tenant_id', TENANT_ID).order('caducidad', { ascending: true })
  ]);

  const firstError =
    resZonas.error ||
    resCierres.error ||
    resClientes.error ||
    resReservas.error ||
    resEspera.error ||
    resBebidas.error;

  if (firstError) {
    showToast('Error cargando datos: ' + firstError.message, true);
    return;
  }

  const closuresMap = new Map();
  (resCierres.data || []).forEach(c => {
    closuresMap.set(c.zona_nombre, c.cerrada);
  });

  if (resZonas.data && resZonas.data.length > 0) {
    ZONES_CONFIG = resZonas.data.map(z => {
      const closedToday = closuresMap.has(z.nombre) ? closuresMap.get(z.nombre) : !z.activa;
      return {
        id: z.id,
        name: z.nombre,
        env: z.ambiente,
        capacity: z.aforo_orientativo,
        active: !closedToday
      };
    });
  }
  syncZoneSelects();

  customers = (resClientes.data || []).map(c => ({
    id: c.id,
    phone: c.telefono || '',
    name: c.nombre || 'Sin nombre',
    visits: c.visitas || 1,
    favZone: c.zona_favorita || 'La Casona',
    notes: c.notas || ''
  }));

  bookings = (resReservas.data || []).map(r => ({
    id: r.id,
    turno: r.turno,
    time: normalizeTime(r.hora),
    name: r.nombre || 'Cliente sin nombre',
    phone: r.telefono || '',
    pax: r.personas,
    zone: r.zona,
    status: r.estado,
    origin: r.origen,
    waConfirmed: r.confirmada_wa,
    notes: r.notas || ''
  }));

  waitlist = (resEspera.data || []).map(w => ({
    id: w.id,
    turno: w.turno,
    time: normalizeTime(w.hora),
    name: w.nombre || 'Cliente sin nombre',
    phone: w.telefono || '',
    pax: w.personas,
    zone: w.zona,
    notes: w.notas || ''
  }));

  stockItems = (resBebidas.data || []).map(item => ({
    id: item.id,
    name: item.nombre,
    location: item.ubicacion,
    boxesCount: item.cajas,
    unitLabel: item.unidad || 'cajas',
    expiry: item.caducidad,
    daysLeft: calculateDaysLeft(item.caducidad),
    promoted: item.prioridad_barra
  }));
}

function syncZoneSelects() {
  const formSelect = document.getElementById('f-zone');
  const editSelect = document.getElementById('edit-zone');

  if (formSelect) {
    const prev = formSelect.value;
    formSelect.innerHTML = ZONES_CONFIG.map(z =>
      `<option value="${escapeHTML(z.name)}">${escapeHTML(z.name)} (${escapeHTML(z.env)})</option>`
    ).join('');
    if (prev && ZONES_CONFIG.some(z => z.name === prev)) formSelect.value = prev;
  }

  if (editSelect) {
    const prevEdit = editSelect.value;
    editSelect.innerHTML = ZONES_CONFIG.map(z =>
      `<option value="${escapeHTML(z.name)}">${escapeHTML(z.name)}</option>`
    ).join('');
    if (prevEdit && ZONES_CONFIG.some(z => z.name === prevEdit)) editSelect.value = prevEdit;
  }
}

function subscribeRealtime() {
  if (realtimeChannel) {
    db.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  realtimeChannel = db
    .channel(`reservas-${TENANT_ID}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'reservas',
        filter: `tenant_id=eq.${TENANT_ID}`
      },
      async () => {
        await loadInitialData();
        renderAll();
      }
    )
    .subscribe();
}

// ==================== HELPERS DE FECHA, VALIDACIÓN Y SEGURIDAD ====================
function getLocalDateString(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeTime(timeStr) {
  return String(timeStr || '').trim().slice(0, 5);
}

function isValidPhone(phone) {
  return /^\+?\d{9,15}$/.test(String(phone || '').replace(/\s+/g, ''));
}

function calculateDaysLeft(expiryStr) {
  if (!expiryStr) return 0;
  const cleanDate = String(expiryStr).slice(0, 10);
  const today = new Date();
  today.setHours(12, 0, 0, 0); // mediodía local: evita cruce de medianoche / DST
  const exp = new Date(`${cleanDate}T12:00:00`);
  if (Number.isNaN(exp.getTime())) return 0;
  return Math.max(0, Math.ceil((exp - today) / (1000 * 60 * 60 * 24)));
}

function sanitizeCSVCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function escapeHTML(str) {
  return String(str ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[m]);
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

// ==================== LIMPIEZA AUTOMÁTICA DE FORMULARIO ====================
function clearBookingForm() {
  const form = document.getElementById('booking-form');
  if (form) form.reset();

  document.getElementById('f-phone').value = '';
  document.getElementById('f-name').value = '';
  document.getElementById('f-time').value = currentTurno === 'Mediodía' ? '14:30' : '21:30';
  document.getElementById('f-pax').value = '4';
  document.getElementById('f-zone').value = 'La Casona';
  document.getElementById('f-notes').value = '';

  const crmNotesInput = document.getElementById('f-crm-notes');
  if (crmNotesInput) crmNotesInput.value = '';

  const alertBox = document.getElementById('crm-alert');
  if (alertBox) {
    alertBox.innerHTML = '';
    alertBox.classList.add('hidden');
  }

  document.getElementById('f-phone').focus();
}

// ==================== NAVEGACIÓN ENTRE PESTAÑAS ====================
function switchTab(tab) {
  ['servicio', 'crm', 'stock', 'admin'].forEach(t => {
    const view = document.getElementById('view-' + t);
    const btn = document.getElementById('tab-' + t);
    if (!view || !btn) return;

    view.classList.toggle('hidden', t !== tab);
    if (t === 'admin' && currentUserRole !== 'superadmin') {
      btn.classList.add('hidden');
      return;
    }

    btn.className = t === tab
      ? 'px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white shadow transition flex items-center gap-1.5'
      : `px-3.5 py-1.5 rounded-lg ${t === 'admin' ? 'text-amber-300' : 'text-stone-300'} hover:text-white transition flex items-center gap-1.5`;
  });

  if (tab === 'admin' && currentUserRole === 'superadmin') {
    renderAdminZones();
    loadAdminUsers();
  }
}

// ==================== RESUMEN DE CIERRE DE TURNO ====================
function renderShiftSummary() {
  const allTurno = bookings.filter(b => b.turno === currentTurno);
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

// ==================== SERVICIO: SALONES, TIMELINE Y RESERVAS ====================
function setTurno(turno) {
  currentTurno = turno;
  document.getElementById('list-turno-label').textContent = turno;
  document.getElementById('btn-mediodia').className = turno === 'Mediodía'
    ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
    : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  document.getElementById('btn-noche').className = turno === 'Noche'
    ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
    : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  document.getElementById('f-time').value = turno === 'Mediodía' ? '14:30' : '21:30';
  renderAll();
}

function setZoneFilter(zone) {
  currentZoneFilter = zone;
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.className = btn.id === 'filter-' + zone
      ? 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-stone-900 text-white'
      : 'filter-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-stone-100 text-stone-700 hover:bg-stone-200';
  });
  renderBookings();
}

async function toggleZoneActive(zoneName) {
  const z = ZONES_CONFIG.find(item => item.name === zoneName);
  if (!z) return;

  const selectedDate = document.getElementById('service-date').value;
  const newState = !z.active;
  z.active = newState;
  renderZones();

  const { error } = await db
    .from('cierres_zona')
    .upsert(
      {
        tenant_id: TENANT_ID,
        fecha: selectedDate,
        zona_nombre: zoneName,
        cerrada: !newState
      },
      { onConflict: 'tenant_id,fecha,zona_nombre' }
    );

  if (error) {
    z.active = !newState;
    renderZones();
    showToast('Error al cambiar estado del salón: ' + error.message, true);
    return;
  }

  showToast(`${zoneName}: ${z.active ? 'Abierta' : 'Cerrada'} para el ${selectedDate}`);
}

function renderZones() {
  const container = document.getElementById('zone-cards');
  container.innerHTML = '';

  ZONES_CONFIG.forEach(z => {
    const pax = bookings
      .filter(b => b.turno === currentTurno && b.zone === z.name && b.status !== 'Cancelada')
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
    const anyExteriorActive = ZONES_CONFIG.some(z => z.env === 'Exterior' && z.active);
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

  const turnoBookings = bookings.filter(b => b.turno === currentTurno && b.status !== 'Cancelada');
  let maxPax = 0;
  let peakSlot = '—';

  const slotData = slots.map(s => {
    const pax = turnoBookings
      .filter(b => normalizeTime(b.time) === s)
      .reduce((acc, b) => acc + b.pax, 0);
    if (pax > maxPax) {
      maxPax = pax;
      peakSlot = s;
    }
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

  let list = bookings.filter(b => b.turno === currentTurno);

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
      : isPending
      ? 'bg-amber-200 text-amber-900'
      : 'bg-emerald-100 text-emerald-800';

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
            ${ZONES_CONFIG.map(z => `<option value="${escapeHTML(z.name)}" ${b.zone === z.name ? 'selected' : ''}>${escapeHTML(z.name)}</option>`).join('')}
          </select>
        </td>
        <td class="py-2.5 px-3">
          <div class="flex flex-wrap items-center gap-1">
            <span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${statusBadgeClass}">
              ${escapeHTML(b.status)}
            </span>
            ${!isCancelled
              ? (b.waConfirmed
                  ? '<span class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">✓ Asiste</span>'
                  : `<button type="button" onclick="sendAntiNoShowWa(${b.id})" class="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-stone-300 hover:border-sky-500 hover:text-sky-700 bg-white">Pedir Conf. WA</button>`)
              : ''}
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

async function sendAntiNoShowWa(id) {
  const booking = bookings.find(b => b.id === id);
  if (!booking) return;
  const oldWaConfirmed = booking.waConfirmed;
  booking.waConfirmed = true;
  renderBookings();

  const { error } = await db.from('reservas').update({ confirmada_wa: true }).eq('id', id);
  if (error) {
    booking.waConfirmed = oldWaConfirmed;
    renderBookings();
    showToast('Error al reconfirmar: ' + error.message, true);
    return;
  }
  showToast('Reserva marcada como reconfirmada');
}

async function moveBookingZone(id, newZone) {
  // Optimistic update
  const booking = bookings.find(b => b.id === id);
  if (!booking) return;
  const oldZone = booking.zone;
  booking.zone = newZone;
  renderBookings();
  renderZones();
  renderTimeline();

  const { error } = await db.from('reservas').update({ zona: newZone }).eq('id', id);
  if (error) {
    booking.zone = oldZone; // revert
    renderBookings();
    renderZones();
    renderTimeline();
    showToast('Error moviendo reserva: ' + error.message, true);
    return;
  }
  showToast(`Reserva movida a ${newZone}`);
}

async function confirmGroup(id) {
  const booking = bookings.find(b => b.id === id);
  if (!booking) return;
  const oldStatus = booking.status;
  booking.status = 'Confirmada';
  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();

  const { error } = await db.from('reservas').update({ estado: 'Confirmada' }).eq('id', id);
  if (error) {
    booking.status = oldStatus;
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    showToast('Error confirmando grupo: ' + error.message, true);
    return;
  }
  showToast('Grupo confirmado');
}

async function deleteBooking(id) {
  const booking = bookings.find(b => b.id === id);
  if (!booking) return;
  const oldStatus = booking.status;
  booking.status = 'Cancelada';
  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();
  renderWaitlist();

  const { error } = await db
    .from('reservas')
    .update({ estado: 'Cancelada' })
    .eq('id', id);

  if (error) {
    booking.status = oldStatus;
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    renderWaitlist();
    showToast('Error al cancelar reserva: ' + error.message, true);
    return;
  }

  const waiting = waitlist.find(w => w.turno === currentTurno && w.zone === booking.zone);
  if (waiting) {
    showToast(`Hueco libre en ${booking.zone}: ${waiting.name} (${waiting.pax} pax) espera mesa`);
    return;
  }
  showToast('Reserva marcada como cancelada');
}

async function restoreBooking(id) {
  const booking = bookings.find(b => b.id === id);
  if (!booking) return;
  const oldStatus = booking.status;
  booking.status = 'Confirmada';
  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();

  const { error } = await db
    .from('reservas')
    .update({ estado: 'Confirmada' })
    .eq('id', id);

  if (error) {
    booking.status = oldStatus;
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    showToast('Error al reactivar reserva: ' + error.message, true);
    return;
  }

  showToast('Reserva reactivada');
}

// ==================== EDICIÓN RÁPIDA ====================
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
  const booking = bookings.find(b => b.id === id);
  if (!booking) return;

  const newData = {
    nombre: document.getElementById('edit-name').value.trim(),
    hora: document.getElementById('edit-time').value,
    personas: parseInt(document.getElementById('edit-pax').value, 10),
    zona: document.getElementById('edit-zone').value,
    notas: document.getElementById('edit-notes').value.trim()
  };

  const oldData = { ...booking };
  Object.assign(booking, {
    name: newData.nombre,
    time: normalizeTime(newData.hora),
    pax: newData.personas,
    zone: newData.zona,
    notes: newData.notas
  });

  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();

  const { error } = await db.from('reservas').update(newData).eq('id', id);

  if (error) {
    Object.assign(booking, oldData);
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    showToast('Error actualizando reserva: ' + error.message, true);
    return;
  }

  closeEditModal();
  showToast('Reserva actualizada');
}

// ==================== LISTA DE ESPERA ====================
async function addFormToWaitlist() {
  const phone = document.getElementById('f-phone').value.replace(/\s+/g, '');
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();
  const fecha = document.getElementById('service-date').value;

  if (!phone || !name) {
    showToast('Rellena teléfono y nombre para añadir a lista de espera', true);
    return;
  }

  if (!isValidPhone(phone)) {
    showToast('Introduce un teléfono válido (9 a 15 dígitos)', true);
    return;
  }

  // Optimistic: add to local array immediately
  const tempId = Date.now(); // temporary ID until server responds
  const newWaitlistItem = {
    id: tempId,
    turno: currentTurno,
    time: normalizeTime(time),
    name,
    phone,
    pax,
    zone,
    notes
  };
  waitlist.push(newWaitlistItem);
  renderWaitlist();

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
    // Revert: remove the optimistic item
    waitlist = waitlist.filter(w => w.id !== tempId);
    renderWaitlist();
    showToast('Error lista espera: ' + error.message, true);
    return;
  }

  // Replace temp ID with real ID from server
  const inserted = waitlist.find(w => w.id === tempId);
  if (inserted) inserted.id = data.id;

  clearBookingForm();
  renderWaitlist();
  showToast(`${name} añadido a lista de espera`);
}

function renderWaitlist() {
  const turnoWaitlist = waitlist.filter(w => w.turno === currentTurno);
  document.getElementById('waitlist-count').textContent = turnoWaitlist.length;
  const container = document.getElementById('waitlist-container');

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
        <button type="button" onclick="promoteWaitlist(${w.id})" class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
          Asignar Mesa + WA
        </button>
        <button type="button" onclick="removeWaitlist(${w.id})" class="text-stone-400 hover:text-rose-600 text-xs font-bold px-2 py-1">✕</button>
      </div>
    </div>
  `).join('');
}

async function promoteWaitlist(id) {
  const itemIndex = waitlist.findIndex(w => w.id === id);
  if (itemIndex === -1) return;
  const item = waitlist[itemIndex];
  const fecha = document.getElementById('service-date').value;

  // Optimistic: remove from waitlist, add to bookings
  waitlist.splice(itemIndex, 1);
  const tempBookingId = Date.now();
  const newBooking = {
    id: tempBookingId,
    turno: item.turno,
    time: normalizeTime(item.time),
    name: item.name,
    phone: item.phone,
    pax: item.pax,
    zone: item.zone,
    status: 'Confirmada',
    origin: 'Teléfono',
    waConfirmed: true,
    notes: item.notes ? `${item.notes} · Desde espera` : 'Desde lista de espera'
  };
  bookings.push(newBooking);

  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();
  renderWaitlist();

  const { data, error: insertError } = await db.from('reservas').insert({
    tenant_id: TENANT_ID,
    fecha,
    turno: item.turno,
    hora: item.time,
    nombre: item.name,
    telefono: item.phone,
    personas: item.pax,
    zona: item.zone,
    estado: 'Confirmada',
    origen: 'Teléfono',
    confirmada_wa: true,
    notas: item.notes ? `${item.notes} · Desde espera` : 'Desde lista de espera'
  }).select('id').single();

  if (insertError) {
    // Revert: remove booking, restore waitlist
    bookings = bookings.filter(b => b.id !== tempBookingId);
    waitlist.splice(itemIndex, 0, item);
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    renderWaitlist();
    showToast('Error asignando mesa: ' + insertError.message, true);
    return;
  }

  // Replace temp ID with real ID
  const inserted = bookings.find(b => b.id === tempBookingId);
  if (inserted) inserted.id = data.id;

  const { error: deleteError } = await db.from('lista_espera').delete().eq('id', id);
  if (deleteError) {
    showToast('Mesa creada, pero no se quitó de espera: ' + deleteError.message, true);
  }

  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();
  renderWaitlist();
  showToast(`Mesa asignada a ${item.name}`);
}

async function removeWaitlist(id) {
  const itemIndex = waitlist.findIndex(w => w.id === id);
  if (itemIndex === -1) return;
  const removedItem = waitlist[itemIndex];

  waitlist.splice(itemIndex, 1);
  renderWaitlist();

  const { error } = await db.from('lista_espera').delete().eq('id', id);
  if (error) {
    waitlist.splice(itemIndex, 0, removedItem);
    renderWaitlist();
    showToast('Error quitando de lista de espera: ' + error.message, true);
    return;
  }
}

// ==================== CRM LLAMADAS Y MEMORIA HABITUALES ====================
function appendTag(tag) {
  const input = document.getElementById('f-notes');
  const current = input.value.trim();
  if (current.includes(tag)) return;
  input.value = current ? `${current} · ${tag}` : tag;
}

async function lookupCustomer(rawPhone) {
  const clean = rawPhone.replace(/\s+/g, '');
  const alertBox = document.getElementById('crm-alert');
  if (!alertBox) return;

  if (clean.length < 9) {
    alertBox.classList.add('hidden');
    return;
  }

  let found = customers.find(c => c.phone === clean);

  if (!found && isValidPhone(clean)) {
    const { data } = await db
      .from('clientes')
      .select('id, telefono, nombre, visitas, zona_favorita, notas')
      .eq('tenant_id', TENANT_ID)
      .eq('telefono', clean)
      .maybeSingle();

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
    document.getElementById('f-zone').value = found.favZone;
    const crmNotesInput = document.getElementById('f-crm-notes');
    if (crmNotesInput && !crmNotesInput.value) {
      crmNotesInput.value = found.notes || '';
    }
    alertBox.classList.remove('hidden');
    alertBox.innerHTML = `<strong>Cliente habitual (${found.visits} visitas)</strong> · Suele reservar en <strong>${escapeHTML(found.favZone)}</strong>.<br><span class="text-[11px]">"${escapeHTML(found.notes)}"</span>`;
  } else {
    alertBox.classList.add('hidden');
  }
}

async function addManualBooking(e) {
  e.preventDefault();
  const phone = document.getElementById('f-phone').value.replace(/\s+/g, '');
  const name = document.getElementById('f-name').value.trim();
  const time = document.getElementById('f-time').value;
  const pax = parseInt(document.getElementById('f-pax').value, 10);
  const zone = document.getElementById('f-zone').value;
  const notes = document.getElementById('f-notes').value.trim();
  const crmNotesInput = document.getElementById('f-crm-notes');
  const permanentNotes = crmNotesInput ? crmNotesInput.value.trim() : '';
  const fecha = document.getElementById('service-date').value;

  if (!phone || !name) {
    showToast('Debes escribir teléfono y nombre del cliente', true);
    return;
  }

  if (!isValidPhone(phone)) {
    showToast('Introduce un teléfono válido (9 a 15 dígitos)', true);
    return;
  }

  // Optimistic add
  const tempId = Date.now();
  const newBooking = {
    id: tempId,
    turno: currentTurno,
    time: normalizeTime(time),
    name,
    phone,
    pax,
    zone,
    status: 'Confirmada',
    origin: 'Teléfono',
    waConfirmed: false,
    notes
  };
  bookings.push(newBooking);
  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();

  const { error } = await db.rpc('crear_reserva_con_cliente', {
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
    bookings = bookings.filter(b => b.id !== tempId);
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    showToast('Error al guardar reserva: ' + error.message, true);
    return;
  }

  clearBookingForm();
  // Note: RPC may create/update customer; we'd need to refresh customers for visit count
  // For now, skip full reload. Customer visit count will sync on next page load.
  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();
  showToast(`Reserva de ${name} añadida`);
}

// ==================== PROTOCOLO LLUVIA (POR FECHA) ====================
async function handleRainToggle() {
  const selectedDate = document.getElementById('service-date').value;
  const exteriorZones = ZONES_CONFIG.filter(z => z.env === 'Exterior');
  const anyActive = exteriorZones.some(z => z.active);
  const newState = !anyActive; // new active state

  const rows = exteriorZones.map(z => ({
    tenant_id: TENANT_ID,
    fecha: selectedDate,
    zona_nombre: z.name,
    cerrada: !newState
  }));

  const { error } = await db
    .from('cierres_zona')
    .upsert(rows, { onConflict: 'tenant_id,fecha,zona_nombre' });

  if (error) {
    showToast('Error actualizando estado de exterior: ' + error.message, true);
    return;
  }

  // Optimistic update: toggle zone active state locally
  exteriorZones.forEach(z => { z.active = newState; });
  renderZones();

  if (!newState) { // closing exterior
    const affected = bookings.filter(
      b =>
        b.turno === currentTurno &&
        b.status !== 'Cancelada' &&
        (b.zone === 'Terraza' || b.zone === 'Los Toneles')
    );

    if (affected.length > 0) {
      document.getElementById('rain-count').textContent = `${affected.length} reservas`;
      document.getElementById('rain-affected-list').innerHTML = affected.map(a => `
        <div class="p-2.5 flex justify-between items-center bg-stone-50">
          <div><strong>${escapeHTML(a.time)} · ${escapeHTML(a.name)}</strong> (${a.pax} pax)</div>
          <span class="text-sky-700 font-semibold">${escapeHTML(a.zone)}</span>
        </div>
      `).join('');
      document.getElementById('rain-modal').classList.remove('hidden');
    } else {
      showToast(`Exterior cerrado para el ${selectedDate}. Sin reservas afectadas.`);
    }
  } else {
    showToast(`Terraza y Los Toneles reactivados para el ${selectedDate}`);
  }
}

function closeRainModal() {
  document.getElementById('rain-modal').classList.add('hidden');
}

async function relocateAllTo(targetZone) {
  const affected = bookings.filter(
    b =>
      b.turno === currentTurno &&
      b.status !== 'Cancelada' &&
      (b.zone === 'Terraza' || b.zone === 'Los Toneles')
  );

  // Optimistic update
  const oldZones = new Map();
  affected.forEach(b => {
    oldZones.set(b.id, b.zone);
    b.zone = targetZone;
    b.notes = b.notes ? `${b.notes} · Reubicado lluvia` : 'Reubicado lluvia';
  });

  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();

  let hasError = false;
  for (const b of affected) {
    const { error } = await db.from('reservas').update({
      zona: targetZone,
      notas: b.notes
    }).eq('id', b.id);

    if (error) {
      hasError = true;
      showToast('Error reubicando reservas: ' + error.message, true);
      break;
    }
  }

  if (hasError) {
    // Revert all
    affected.forEach(b => { b.zone = oldZones.get(b.id); });
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    return;
  }

  closeRainModal();
  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();
  showToast(`Reservas movidas a ${targetZone}`);
}

// ==================== VISTA CRM ====================
function renderCrmTable() {
  const q = (document.getElementById('crm-search')?.value || '').toLowerCase();
  const filtered = customers.filter(c => c.name.toLowerCase().includes(q) || c.phone.includes(q));

  document.getElementById('crm-tbody').innerHTML = filtered.length === 0
    ? '<tr><td colspan="6" class="py-8 text-center text-stone-400 text-sm">Aún no hay clientes guardados.</td></tr>'
    : filtered.map(c => `
      <tr class="hover:bg-stone-50">
        <td class="py-3 px-4 font-semibold text-stone-900">${escapeHTML(c.name)}</td>
        <td class="py-3 px-4 font-mono text-xs text-stone-600">${escapeHTML(c.phone)}</td>
        <td class="py-3 px-4 text-center"><span class="bg-emerald-100 text-emerald-800 font-bold text-xs px-2 py-0.5 rounded-full">${c.visits}</span></td>
        <td class="py-3 px-4 font-medium text-stone-700">${escapeHTML(c.favZone)}</td>
        <td class="py-3 px-4 text-xs text-stone-600">${escapeHTML(c.notes)}</td>
        <td class="py-3 px-4 text-right">
          <button type="button" data-phone="${escapeHTML(c.phone)}" onclick="quickBookFromCrm(this.dataset.phone)" class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            Reservar en ${escapeHTML(c.favZone)}
          </button>
        </td>
      </tr>
    `).join('');
}

function quickBookFromCrm(phone) {
  switchTab('servicio');
  const input = document.getElementById('f-phone');
  input.value = phone;
  lookupCustomer(phone);
  showToast('Cliente cargado en recepción');
}

// ==================== VISTA STOCK BEBIDAS ====================
async function addStockBatch(e) {
  e.preventDefault();
  const name = document.getElementById('st-name').value.trim();
  const location = document.getElementById('st-location').value.trim();
  const boxesCount = parseInt(document.getElementById('st-boxes').value, 10);
  const expiry = document.getElementById('st-expiry').value;

  const tempId = Date.now();
  const newItem = {
    id: tempId,
    name,
    location,
    boxesCount,
    unitLabel: 'cajas',
    expiry,
    daysLeft: calculateDaysLeft(expiry),
    promoted: false
  };
  stockItems.push(newItem);
  renderStockTable();

  const { data, error } = await db.from('bebidas').insert({
    tenant_id: TENANT_ID,
    nombre: name,
    ubicacion: location,
    cajas: boxesCount,
    unidad: 'cajas',
    caducidad: expiry,
    prioridad_barra: false
  }).select('id').single();

  if (error) {
    stockItems = stockItems.filter(i => i.id !== tempId);
    renderStockTable();
    showToast('Error guardando lote: ' + error.message, true);
    return;
  }

  const inserted = stockItems.find(i => i.id === tempId);
  if (inserted) inserted.id = data.id;

  document.getElementById('st-name').value = '';
  document.getElementById('st-location').value = '';
  renderStockTable();
  showToast(`Lote guardado: ${name}`);
}

async function consumeStockBox(id) {
  const item = stockItems.find(i => i.id === id);
  if (!item) return;

  const oldBoxesCount = item.boxesCount;
  const shouldDelete = item.boxesCount <= 1;

  if (shouldDelete) {
    stockItems = stockItems.filter(i => i.id !== id);
  } else {
    item.boxesCount -= 1;
  }
  renderStockTable();

  const { error } = shouldDelete
    ? await db.from('bebidas').delete().eq('id', id)
    : await db.from('bebidas').update({ cajas: item.boxesCount }).eq('id', id);

  if (error) {
    if (shouldDelete) {
      stockItems.push(item);
    } else {
      item.boxesCount = oldBoxesCount;
    }
    renderStockTable();
    showToast('Error actualizando stock: ' + error.message, true);
    return;
  }

  renderStockTable();
  showToast('Stock actualizado');
}

function filterStock(mode) {
  stockFilterMode = mode;
  document.getElementById('st-TODOS').className = mode === 'TODOS'
    ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-stone-900 text-white'
    : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-stone-100 text-stone-700';
  document.getElementById('st-ALERTA').className = mode === 'ALERTA'
    ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white'
    : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-100 text-rose-800';
  renderStockTable();
}

function renderStockTable() {
  const alertsCount = stockItems.filter(i => i.daysLeft <= 45).length;
  document.getElementById('badge-caducidad').textContent = alertsCount;

  const list = stockFilterMode === 'ALERTA'
    ? stockItems.filter(i => i.daysLeft <= 45)
    : stockItems;

  document.getElementById('stock-tbody').innerHTML = list.length === 0
    ? '<tr><td colspan="6" class="py-8 text-center text-stone-400 text-sm">No hay lotes registrados. Añade el primero arriba.</td></tr>'
    : list.map(item => {
      const urgent = item.daysLeft <= 20;
      const warn = item.daysLeft > 20 && item.daysLeft <= 45;
      return `
        <tr class="${urgent ? 'bg-rose-50/70' : warn ? 'bg-amber-50/60' : ''}">
          <td class="py-3 px-4 font-semibold text-stone-900">${escapeHTML(item.name)}</td>
          <td class="py-3 px-4 text-xs text-stone-600">${escapeHTML(item.location)}</td>
          <td class="py-3 px-4 text-center font-bold text-stone-800">${item.boxesCount} ${escapeHTML(item.unitLabel)}</td>
          <td class="py-3 px-4 font-mono text-xs">${escapeHTML(item.expiry)}</td>
          <td class="py-3 px-4">
            ${urgent
              ? `<span class="text-[11px] font-bold bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full">Caduca en ${item.daysLeft} días</span>`
              : warn
              ? `<span class="text-[11px] font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full">Vence en ${item.daysLeft} días</span>`
              : `<span class="text-[11px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">OK (${item.daysLeft} d)</span>`}
          </td>
          <td class="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
            <button type="button" onclick="consumeStockBox(${item.id})" class="text-xs font-bold px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300">
              -1 caja
            </button>
            <button type="button" onclick="promoteBeverage(${item.id})" class="text-xs font-semibold px-2.5 py-1 rounded-lg ${item.promoted ? 'bg-emerald-600 text-white' : 'bg-stone-200 hover:bg-stone-300 text-stone-800'}">
              ${item.promoted ? 'Prioridad Barra' : 'Priorizar'}
            </button>
          </td>
        </tr>
      `;
    }).join('');
}

async function promoteBeverage(id) {
  const item = stockItems.find(i => i.id === id);
  if (!item) return;

  const oldPromoted = item.promoted;
  item.promoted = !item.promoted;
  renderStockTable();

  const { error } = await db
    .from('bebidas')
    .update({ prioridad_barra: item.promoted })
    .eq('id', id);

  if (error) {
    item.promoted = oldPromoted;
    renderStockTable();
    showToast('Error actualizando prioridad: ' + error.message, true);
    return;
  }

  renderStockTable();
}

// ==================== SIMULADOR WHATSAPP (CON NOMBRE REAL Y LIMPIEZA) ====================
let waDraft = null;

function resetWaDraft() {
  waDraft = {
    name: '',
    phone: '',
    pax: 4,
    turno: currentTurno,
    time: currentTurno === 'Mediodía' ? '14:30' : '21:30',
    zone: 'La Casona',
    status: 'Confirmada',
    notes: 'Vía WhatsApp'
  };
}

function openWaSimulator() {
  document.getElementById('wa-modal').classList.remove('hidden');
  resetWaChat();
}

function closeWaSimulator() {
  resetWaDraft();
  document.getElementById('wa-modal').classList.add('hidden');
}

function addWaBubble(sender, text) {
  const body = document.getElementById('wa-chat-body');
  const align = sender === 'user' ? 'justify-end' : 'justify-start';
  const bg = sender === 'user' ? 'bg-[#DCF8C6] text-stone-900' : 'bg-white text-stone-800';
  const safeText = sender === 'user' ? escapeHTML(text) : text;
  body.innerHTML += `
    <div class="flex ${align}">
      <div class="${bg} px-3 py-2 rounded-xl shadow-xs max-w-[88%] text-xs leading-relaxed">${safeText}</div>
    </div>
  `;
  body.scrollTop = body.scrollHeight;
}

function setWaButtons(buttons) {
  document.getElementById('wa-buttons-area').innerHTML = buttons.map(b => {
    const style = b.primary
      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-700'
      : 'bg-white hover:bg-emerald-50 text-emerald-800 border-emerald-300';
    const zoneAttr = b.zone ? ` data-zone="${escapeHTML(b.zone)}"` : '';
    return `<button type="button"${zoneAttr} onclick="${b.action}" class="${style} border font-semibold text-xs px-3 py-1.5 rounded-full transition">${b.label}</button>`;
  }).join('');
}

function resetWaChat() {
  resetWaDraft();
  const persona = document.getElementById('wa-persona').value;
  document.getElementById('wa-chat-body').innerHTML = '';

  if (persona === 'nuevo') {
    waDraft.turno = 'Noche';
    waDraft.time = '21:30';
    addWaBubble('user', 'Hola, quiero reservar una mesa para esta noche.');
    setTimeout(() => {
      addWaBubble('bot', '¡Hola! Bienvenido a <strong>El Guerra</strong>. Para anotar la reserva, dime tu <strong>nombre y teléfono</strong>:');
      document.getElementById('wa-buttons-area').innerHTML = `
        <form onsubmit="waSubmitIdentity(event)" class="w-full flex gap-1.5">
          <input type="text" id="wa-input-name" required placeholder="Tu nombre" class="flex-1 border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white" />
          <input type="tel" id="wa-input-phone" required placeholder="Teléfono" class="w-28 border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs font-mono bg-white" />
          <button type="submit" class="bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs">Enviar</button>
        </form>
      `;
    }, 200);

  } else if (persona === 'habitual') {
    const habitual = customers[0] || { name: 'Carlos Ruiz', phone: '611222333', favZone: 'La Casona' };
    waDraft.name = habitual.name;
    waDraft.phone = habitual.phone;
    waDraft.pax = 6;
    waDraft.turno = 'Mediodía';
    waDraft.time = '14:30';
    waDraft.zone = habitual.favZone;
    waDraft.notes = 'Habitual · Vía WhatsApp';

    addWaBubble('user', 'Hola, buenas! Quería reservar para hoy al mediodía, somos 6.');
    setTimeout(() => {
      addWaBubble('bot', `¡Hola de nuevo, <strong>${escapeHTML(waDraft.name)}</strong>! Tu salón habitual es <strong>${escapeHTML(waDraft.zone)}</strong>. ¿Dónde prefieres sentarte hoy?`);
      setWaButtons([
        { label: `${waDraft.zone} (14:30)`, action: 'waSelectZoneFromBtn(this)', zone: waDraft.zone },
        { label: 'Cambiar a Terraza', action: 'waSelectZoneFromBtn(this)', zone: 'Terraza' }
      ]);
    }, 200);

  } else if (persona === 'grupo') {
    waDraft.name = 'Peña Granada';
    waDraft.phone = '655443322';
    waDraft.pax = 16;
    waDraft.turno = 'Mediodía';
    waDraft.time = '14:30';
    waDraft.zone = 'Salón Andalucía';
    waDraft.status = 'Pendiente grupo';
    waDraft.notes = 'Grupo grande desde bot WA';

    addWaBubble('user', 'Buenas tardes, somos un grupo de 16 personas para comer hoy.');
    setTimeout(() => {
      addWaBubble('bot', 'Al ser un grupo de <strong>16 personas</strong>, preparamos un montaje especial sujeto a revisión del encargado. ¿Qué salón preferís?');
      setWaButtons([
        { label: 'Salón Andalucía (14:30)', action: 'waSelectZoneFromBtn(this)', zone: 'Salón Andalucía' },
        { label: 'La Casona (14:30)', action: 'waSelectZoneFromBtn(this)', zone: 'La Casona' }
      ]);
    }, 200);

  } else if (persona === 'anti_no_show') {
    addWaBubble('bot', '📅 <strong>Recordatorio El Guerra:</strong> Hola, te recordamos tu reserva de hoy. Para evitar mesas vacías, por favor confírmanos si asistís:');
    setWaButtons([
      { label: '✅ Sí, asistimos', action: 'waSimulateAntiNoShow(true)' },
      { label: '❌ Cancelar mesa', action: 'waSimulateAntiNoShow(false)' }
    ]);

  } else if (persona === 'aviso_lluvia') {
    addWaBubble('bot', '🌧️ <strong>Aviso Meteorológico El Guerra:</strong> Hola, debido a la lluvia en Granada hemos cerrado las zonas exteriores y trasladado tu mesa a <strong>Salón Andalucía (Interior)</strong> manteniendo tu hora.');
    setWaButtons([
      { label: '👍 Perfecto, gracias', action: "addWaBubble('user', 'Perfecto, gracias por avisar tan rápido!')" }
    ]);
  }
}

function waSubmitIdentity(e) {
  e.preventDefault();
  const name = document.getElementById('wa-input-name').value.trim();
  const phone = document.getElementById('wa-input-phone').value.replace(/\s+/g, '');

  if (!isValidPhone(phone)) {
    showToast('Introduce un teléfono válido (9 a 15 dígitos)', true);
    return;
  }

  waDraft.name = name;
  waDraft.phone = phone;

  addWaBubble('user', `Soy ${escapeHTML(waDraft.name)} (${escapeHTML(waDraft.phone)}).`);
  setTimeout(() => {
    addWaBubble('bot', `Encantado, <strong>${escapeHTML(waDraft.name)}</strong>. ¿Para cuántas personas sería la mesa?`);
    setWaButtons([
      { label: '2 personas', action: 'waSelectPax(2)' },
      { label: '4 personas', action: 'waSelectPax(4)' },
      { label: '6 personas', action: 'waSelectPax(6)' }
    ]);
  }, 200);
}

function waSelectPax(pax) {
  waDraft.pax = pax;
  addWaBubble('user', `Somos ${pax} personas.`);
  setTimeout(() => {
    addWaBubble('bot', `Genial (${pax} pax). ¿A qué hora os viene mejor cenar?`);
    setWaButtons([
      { label: '21:00', action: "waSelectTime('21:00')" },
      { label: '21:30', action: "waSelectTime('21:30')" },
      { label: '22:00', action: "waSelectTime('22:00')" }
    ]);
  }, 200);
}

function waSelectTime(time) {
  waDraft.time = time;
  addWaBubble('user', `A las ${time}.`);
  setTimeout(() => {
    addWaBubble('bot', '¿Dónde preferís sentaros hoy?');
    setWaButtons([
      { label: 'La Casona (Interior)', action: 'waSelectZoneFromBtn(this)', zone: 'La Casona' },
      { label: 'Salón Andalucía', action: 'waSelectZoneFromBtn(this)', zone: 'Salón Andalucía' },
      { label: 'Terraza (Exterior)', action: 'waSelectZoneFromBtn(this)', zone: 'Terraza' }
    ]);
  }, 200);
}

function waSelectZoneFromBtn(btn) {
  const zone = btn?.dataset?.zone || 'La Casona';
  waSelectZone(zone);
}

function waSelectZone(zone) {
  waDraft.zone = zone;
  addWaBubble('user', `En ${escapeHTML(zone)}.`);

  setTimeout(() => {
    addWaBubble('bot', `
      <div class="border border-emerald-200 bg-emerald-50/70 rounded-lg p-2 space-y-1">
        <p class="font-bold text-emerald-950">📋 Resumen generado:</p>
        <p><strong>Cliente:</strong> ${escapeHTML(waDraft.name)} (${escapeHTML(waDraft.phone)})</p>
        <p><strong>Turno / Hora:</strong> ${escapeHTML(waDraft.turno)} · ${escapeHTML(waDraft.time)}</p>
        <p><strong>Comensales:</strong> ${waDraft.pax} pax</p>
        <p><strong>Salón:</strong> ${escapeHTML(waDraft.zone)}</p>
      </div>
      <p class="mt-1.5">Pulsa abajo para añadir esta reserva al cuadrante:</p>
    `);

    setWaButtons([
      { label: '✅ Añadir Reserva', action: 'waConfirmAndSaveDraft()', primary: true },
      { label: '🔄 Nueva simulación', action: 'resetWaChat()', primary: false }
    ]);
  }, 200);
}

async function waConfirmAndSaveDraft() {
  const fecha = document.getElementById('service-date').value;

  // Optimistic add
  const tempId = Date.now();
  const newBooking = {
    id: tempId,
    turno: waDraft.turno,
    time: normalizeTime(waDraft.time),
    name: waDraft.name,
    phone: waDraft.phone,
    pax: waDraft.pax,
    zone: waDraft.zone,
    status: waDraft.status,
    origin: 'WhatsApp',
    waConfirmed: waDraft.status === 'Confirmada',
    notes: waDraft.notes
  };
  bookings.push(newBooking);

  const { data, error } = await db.from('reservas').insert({
    tenant_id: TENANT_ID,
    fecha,
    turno: waDraft.turno,
    hora: waDraft.time,
    nombre: waDraft.name,
    telefono: waDraft.phone,
    personas: waDraft.pax,
    zona: waDraft.zone,
    estado: waDraft.status,
    origen: 'WhatsApp',
    confirmada_wa: waDraft.status === 'Confirmada',
    notas: waDraft.notes
  }).select('id').single();

  if (error) {
    bookings = bookings.filter(b => b.id !== tempId);
    renderBookings();
    renderZones();
    renderTimeline();
    renderShiftSummary();
    showToast('Error guardando reserva WhatsApp: ' + error.message, true);
    return;
  }

  const inserted = bookings.find(b => b.id === tempId);
  if (inserted) inserted.id = data.id;

  const savedName = waDraft.name;
  const savedTime = waDraft.time;
  const savedZone = waDraft.zone;
  const savedTurno = waDraft.turno;
  const savedStatus = waDraft.status;

  resetWaDraft();
  // Actualizar turno sin doble render: solo currentTurno + UI botones
  currentTurno = savedTurno;
  document.getElementById('list-turno-label').textContent = savedTurno;
  document.getElementById('btn-mediodia').className = savedTurno === 'Mediodía'
    ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
    : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  document.getElementById('btn-noche').className = savedTurno === 'Noche'
    ? 'px-3 py-1 rounded-md text-xs font-semibold bg-white shadow text-stone-900 transition'
    : 'px-3 py-1 rounded-md text-xs font-semibold text-stone-600 hover:text-stone-900 transition';
  document.getElementById('f-time').value = savedTurno === 'Mediodía' ? '14:30' : '21:30';

  renderBookings();
  renderZones();
  renderTimeline();
  renderShiftSummary();

  addWaBubble('bot', savedStatus === 'Confirmada'
    ? `✅ <strong>¡Reserva de ${escapeHTML(savedName)} añadida!</strong> Te esperamos a las <strong>${escapeHTML(savedTime)}</strong> en <strong>${escapeHTML(savedZone)}</strong>.`
    : `⏳ <strong>Solicitud de ${escapeHTML(savedName)} añadida como Pendiente de Grupo.</strong>`);

  setWaButtons([
    { label: '+ Generar otra reserva WA', action: 'resetWaChat()', primary: true }
  ]);

  showToast(`Reserva de ${savedName} añadida desde WhatsApp`);
}

async function waSimulateAntiNoShow(confirmed) {
  if (confirmed) {
    addWaBubble('user', '✅ Sí, asistimos');
    addWaBubble('bot', '¡Estupendo! Confirmación registrada en la simulación (sin modificar reservas reales de sala).');
  } else {
    addWaBubble('user', '❌ Cancelar mesa');
    addWaBubble('bot', 'Cancelación simulada en el chat (no se ha borrado ninguna reserva real del cuadrante).');
  }
  setWaButtons([{ label: '🔄 Probar otro mensaje', action: 'resetWaChat()', primary: false }]);
}

// ==================== IMPRESIÓN A4 ====================
function preparePrint() {
  document.getElementById('print-date').textContent = document.getElementById('service-date').value;
  document.getElementById('print-turno').textContent = currentTurno;

  const turnoList = bookings.filter(b => b.turno === currentTurno && b.status !== 'Cancelada');
  const totalPax = turnoList.reduce((acc, b) => acc + b.pax, 0);
  document.getElementById('print-total-pax').textContent = totalPax;

  document.getElementById('print-zones-container').innerHTML = ZONES_CONFIG.map(z => {
    const zList = turnoList.filter(b => b.zone === z.name).sort((a, b) => a.time.localeCompare(b.time));
    const zPax = zList.reduce((acc, b) => acc + b.pax, 0);

    return `
      <div class="zone-print-block border border-black rounded p-3">
        <div class="flex justify-between items-center border-b border-black pb-1.5 mb-2">
          <h2 class="font-black text-base uppercase">${escapeHTML(z.name)} (${escapeHTML(z.env)})</h2>
          <span class="font-bold text-sm">${zList.length} reservas · ${zPax} personas</span>
        </div>
        ${zList.length === 0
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
                ${zList.map(r => `
                  <tr>
                    <td class="py-2 pr-2"><div class="border border-black h-5 w-12"></div></td>
                    <td class="py-2 font-bold">${escapeHTML(r.time)}</td>
                    <td class="py-2 font-semibold">${escapeHTML(r.name)}</td>
                    <td class="py-2 text-center font-bold">${r.pax}</td>
                    <td class="py-2 font-mono">${escapeHTML(r.phone)}</td>
                    <td class="py-2">${escapeHTML(r.notes || '')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>`}
      </div>
    `;
  }).join('');

  setTimeout(() => window.print(), 150);
}

// ==================== AJUSTES SUPERADMIN: USUARIOS, TEMA, CLAVE, AFOROS Y CSV ====================
async function loadAdminUsers() {
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;

  const { data, error } = await db
    .from('perfiles')
    .select('id, email, rol, tenant_id, debe_cambiar_password, created_at')
    .order('created_at');

  if (error) {
    tbody.innerHTML = `<tr><td colspan="4" class="py-4 px-4 text-xs text-rose-600">No se pudieron cargar los usuarios: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  if (!data || data.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-4 px-4 text-xs text-stone-400">No hay perfiles registrados.</td></tr>';
    return;
  }

  tbody.innerHTML = data.map(u => `
    <tr class="hover:bg-stone-50">
      <td class="py-3 px-4 font-medium text-stone-900">${escapeHTML(u.email)}</td>
      <td class="py-3 px-4 font-mono text-xs text-stone-500">${escapeHTML(u.tenant_id)}</td>
      <td class="py-3 px-4">
        <span class="text-xs font-bold px-2 py-0.5 rounded-full ${u.rol === 'superadmin' ? 'bg-amber-100 text-amber-900' : 'bg-stone-100 text-stone-700'}">
          ${escapeHTML(String(u.rol || 'sala').toUpperCase())}
        </span>
      </td>
      <td class="py-3 px-4 text-right text-xs text-stone-500">
        ${u.debe_cambiar_password
          ? '<span class="text-amber-700 font-semibold">Pendiente cambio clave</span>'
          : '<span class="text-emerald-700 font-semibold">Clave activa</span>'}
      </td>
    </tr>
  `).join('');
}

function updateThemeButtons(isDark) {
  const adminBtn = document.getElementById('btn-theme-toggle');
  if (adminBtn) {
    adminBtn.textContent = isDark ? '☀️ Cambiar a Modo Claro' : '🌙 Activar Modo Oscuro';
  }
  const headerBtn = document.getElementById('btn-header-theme');
  if (headerBtn) {
    headerBtn.textContent = isDark ? '☀️' : '🌙';
  }
}

function applySavedTheme() {
  const isDark = localStorage.getItem('elguerra_dark_mode') === 'true';
  document.body.classList.toggle('dark-mode', isDark);
  updateThemeButtons(isDark);
}

function toggleDarkMode() {
  const isDark = !document.body.classList.contains('dark-mode');
  document.body.classList.toggle('dark-mode', isDark);
  localStorage.setItem('elguerra_dark_mode', isDark);
  updateThemeButtons(isDark);
  showToast(isDark ? 'Modo oscuro activado' : 'Modo claro activado');
}

async function handleAdminPasswordUpdate(e) {
  e.preventDefault();
  const input = document.getElementById('admin-new-pass');
  const newPassword = input.value;

  const { error } = await db.auth.updateUser({ password: newPassword });
  if (error) {
    showToast('Error al cambiar contraseña: ' + error.message, true);
    return;
  }

  input.value = '';
  showToast('Contraseña actualizada con éxito');
}

function renderAdminZones() {
  const grid = document.getElementById('admin-zones-grid');
  if (!grid) return;

  grid.innerHTML = ZONES_CONFIG.map(z => `
    <div class="border border-stone-200 rounded-xl p-3 bg-stone-50 space-y-2">
      <div class="flex items-center justify-between">
        <strong class="text-sm text-stone-900">${escapeHTML(z.name)}</strong>
        <span class="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${z.env === 'Exterior' ? 'bg-sky-100 text-sky-800' : 'bg-stone-200 text-stone-700'}">${escapeHTML(z.env)}</span>
      </div>
      <div class="flex items-center gap-2">
        <input type="number" id="cap-zone-${z.id}" value="${z.capacity}" min="1" max="2000" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white" />
        <button type="button" data-zone-id="${z.id}" data-zone-name="${escapeHTML(z.name)}" onclick="saveZoneCapacity(Number(this.dataset.zoneId), this.dataset.zoneName)" class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg whitespace-nowrap">
          Guardar
        </button>
      </div>
    </div>
  `).join('');
}

async function saveZoneCapacity(zoneId, zoneName) {
  const newCap = parseInt(document.getElementById(`cap-zone-${zoneId}`).value, 10);
  if (!newCap || newCap < 1) return;

  const zone = ZONES_CONFIG.find(z => z.id === zoneId);
  if (!zone) return;
  const oldCap = zone.capacity;
  zone.capacity = newCap;
  renderZones();
  renderAdminZones();

  const { error } = await db
    .from('zonas')
    .update({ aforo_orientativo: newCap })
    .eq('id', zoneId);

  if (error) {
    zone.capacity = oldCap;
    renderZones();
    renderAdminZones();
    showToast('Error guardando aforo: ' + error.message, true);
    return;
  }

  renderZones();
  renderAdminZones();
  showToast(`Aforo de ${zoneName} actualizado a ${newCap} pax`);
}

function downloadCSV(filename, rows) {
  const csvContent = '\uFEFF' + rows.map(r => r.map(v => sanitizeCSVCell(v)).join(';')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function exportClientesCSV() {
  if (customers.length === 0) {
    showToast('No hay clientes para exportar', true);
    return;
  }
  const rows = [
    ['Nombre', 'Teléfono', 'Visitas', 'Salón Favorito', 'Notas'],
    ...customers.map(c => [c.name, c.phone, c.visits, c.favZone, c.notes])
  ];
  downloadCSV(`clientes_el_guerra_${getLocalDateString()}.csv`, rows);
  showToast('Fichero de clientes descargado');
}

function exportReservasCSV() {
  const fecha = document.getElementById('service-date').value;
  if (bookings.length === 0) {
    showToast('No hay reservas en esta fecha para exportar', true);
    return;
  }
  const rows = [
    ['Fecha', 'Turno', 'Hora', 'Cliente', 'Teléfono', 'Comensales', 'Salón', 'Estado', 'Origen', 'Notas'],
    ...bookings.map(b => [fecha, b.turno, b.time, b.name, b.phone, b.pax, b.zone, b.status, b.origin, b.notes])
  ];
  downloadCSV(`reservas_el_guerra_${fecha}.csv`, rows);
  showToast('Cuadrante de reservas descargado');
}

// ==================== UTILIDADES ====================
function showToast(msg, isError = false) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.style.backgroundColor = isError ? '#be123c' : '#1c1917';
  t.style.color = '#ffffff';
  t.classList.remove('opacity-0');
  setTimeout(() => t.classList.add('opacity-0'), 3500);
}