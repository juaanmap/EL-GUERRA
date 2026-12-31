// src/modules/app/auth.js
import { rowToPrep } from '../../utils/preparation.js';
import { createClient } from '@supabase/supabase-js';
import { zoneStore } from '../../stores/ZoneStore.js';
import { bookingStore } from '../../stores/BookingStore.js';
import { customerStore } from '../../stores/CustomerStore.js';
import { stockStore } from '../../stores/StockStore.js';
import { waitlistStore } from '../../stores/WaitlistStore.js';
import { loadStockData, setSnapshotUser, showStockData, syncPendingOps } from '../stock/stockApi.js';
import { getPendingOps, setQueueUser } from '../stock/offlineQueue.js';
import { initConnection, isDisconnected, setConnection } from './connection.js';
import { clearSnapshot, isNetworkError, readSnapshot } from '../../utils/offlineStorage.js';
import { showToast, showError, syncZoneSelects, createRateLimiter } from '../../utils/dom.js';
import { getLocalDateString, normalizeTime } from '../../utils/date.js';
import { icon } from '../../utils/icons.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, TENANT_ID } from '../../config.js';

const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const rateLimiter = createRateLimiter();
let realtimeChannel = null;
let currentUserRole = 'sala';
let currentUserEmail = '';
let isSessionActive = false;
let isSessionVerified = false; // false mientras solo se ven los últimos datos guardados
let isResyncing = false;

const reloadTimers = { reservas: null, espera: null, zonas: null, stock: null };

export function getDB() { return db; }
export function getCurrentUserRole() { return currentUserRole; }
export function getCurrentUserEmail() { return currentUserEmail; }

// ==================== AVISO SONORO DISCRETO (WEB AUDIO) ====================
function isSoundEnabled() {
  return localStorage.getItem('elguerra_sound_enabled') !== 'false';
}

function updateSoundButtonUI() {
  const btn = document.getElementById('btn-sound-toggle');
  if (!btn) return;
  const enabled = isSoundEnabled();
  btn.innerHTML = icon(enabled ? 'bell' : 'bellOff', 'w-4 h-4');
  btn.classList.toggle('opacity-55', !enabled);
  btn.title = enabled
    ? 'Aviso sonoro activado (clic para silenciar)'
    : 'Aviso sonoro silenciado (clic para activar)';
}

export function playNotificationChime() {
  if (!isSoundEnabled()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Bloqueado si aún no hubo interacción previa
  }
}

function toggleSoundPreference() {
  const next = !isSoundEnabled();
  localStorage.setItem('elguerra_sound_enabled', String(next));
  updateSoundButtonUI();
  if (next) playNotificationChime();
  showToast(next ? 'Aviso sonoro activado' : 'Aviso sonoro silenciado');
}

// ==================== PILOTO DE CONEXIÓN EN DIRECTO ====================
function setRealtimeIndicator(state) {
  const dot = document.getElementById('realtime-dot');
  const label = document.getElementById('realtime-label');
  if (!dot || !label) return;

  if (!navigator.onLine || state === 'OFFLINE') {
    dot.className = 'w-2 h-2 rounded-full bg-[var(--eg-danger)]';
    label.textContent = 'Sin conexión';
    return;
  }

  if (state === 'SUBSCRIBED') {
    dot.className = 'w-2 h-2 rounded-full bg-[var(--eg-olive)] animate-pulse';
    label.textContent = 'En directo';
  } else if (state === 'CONNECTING') {
    dot.className = 'w-2 h-2 rounded-full bg-[var(--eg-ochre)]';
    label.textContent = 'Conectando...';
  } else {
    dot.className = 'w-2 h-2 rounded-full bg-[var(--eg-danger)]';
    label.textContent = 'Reconectando...';
  }
}

