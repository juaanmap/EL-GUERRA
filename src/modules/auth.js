// src/modules/auth.js
import { createClient } from '@supabase/supabase-js';
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { stockStore } from '../stores/StockStore.js';
import { waitlistStore } from '../stores/WaitlistStore.js';
import { showToast, syncZoneSelects, createRateLimiter } from '../utils/dom.js';
import { getLocalDateString, normalizeTime, calculateDaysLeft } from '../utils/date.js';
import { TENANT_ID } from '../config.js';

const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.ELGUERRA_CONFIG;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const rateLimiter = createRateLimiter();
let realtimeChannel = null;
let currentUserRole = 'sala';
let currentUserEmail = '';
let isSessionActive = false;

export function getDB() { return db; }
export function getCurrentUserRole() { return currentUserRole; }
export function getCurrentUserEmail() { return currentUserEmail; }

function clearLocalSessionState() {
  if (!isSessionActive && !realtimeChannel) return;
  isSessionActive = false;

  if (realtimeChannel) {
    db.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  zoneStore.setZones([
    { id: 1, name: 'La Casona', env: 'Interior', capacity: 130, active: true },
    { id: 2, name: 'Salón Andalucía', env: 'Interior', capacity: 400, active: true },
    { id: 3, name: 'Terraza', env: 'Exterior', capacity: 60, active: true },
    { id: 4, name: 'Los Toneles', env: 'Exterior', capacity: 35, active: true }
  ]);
  bookingStore.setBookings([]);
  customerStore.setCustomers([]);
  stockStore.setItems([]);
  waitlistStore.setItems([]);
  currentUserRole = 'sala';
  currentUserEmail = '';

  document.getElementById('tab-admin')?.classList.add('hidden');
  document.getElementById('btn-wa-simulator')?.classList.add('hidden');
  document.getElementById('auth-screen')?.classList.remove('hidden');
  document.getElementById('force-password-modal')?.classList.add('hidden');

  const passInput = document.getElementById('login-password');
  if (passInput) passInput.value = '';
}

export async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');

  const rl = rateLimiter.checkRateLimit(email);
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
    rateLimiter.recordFailedAttempt(email);
    errEl.textContent = 'Credenciales incorrectas o usuario no autorizado.';
    errEl.classList.remove('hidden');
    return;
  }

  rateLimiter.clearRateLimit(email);
  await unlockApp();
}

export async function handleLogout() {
  clearLocalSessionState();
  await db.auth.signOut();
}

async function unlockApp() {
  const { data: { user } } = await db.auth.getUser();
  if (!user) return;

  isSessionActive = true;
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
  document.getElementById('auth-screen')?.classList.add('hidden');

  if (perfil?.debe_cambiar_password) {
    document.getElementById('force-password-modal')?.classList.remove('hidden');
    return;
  }

  await initializePanelData();
}

export async function handleForcePasswordChange(e) {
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

  document.getElementById('force-password-modal')?.classList.add('hidden');
  showToast('Contraseña actualizada correctamente');
  await initializePanelData();
}

async function initializePanelData() {
  const isSuperadmin = currentUserRole === 'superadmin';
  document.getElementById('tab-admin')?.classList.toggle('hidden', !isSuperadmin);
  document.getElementById('btn-wa-simulator')?.classList.toggle('hidden', !isSuperadmin);

  const badge = document.getElementById('admin-user-badge');
  if (badge) {
    badge.textContent = `${currentUserEmail} · ROL: ${currentUserRole.toUpperCase()}`;
  }

  await loadInitialData();
  subscribeRealtime();
}

function mapBookings(rows) {
  return (rows || []).map(r => ({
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
}

function mapCustomers(rows) {
  return (rows || []).map(c => ({
    id: c.id,
    phone: c.telefono || '',
    name: c.nombre || 'Sin nombre',
    visits: c.visitas || 1,
    favZone: c.zona_favorita || 'La Casona',
    notes: c.notas || ''
  }));
}

export async function reloadBookingsAndCustomers() {
  const selectedDate = document.getElementById('service-date')?.value || getLocalDateString();

  const [resReservas, resClientes] = await Promise.all([
    db.from('reservas').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    db.from('clientes').select('*').eq('tenant_id', TENANT_ID).order('visitas', { ascending: false })
  ]);

  if (resReservas.error || resClientes.error) {
    showToast('Error actualizando reservas: ' + (resReservas.error || resClientes.error).message, true);
    return;
  }

  bookingStore.setBookings(mapBookings(resReservas.data));
  customerStore.setCustomers(mapCustomers(resClientes.data));
}

export async function loadInitialData() {
  const selectedDate = document.getElementById('service-date')?.value || getLocalDateString();

  const [resZonas, resCierres, resClientes, resReservas, resEspera, resBebidas] = await Promise.all([
    db.from('zonas').select('*').eq('tenant_id', TENANT_ID).order('id'),
    db.from('cierres_zona').select('zona_nombre, cerrada').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    db.from('clientes').select('*').eq('tenant_id', TENANT_ID).order('visitas', { ascending: false }),
    db.from('reservas').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    db.from('lista_espera').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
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
      return {
        id: z.id,
        name: z.nombre,
        env: z.ambiente,
        capacity: z.aforo_orientativo,
        active: !closedToday
      };
    });
  } else {
    zones = zoneStore.state.zones;
  }
  zoneStore.setZones(zones);
  syncZoneSelects(zones);

  customerStore.setCustomers(mapCustomers(resClientes.data));
  bookingStore.setBookings(mapBookings(resReservas.data));

  const waitlist = (resEspera.data || []).map(w => ({
    id: w.id,
    turno: w.turno,
    time: normalizeTime(w.hora),
    name: w.nombre || 'Cliente sin nombre',
    phone: w.telefono || '',
    pax: w.personas,
    zone: w.zona,
    notes: w.notas || ''
  }));
  waitlistStore.setItems(waitlist);

  const stockItems = (resBebidas.data || []).map(item => ({
    id: item.id,
    name: item.nombre,
    location: item.ubicacion,
    boxesCount: item.cajas,
    unitLabel: item.unidad || 'cajas',
    expiry: item.caducidad,
    daysLeft: calculateDaysLeft(item.caducidad),
    promoted: item.prioridad_barra
  }));
  stockStore.setItems(stockItems);

  document.dispatchEvent(new CustomEvent('stores:updated'));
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
      { event: '*', schema: 'public', table: 'reservas', filter: `tenant_id=eq.${TENANT_ID}` },
      async () => {
        await reloadBookingsAndCustomers();
      }
    )
    .subscribe();
}

export async function initAuth() {
  document.getElementById('login-form')?.addEventListener('submit', handleLogin);
  document.getElementById('force-password-form')?.addEventListener('submit', handleForcePasswordChange);
  document.getElementById('btn-logout')?.addEventListener('click', handleLogout);

  const dateInput = document.getElementById('service-date');
  if (dateInput) {
    dateInput.value = getLocalDateString();
    dateInput.addEventListener('change', async () => {
      await loadInitialData();
    });
  }

  const stExpiry = document.getElementById('st-expiry');
  if (stExpiry) stExpiry.value = getLocalDateString(30);

  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      clearLocalSessionState();
    }
  });

  try {
    const { data: { session }, error: sessionError } = await db.auth.getSession();
    if (sessionError) {
      console.warn('Session check failed:', sessionError.message);
    } else if (session) {
      await unlockApp();
    }
  } catch (e) {
    console.warn('Auth initialization error:', e.message);
  }
}