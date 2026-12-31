// src/modules/direccion/notificaciones.js — Avisos en el móvil de Dirección aunque la app esté cerrada (función "avisos")
import { getDB, getCurrentUserRole } from '../app/auth.js';
import { showToast, escapeHTML } from '../../utils/dom.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../../config.js';

const WANTED_KEY = 'elguerra_notificaciones'; // este móvil las tenía puestas
const byId = (id) => document.getElementById(id);
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let busy = false;

export async function askAvisos(body) {
  const { data: { session } } = await getDB().auth.getSession();
  if (!session?.access_token) throw new Error('Sesión caducada. Vuelve a entrar.');
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/avisos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('No responde: o no hay red, o falta crear la función "avisos" en Supabase');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Falta crear la función "avisos" en Supabase');
  return data;
}

const isWanted = () => { try { return localStorage.getItem(WANTED_KEY) === '1'; } catch { return false; } };
const setWanted = (on) => { try { if (on) localStorage.setItem(WANTED_KEY, '1'); else localStorage.removeItem(WANTED_KEY); } catch { /* bloqueado: habrá que activarlas otra vez */ } };

const isSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const getSubscription = async () => (isSupported() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null : null);
const toBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const toB64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function subscribe() {
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error('Recarga la app y prueba otra vez');
  const { clave } = await askAvisos({ accion: 'clave' });
  let subscription = await registration.pushManager.getSubscription();
  const used = subscription?.options?.applicationServerKey;
  if (used && toB64(used) !== clave) { // hecha con otra clave: ya no llegaría nada
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(clave) });
  await askAvisos({ accion: 'activar', dispositivo: subscription.toJSON() });
  setWanted(true);
}

async function turnOff() {
  const subscription = await getSubscription();
  setWanted(false);
  if (!subscription) return;
  await askAvisos({ accion: 'quitar', dispositivo: { endpoint: subscription.endpoint } }).catch(() => {}); // al quitarla abajo deja de valer igual
  await subscription.unsubscribe();
}

export async function renderPush() {
  const box = byId('push-box');
  if (!box || getCurrentUserRole() !== 'superadmin') return;
  const on = isSupported() && Notification.permission === 'granted' && isWanted() && Boolean(await getSubscription());
  const text = !isSupported()
    ? isIOS()
      ? 'En iPhone hay que tener la app en la pantalla de inicio: en Safari, pulsa Compartir y «Añadir a pantalla de inicio». Ábrela desde ahí y vuelve aquí.'
      : 'Este navegador no admite notificaciones. Prueba con Chrome.'
    : Notification.permission === 'denied'
      ? 'Están bloqueadas en este aparato. Permítelas en los ajustes del móvil o del navegador y vuelve aquí.'
      : on ? 'Activadas en este aparato. Te llegan aunque la app esté cerrada.' : 'Que te salte en este aparato cuando alguien avise, aunque la app esté cerrada.';
  const usable = isSupported() && Notification.permission !== 'denied';
  box.innerHTML = `
    <p class="text-sm font-semibold text-[var(--eg-ink)]">Notificaciones en el móvil</p>
    <p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">${escapeHTML(text)}</p>
    ${usable ? `
      <div class="flex flex-wrap gap-2 mt-3">
        ${on ? `
          <button type="button" data-push-action="test" class="eg-btn-primary min-h-[44px] px-4 text-sm">Mandarme una de prueba</button>
          <button type="button" data-push-action="off" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Desactivar</button>`
        : '<button type="button" data-push-action="on" class="eg-btn-primary min-h-[44px] px-4 text-sm">Activar en este aparato</button>'}
      </div>` : ''}`;
}

async function handleClick(e) {
  const action = e.target.closest('[data-push-action]')?.dataset.pushAction;
  if (!action || busy) return;
  busy = true;
  e.target.closest('button').disabled = true;
  try {
    if (action === 'on') {
      // Lo primero, dentro del toque: iPhone no pregunta si se tarda
      if (await Notification.requestPermission() === 'granted') {
        await subscribe();
        showToast('Notificaciones activadas');
      }
    } else if (action === 'off') {
      await turnOff();
      showToast('Notificaciones desactivadas');
    } else {
      await askAvisos({ accion: 'probar', dispositivo: { endpoint: (await getSubscription())?.endpoint } });
      showToast('Enviada. Debe llegarte en unos segundos.');
    }
  } catch (err) {
    showToast(err.name === 'AbortError' ? 'El navegador no ha podido activarlas. Prueba otra vez.' : err.message, true);
  } finally {
    busy = false;
    await renderPush();
  }
}

export function initNotificaciones() {
  byId('push-box')?.addEventListener('click', handleClick);
  let checked = false;
  document.addEventListener('stores:updated', () => {
    if (checked || !isWanted() || !isSupported() || getCurrentUserRole() !== 'superadmin' || Notification.permission !== 'granted') return;
    checked = true; // al volver a entrar, sin preguntar
    subscribe().then(renderPush, () => {});
  });
  // Al cerrar sesión ese aparato deja de recibirlas; vuelven cuando entra Dirección
  document.addEventListener('session:closed', () => {
    checked = false;
    byId('push-box')?.replaceChildren();
    getSubscription().then(s => s?.unsubscribe()).catch(() => {});
  });
}