function clearLocalSessionState() {
  if (!isSessionActive && !realtimeChannel) return;
  isSessionActive = false;
  isSessionVerified = false;
  clearSnapshot(); // los apuntes sin enviar se conservan: salen cuando vuelva a entrar su usuario
  setSnapshotUser(null);

  Object.keys(reloadTimers).forEach(k => {
    if (reloadTimers[k]) {
      clearTimeout(reloadTimers[k]);
      reloadTimers[k] = null;
    }
  });

  if (realtimeChannel) {
    db.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  setRealtimeIndicator('CONNECTING');

  zoneStore.setZones([
    { id: 1, name: 'La Casona', env: 'Interior', capacity: 130, active: true },
    { id: 2, name: 'Salón Andalucía', env: 'Interior', capacity: 400, active: true },
    { id: 3, name: 'Terraza', env: 'Exterior', capacity: 60, active: true },
    { id: 4, name: 'Los Toneles', env: 'Exterior', capacity: 35, active: true }
  ]);
  bookingStore.setBookings([]);
  customerStore.setCustomers([]);
  stockStore.reset();
  waitlistStore.setItems([]);
  currentUserRole = 'sala';
  currentUserEmail = '';

  document.getElementById('tab-admin')?.classList.add('hidden');
  document.getElementById('mobile-tab-admin')?.classList.add('hidden');
  document.getElementById('btn-wa-simulator')?.classList.add('hidden');
  document.getElementById('auth-screen')?.classList.remove('hidden');
  document.getElementById('force-password-modal')?.classList.add('hidden');
  setQueueUser('');
  document.dispatchEvent(new CustomEvent('session:closed'));
  setConnection({ failing: false, stockSavedAt: null, bookings: 'loading' });

  const passInput = document.getElementById('login-password');
  if (passInput) passInput.value = '';
}

async function handleLogin(e) {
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
    const isNetworkOrServer = !error.status || error.status >= 500;
    if (isNetworkOrServer) {
      errEl.textContent = 'No hay conexión con el servidor. Revisa la cobertura y vuelve a intentarlo.';
    } else if (error.status === 429) {
      errEl.textContent = 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.';
    } else {
      rateLimiter.recordFailedAttempt(email);
      errEl.textContent = 'Credenciales incorrectas o usuario no autorizado.';
    }
    errEl.classList.remove('hidden');
    return;
  }

  rateLimiter.clearRateLimit(email);
  await unlockApp();
}

async function handleLogout() {
  if (getPendingOps().length > 0) await syncPendingOps();
  const pending = getPendingOps().length;
  if (pending > 0 && !window.confirm(
    `Apuntes sin enviar en este móvil: ${pending}. Se enviarán cuando vuelvas a entrar con tu usuario. ¿Salir igualmente?`
  )) return;
  clearLocalSessionState();
  const { error } = await db.auth.signOut();
  if (error) await db.auth.signOut({ scope: 'local' }); // sin red: al menos cerrar en este móvil
}

/** Sesión guardada en este móvil por Supabase, sin comprobar todavía con el servidor. */
function getStoredUserId() {
  try {
    const key = Object.keys(localStorage).find(k => /^sb-.*-auth-token$/.test(k));
    return key ? JSON.parse(localStorage.getItem(key))?.user?.id || '' : '';
  } catch {
    return '';
  }
}

/** Abre al momento con el último stock guardado, haya red o no; luego se comprueba la sesión. */
function openWithLastData() {
  const snap = readSnapshot();
  if (!snap) return;
  if (snap.user.id !== getStoredUserId()) {
    clearSnapshot();
    return;
  }
  isSessionActive = true;
  currentUserEmail = snap.user.email;
  currentUserRole = snap.user.role;
  document.getElementById('auth-screen')?.classList.add('hidden');
  setQueueUser(snap.user.id);
  setSnapshotUser({ id: snap.user.id, email: snap.user.email });
  applyRoleToPanel();
  showStockData(snap.user.role, snap.stock);
  setConnection({ stockSavedAt: snap.savedAt });
  setRealtimeIndicator(navigator.onLine ? 'CONNECTING' : 'OFFLINE');
}

/** Vuelve a ponerse al día: al recuperar la red, al pulsar Reintentar o cada 20 s si algo falló. */
async function resync() {
  if (!isSessionActive || isResyncing) return;
  isResyncing = true;
  try {
    if (!isSessionVerified) await unlockApp();
    else {
      await loadInitialData();
      if (!isDisconnected()) subscribeRealtime();
    }
  } finally {
    isResyncing = false;
  }
}

async function unlockApp() {
  const { data, error: userError } = await db.auth.getUser();
  const user = data?.user;
  if (!user) {
    if (userError && isNetworkError(userError)) {
      setConnection({ failing: true });
      if (!isSessionActive) showToast('No hay conexión con el servidor. Prueba en un momento', true);
    } else clearLocalSessionState();
    return;
  }

  const { data: perfil, error } = await db
    .from('perfiles')
    .select('rol, debe_cambiar_password')
    .eq('id', user.id)
    .maybeSingle();

  if (error && isSessionActive && isNetworkError(error)) {
    setConnection({ failing: true });
    return; // se sigue con los últimos datos y su rol
  }
  if (error) showError('Error cargando perfil', error, 'auth');

  const role = perfil?.rol || 'sala';
  if (isSessionActive && role !== currentUserRole) {
    clearSnapshot(); // le han cambiado los permisos: fuera lo que se veía antes
    stockStore.reset();
  }
  isSessionActive = true;
  isSessionVerified = true;
  currentUserEmail = user.email || '';
  currentUserRole = role;
  setQueueUser(user.id);
  setSnapshotUser({ id: user.id, email: currentUserEmail });
  document.getElementById('auth-screen')?.classList.add('hidden');

  if (perfil?.debe_cambiar_password) {
    document.getElementById('force-password-modal')?.classList.remove('hidden');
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

  document.getElementById('force-password-modal')?.classList.add('hidden');
  showToast('Contraseña actualizada correctamente');
  await initializePanelData();
}

function applyRoleToPanel() {
  const isSuperadmin = currentUserRole === 'superadmin';
  document.getElementById('tab-admin')?.classList.toggle('hidden', !isSuperadmin);
  document.getElementById('mobile-tab-admin')?.classList.toggle('hidden', !isSuperadmin);
  document.getElementById('btn-wa-simulator')?.classList.toggle('hidden', !isSuperadmin);

  const badge = document.getElementById('admin-user-badge');
  if (badge) badge.textContent = `${currentUserEmail} · ROL: ${currentUserRole.toUpperCase()}`;
}

async function initializePanelData() {
  applyRoleToPanel();
  await loadInitialData();
  subscribeRealtime();
}

export function mapBookings(rows) {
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
    notes: r.notas || '',
    ...rowToPrep(r)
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

function mapWaitlist(rows) {
  return (rows || []).map(w => ({
    id: w.id,
    turno: w.turno,
    time: normalizeTime(w.hora),
    name: w.nombre || 'Cliente sin nombre',
    phone: w.telefono || '',
    pax: w.personas,
    zone: w.zona,
    notes: w.notas || ''
  }));
}

function mapZones(zonesData, closuresData) {
  const closuresMap = new Map();
  (closuresData || []).forEach(c => closuresMap.set(c.zona_nombre, c.cerrada));

  if (zonesData && zonesData.length > 0) {
    return zonesData.map(z => {
      const closedToday = closuresMap.has(z.nombre) ? closuresMap.get(z.nombre) : !z.activa;
      return {
        id: z.id,
        name: z.nombre,
        env: z.ambiente,
        capacity: z.aforo_orientativo,
        base: z.activa, // cómo está si nadie ha dicho nada de ese día
        active: !closedToday
      };
    });
  }
  return zoneStore.state.zones;
}

// Supabase limita las filas por consulta: se piden por tandas hasta tener el fichero completo
async function fetchAllCustomers() {
  const PAGE = 1000;
  const byId = new Map();
  let offset = 0;
  let total = Infinity;

  while (offset < total) {
    const { data, count, error } = await db
      .from('clientes')
      .select('*', offset === 0 ? { count: 'exact' } : {})
      .eq('tenant_id', TENANT_ID)
      .order('visitas', { ascending: false })
      .order('id')
      .range(offset, offset + PAGE - 1);

    if (error) return { data: null, error };
    if (offset === 0) total = count ?? data.length;
    if (data.length === 0) break;
    data.forEach(c => byId.set(c.id, c));
    offset += data.length;
  }
  return { data: [...byId.values()], error: null };
}

const getSelectedDate = () => document.getElementById('service-date')?.value || getLocalDateString();
/** Lo que llega tarde de un día que ya no está elegido no se pinta: mezclaría reservas de dos fechas. */
const isStale = (date) => date !== getSelectedDate();

async function reloadBookingsOnly() {
  const selectedDate = getSelectedDate();
  const { data, error } = await db
    .from('reservas')
    .select('*')
    .eq('tenant_id', TENANT_ID)
    .eq('fecha', selectedDate);

  if (isStale(selectedDate)) return;
  if (error) {
    if (isNetworkError(error)) setConnection({ failing: true });
    else showError('Error actualizando reservas', error, 'auth');
    return;
  }
  bookingStore.setBookings(mapBookings(data));
}

async function reloadWaitlistOnly() {
  const selectedDate = getSelectedDate();
  const { data, error } = await db
    .from('lista_espera')
    .select('*')
    .eq('tenant_id', TENANT_ID)
    .eq('fecha', selectedDate);

  if (isStale(selectedDate)) return;
  if (error) {
    if (isNetworkError(error)) setConnection({ failing: true });
    else showError('Error actualizando lista de espera', error, 'auth');
    return;
  }
  waitlistStore.setItems(mapWaitlist(data));
}

async function reloadZonesAndClosuresOnly() {
  const selectedDate = getSelectedDate();
  const [resZonas, resCierres] = await Promise.all([
    db.from('zonas').select('*').eq('tenant_id', TENANT_ID).order('id'),
    db.from('cierres_zona').select('zona_nombre, cerrada').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate)
  ]);

  if (isStale(selectedDate) || resZonas.error || resCierres.error) return;
  const zones = mapZones(resZonas.data, resCierres.data);
  zoneStore.setZones(zones);
  syncZoneSelects(zones);
}

function scheduleReload(key, fn) {
  if (reloadTimers[key]) clearTimeout(reloadTimers[key]);
  reloadTimers[key] = setTimeout(() => {
    reloadTimers[key] = null;
    fn();
  }, 250);
}

export async function reloadBookingsAndCustomers() {
  const selectedDate = getSelectedDate();

  const [resReservas, resClientes] = await Promise.all([
    db.from('reservas').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    fetchAllCustomers()
  ]);

  if (isStale(selectedDate)) return;
  if (resReservas.error || resClientes.error) {
    showError('Error actualizando reservas', (resReservas.error || resClientes.error), 'auth');
    return;
  }

  bookingStore.setBookings(mapBookings(resReservas.data));
  customerStore.setCustomers(mapCustomers(resClientes.data));
}

async function loadInitialData() {
  const selectedDate = getSelectedDate();

  const [resZonas, resCierres, resClientes, resReservas, resEspera] = await Promise.all([
    db.from('zonas').select('*').eq('tenant_id', TENANT_ID).order('id'),
    db.from('cierres_zona').select('zona_nombre, cerrada').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    fetchAllCustomers(),
    db.from('reservas').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
    db.from('lista_espera').select('*').eq('tenant_id', TENANT_ID).eq('fecha', selectedDate),
  ]);

  if (isStale(selectedDate)) return;
  const firstError = resZonas.error || resCierres.error || resClientes.error || resReservas.error || resEspera.error;
  if (firstError && isNetworkError(firstError)) {
    setConnection({ failing: true });
    stockStore.setLoading(false);
    return;
  }
  if (firstError) {
    setConnection({ bookings: 'failed' });
    showError('Error cargando datos', firstError, 'auth');
    return;
  }

  const zones = mapZones(resZonas.data, resCierres.data);
  zoneStore.setZones(zones);
  syncZoneSelects(zones);

  customerStore.setCustomers(mapCustomers(resClientes.data));
  setConnection({ bookings: 'ready' });
  bookingStore.setBookings(mapBookings(resReservas.data));
  waitlistStore.setItems(mapWaitlist(resEspera.data));

  await loadStockData(db, currentUserRole);

  document.dispatchEvent(new CustomEvent('stores:updated'));
}

function subscribeRealtime() {
  if (realtimeChannel) {
    db.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  setRealtimeIndicator('CONNECTING');

  const reloadStock = () => scheduleReload('stock', () => loadStockData(db, currentUserRole));

  realtimeChannel = db
    .channel(`panel-${TENANT_ID}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'reservas', filter: `tenant_id=eq.${TENANT_ID}` },
      (payload) => {
        if (payload.eventType === 'INSERT' && ['WhatsApp', 'Voz IA'].includes(payload.new?.origen)) {
          playNotificationChime();
          const r = payload.new;
          const viewedDate = document.getElementById('service-date')?.value;
          const dateTag = r.fecha && r.fecha !== viewedDate ? ` (${r.fecha})` : '';
          const channelLabel = r.origen === 'Voz IA' ? 'Llamada IA' : 'WhatsApp';
          showToast(`Nueva reserva ${channelLabel}${dateTag}: ${r.nombre} · ${r.personas} pax (${r.zona})`);
          scheduleReload('reservas', reloadBookingsAndCustomers);
        } else {
          scheduleReload('reservas', reloadBookingsOnly);
        }
        reloadStock(); // Actualiza previsión semanal automáticamente
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'lista_espera', filter: `tenant_id=eq.${TENANT_ID}` },
      (payload) => {
        if (payload.eventType === 'INSERT' && String(payload.new?.notas || '').startsWith('Voz IA')) {
          playNotificationChime();
          const w = payload.new;
          const viewedDate = document.getElementById('service-date')?.value;
          const dateTag = w.fecha && w.fecha !== viewedDate ? ` (${w.fecha})` : '';
          showToast(`Lista de espera (Llamada IA)${dateTag}: ${w.nombre} · ${w.personas} pax (${w.zona})`);
        }
        scheduleReload('espera', reloadWaitlistOnly);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'cierres_zona', filter: `tenant_id=eq.${TENANT_ID}` },
      () => scheduleReload('zonas', reloadZonesAndClosuresOnly)
    )
    // Los borrados no llevan tenant_id: con filtro no llegan
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'cierres_zona' }, () => scheduleReload('zonas', reloadZonesAndClosuresOnly))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bebidas_camara_lotes', filter: `tenant_id=eq.${TENANT_ID}` }, reloadStock)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bebidas_frigo_stock', filter: `tenant_id=eq.${TENANT_ID}` }, reloadStock)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bebidas_pedidos', filter: `tenant_id=eq.${TENANT_ID}` }, reloadStock)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bebidas_productos', filter: `tenant_id=eq.${TENANT_ID}` }, reloadStock)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bebidas_movimientos', filter: `tenant_id=eq.${TENANT_ID}` }, reloadStock)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'eventos_semana', filter: `tenant_id=eq.${TENANT_ID}` }, reloadStock)
    .subscribe((status) => setRealtimeIndicator(status));
}

export async function initAuth() {
  document.getElementById('login-form')?.addEventListener('submit', handleLogin);
  document.getElementById('force-password-form')?.addEventListener('submit', handleForcePasswordChange);
  document.getElementById('btn-logout')?.addEventListener('click', handleLogout);

  updateSoundButtonUI();
  document.getElementById('btn-sound-toggle')?.addEventListener('click', toggleSoundPreference);

  window.addEventListener('offline', () => setRealtimeIndicator('OFFLINE'));
  window.addEventListener('online', () => {
    resync();
  });
  initConnection({ onRetry: resync });
  setInterval(() => {
    const needed = isDisconnected() || getPendingOps().length > 0;
    if (needed && navigator.onLine && document.visibilityState === 'visible') resync();
  }, 20_000);

  // Resync automático al sacar el móvil del bolsillo
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isSessionActive && navigator.onLine) {
      if (!isSessionVerified) {
        resync();
        return;
      }
      loadStockData(db, currentUserRole);
      reloadBookingsOnly();
      reloadWaitlistOnly();
      reloadZonesAndClosuresOnly();
    }
  });

  const dateInput = document.getElementById('service-date');
  if (dateInput) {
    if (!dateInput.value) dateInput.value = getLocalDateString(); // normalmente ya la ha puesto serviceClock
    dateInput.addEventListener('change', () => {
      // Sin red no pueden quedarse en pantalla las reservas de otro día
      bookingStore.setBookings([]);
      waitlistStore.setItems([]);
      setConnection({ bookings: 'loading' });
      scheduleReload('fecha', loadInitialData); // con la flecha se pasan varios días seguidos: solo se carga el último
    });
  }

  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') clearLocalSessionState();
  });

  openWithLastData();
  try {
    const { data: { session }, error: sessionError } = await db.auth.getSession();
    if (sessionError) {
      console.warn('Session check failed:', sessionError.message);
      if (isNetworkError(sessionError)) setConnection({ failing: true });
      else clearLocalSessionState();
    } else if (session) await unlockApp();
    else clearLocalSessionState();
  } catch (e) {
    console.warn('Auth initialization error:', e.message);
  }
}