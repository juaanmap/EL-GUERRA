// src/modules/exterior.js — Abrir y cerrar Terraza y Los Toneles: a mano, solo por lluvia y por temporada.
// Un día sin fila en cierres_zona está abierto y se cierra solo si dan lluvia; con cerrada = false lo ha
// abierto Dirección a pesar de la lluvia, y se respeta.
import { zoneStore } from '../stores/ZoneStore.js';
import { getDB, getCurrentUserEmail, getCurrentUserRole } from './auth.js';
import { goToDay } from './agenda.js';
import { getForecastDays, isForecastFresh } from './tiempo.js';
import { showToast, showError, escapeHTML, syncZoneSelects } from '../utils/dom.js';
import { getLocalDateString } from '../utils/date.js';
import { getCurrentService, isOpen, TURNOS } from '../utils/schedule.js';
import { debounce } from '../utils/text.js';
import { isNetworkError, readJSON, writeJSON } from '../utils/offlineStorage.js';
import { RAIN_ALERT } from '../utils/rainPlan.js';
import { getClosedRanges, getDates, getDayRain, getOutdoorRule } from '../utils/outdoor.js';
import { TENANT_ID } from '../config.js';

const AUTO_KEY = 'elguerra_exterior_cerrado_por_lluvia'; // días que ha cerrado este aparato
const MAX_DAYS = 366;

let busy = false;
let improved = []; // [{ date, percent }] cerrados por lluvia y que ya no la dan

const byId = (id) => document.getElementById(id);
const isBoss = () => getCurrentUserRole() === 'superadmin';
const getServiceDate = () => byId('service-date')?.value || getLocalDateString();
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const longDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' });
const listNames = (names) => names.join(' y ');

function reportError(text, error) {
  if (isNetworkError(error)) showToast('Sin cobertura: el exterior no se ha cambiado', true);
  else showError(text, error, 'exterior');
}

function getRainOn(date) {
  const now = getCurrentService();
  const open = TURNOS.filter(t => isOpen(date, t) && !(date === now.date && now.turno === 'Noche' && t === 'Mediodía'));
  return getDayRain(getForecastDays().find(d => d.fecha === date), open);
}

// ==================== A MANO ====================
/** Abre o cierra salones de fuera el día elegido, con las reglas de la lluvia. true si se ha cambiado. */
export async function setOutdoor(names, opening) {
  if (busy) return false;
  const date = getServiceDate();
  const percent = getRainOn(date);
  const rule = getOutdoorRule(percent, opening, isBoss());
  if (rule === 'bloqueado') {
    showToast(`Dan un ${percent} % de lluvia: el exterior solo lo puede abrir Dirección`, true);
    return false;
  }
  if (rule === 'preguntar') {
    const question = !opening ? 'No dan lluvia. ¿Cerrar el exterior igualmente?'
      : `Dan un ${percent} % de lluvia. ¿Abrir el exterior${percent >= RAIN_ALERT ? ' de todas formas' : ''}?`;
    if (!window.confirm(question)) return false;
  }

  busy = true;
  renderButton();
  try {
    // Abrir quita el cierre, y así vuelve a cerrarse solo si luego dan lluvia. Contra la lluvia, queda apuntado.
    const forced = (name) => percent >= RAIN_ALERT || zoneStore.getZoneByName(name)?.base === false;
    const written = names.filter(name => !opening || forced(name));
    const cleared = names.filter(name => !written.includes(name));
    const table = () => getDB().from('cierres_zona');
    const results = await Promise.all([
      written.length > 0 && table().upsert(
        written.map(name => ({ tenant_id: TENANT_ID, fecha: date, zona_nombre: name, cerrada: !opening })),
        { onConflict: 'tenant_id,fecha,zona_nombre' }),
      cleared.length > 0 && table().delete().eq('tenant_id', TENANT_ID).eq('fecha', date).in('zona_nombre', cleared),
    ]);
    const error = results.find(r => r?.error)?.error;
    if (error) {
      reportError('No se ha podido cambiar el exterior', error);
      return false;
    }
    if (date === getServiceDate()) {
      names.forEach(name => zoneStore.setZoneActive(name, opening));
      syncZoneSelects(zoneStore.zones);
    }
    showToast(`${listNames(names)}: ${opening ? 'abierto' : 'cerrado'} el ${longDay(date)}`);
    syncWithRain();
    if (!opening) document.dispatchEvent(new CustomEvent('exterior:closed', { detail: { date, names } }));
    return true;
  } finally {
    busy = false;
    renderButton();
  }
}

function renderButton() {
  const btn = byId('btn-lluvia');
  const note = byId('exterior-note');
  if (!btn || !note) return;
  const open = zoneStore.getExteriorZones().some(z => z.active);
  const percent = getRainOn(getServiceDate());
  const rainy = percent !== null && percent >= RAIN_ALERT;
  const blocked = !open && getOutdoorRule(percent, true, isBoss()) === 'bloqueado';
  btn.disabled = busy || blocked;
  btn.textContent = blocked ? 'Exterior cerrado por lluvia' : open ? 'Cerrar exterior (solo este día)' : 'Abrir exterior (solo este día)';
  btn.className = `px-3 min-h-[44px] rounded-lg text-xs font-bold border transition ${blocked
    ? 'bg-[var(--eg-surface)] text-[var(--eg-ink-soft)] border-[var(--eg-border)]'
    : open ? 'bg-sky-100 text-sky-800 border-sky-300 hover:bg-sky-200' : 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'}`;
  note.textContent = !rainy ? '' : open ? `Abierto aunque dan un ${percent} % de lluvia` : `Dan un ${percent} % de lluvia${blocked ? '. Solo lo abre Dirección' : ''}`;
  note.classList.toggle('hidden', !rainy);
}

// ==================== SOLO, POR LLUVIA ====================
/** Cierra los días con mucha lluvia que nadie haya decidido ya, y mira si alguno de los cerrados ha mejorado. */
async function closeRainyDays() {
  const db = getDB();
  const days = getForecastDays().map(d => ({ date: d.fecha, percent: getRainOn(d.fecha) })).filter(d => d.percent !== null);
  if (!db || !getCurrentUserEmail() || !isForecastFresh() || days.length === 0) return;
  const dates = days.map(d => d.date);
  const [zones, closures] = await Promise.all([
    db.from('zonas').select('nombre, ambiente, activa').eq('tenant_id', TENANT_ID),
    db.from('cierres_zona').select('fecha, zona_nombre, cerrada').eq('tenant_id', TENANT_ID).in('fecha', dates),
  ]);
  if (zones.error || closures.error) return; // se vuelve a mirar con la siguiente previsión
  const outdoor = zones.data.filter(z => z.ambiente === 'Exterior' && z.activa).map(z => z.nombre);
  const decided = new Set(closures.data.map(c => `${c.fecha}|${c.zona_nombre}`));
  const missing = days.filter(d => d.percent >= RAIN_ALERT)
    .flatMap(d => outdoor.filter(name => !decided.has(`${d.date}|${name}`)).map(name => ({ tenant_id: TENANT_ID, fecha: d.date, zona_nombre: name, cerrada: true })));

  let closed = [];
  if (missing.length > 0) {
    // Si otro aparato lo ha decidido mientras tanto, vale lo suyo
    const { data, error } = await db.from('cierres_zona')
      .upsert(missing, { onConflict: 'tenant_id,fecha,zona_nombre', ignoreDuplicates: true }).select('fecha, zona_nombre');
    if (error) {
      if (!isNetworkError(error)) showError('No se ha podido cerrar el exterior por la lluvia', error, 'exterior');
      return;
    }
    closed = data;
  }

  const today = getLocalDateString();
  const auto = new Set([...(readJSON(AUTO_KEY) || []), ...closed.map(c => c.fecha)].filter(date => date >= today));
  const stillClosed = new Set(closures.data.filter(c => c.cerrada).map(c => c.fecha));
  improved = days.filter(d => d.percent < RAIN_ALERT && auto.has(d.date) && stillClosed.has(d.date));
  writeJSON(AUTO_KEY, [...auto].filter(date => closed.some(c => c.fecha === date) || stillClosed.has(date) || !dates.includes(date)));

  if (closed.length > 0) {
    const names = [...new Set(closed.map(c => c.fecha))].sort().map(longDay);
    showToast(`Exterior cerrado por lluvia: ${names.join(', ')}`);
    const here = closed.filter(c => c.fecha === getServiceDate());
    here.forEach(c => zoneStore.setZoneActive(c.zona_nombre, false));
    if (here.length > 0) syncZoneSelects(zoneStore.zones);
  }
  renderImproved();
}

const syncWithRain = debounce(closeRainyDays, 600);

function renderImproved() {
  const card = byId('exterior-card');
  card.classList.toggle('hidden', improved.length === 0);
  card.innerHTML = improved.map(d => `
    <div class="px-4 py-3 flex items-center gap-3 text-sm text-[var(--eg-ink)]">
      <p class="flex-1 min-w-0"><strong>${escapeHTML(longDay(d.date).replace(/^./, c => c.toUpperCase()))}: ya solo dan un ${Number(d.percent)} % de lluvia.</strong> El exterior sigue cerrado.</p>
      <button type="button" data-exterior-day="${escapeHTML(d.date)}" class="eg-btn-secondary shrink-0 min-h-[44px] px-3 text-sm">Ir al día</button>
    </div>`).join('');
}

// ==================== POR TEMPORADA (DIRECCIÓN) ====================
async function loadSeason() {
  const list = byId('season-list');
  if (!list || !isBoss()) return;
  const outdoor = new Set(zoneStore.getExteriorZones().map(z => z.name));
  const { data, error } = await getDB().from('cierres_zona').select('fecha, zona_nombre')
    .eq('tenant_id', TENANT_ID).eq('cerrada', true).gte('fecha', getLocalDateString()).order('fecha').limit(1000);
  if (error) {
    list.innerHTML = '<li class="px-4 py-3 text-sm text-[var(--eg-ink-soft)]">No se ha podido cargar.</li>';
    return;
  }
  const ranges = getClosedRanges(data.filter(c => outdoor.has(c.zona_nombre)));
  list.innerHTML = ranges.map(r => `
    <li class="px-4 py-3 flex items-center justify-between gap-3">
      <div class="min-w-0 text-sm">
        <p class="font-semibold text-[var(--eg-ink)]">${escapeHTML(shortDay(r.from))}${r.to === r.from ? '' : ` a ${escapeHTML(shortDay(r.to))}`}</p>
        <p class="text-[var(--eg-ink-soft)]">${escapeHTML(listNames(r.zones))}</p>
      </div>
      <button type="button" data-season-open="${escapeHTML(r.from)}" data-to="${escapeHTML(r.to)}" data-zones="${escapeHTML(r.zones.join('|'))}" class="eg-btn-secondary shrink-0 min-h-[44px] px-3 text-sm">Volver a abrir</button>
    </li>`).join('') || '<li class="px-4 py-3 text-sm text-[var(--eg-ink-soft)]">Ningún día cerrado de hoy en adelante.</li>';
}

function afterSeasonChange() {
  loadSeason();
  syncWithRain();
  byId('service-date').dispatchEvent(new Event('change')); // por si el día elegido está dentro
}

async function closeSeason(e) {
  e.preventDefault();
  const btn = byId('season-save');
  const from = byId('season-from').value;
  const to = byId('season-to').value;
  const names = zoneStore.getExteriorZones().map(z => z.name);
  if (btn.disabled || names.length === 0) return;
  if (from < getLocalDateString() || to < from) { showToast('Revisa las fechas: de hoy en adelante, y «Hasta» después de «Desde»', true); return; }
  const dates = getDates(from, to);
  if (dates.length > MAX_DAYS) { showToast('Como mucho un año de una vez', true); return; }

  btn.disabled = true;
  try {
    const { count, error: countError } = await getDB().from('reservas').select('id', { count: 'exact', head: true })
      .eq('tenant_id', TENANT_ID).neq('estado', 'Cancelada').gte('fecha', from).lte('fecha', to).in('zona', names);
    const text = countError ? 'No se ha podido mirar si hay reservas fuera esos días. ¿Cerrar igualmente?'
      : count > 0 ? `Hay ${count} ${count === 1 ? 'reserva fuera que no se mueve sola' : 'reservas fuera que no se mueven solas'}: habrá que pasarlas dentro. ¿Cerrar?` : '';
    if (text && !window.confirm(text)) return;
    const { error } = await getDB().from('cierres_zona').upsert(
      dates.flatMap(fecha => names.map(name => ({ tenant_id: TENANT_ID, fecha, zona_nombre: name, cerrada: true }))),
      { onConflict: 'tenant_id,fecha,zona_nombre' });
    if (error) { reportError('No se ha podido cerrar el exterior', error); return; }
    byId('season-form').reset();
    showToast(`Exterior cerrado: ${shortDay(from)} a ${shortDay(to)}`);
    afterSeasonChange();
  } finally {
    btn.disabled = false;
  }
}

async function openRange(btn) {
  const { seasonOpen: from, to, zones } = btn.dataset;
  if (!window.confirm(`¿Volver a abrir ${listNames(zones.split('|'))} ${from === to ? `el ${shortDay(from)}` : `del ${shortDay(from)} al ${shortDay(to)}`}? Los días con mucha lluvia se cerrarán solos.`)) return;
  btn.disabled = true;
  const { error } = await getDB().from('cierres_zona').delete()
    .eq('tenant_id', TENANT_ID).eq('cerrada', true).gte('fecha', from).lte('fecha', to).in('zona_nombre', zones.split('|'));
  if (error) {
    btn.disabled = false;
    reportError('No se ha podido abrir el exterior', error);
    return;
  }
  showToast('Exterior abierto esos días');
  afterSeasonChange();
}

export function initExterior() {
  byId('btn-lluvia').addEventListener('click', () => {
    const zones = zoneStore.getExteriorZones();
    if (zones.length > 0) setOutdoor(zones.map(z => z.name), !zones.some(z => z.active));
  });
  byId('exterior-card').addEventListener('click', (e) => {
    const date = e.target.closest('[data-exterior-day]')?.dataset.exteriorDay;
    if (date) goToDay(date, isOpen(date, 'Mediodía') ? 'Mediodía' : 'Noche');
  });
  byId('season-form').addEventListener('submit', closeSeason);
  byId('season-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-season-open]');
    if (btn) openRange(btn);
  });

  zoneStore.subscribe(renderButton);
  byId('service-date').addEventListener('change', renderButton);
  for (const event of ['weather:updated', 'stores:updated', 'schedule:changed']) {
    document.addEventListener(event, () => { renderButton(); syncWithRain(); });
  }
  document.addEventListener('tab:changed', (e) => { if (e.detail?.tab === 'admin') loadSeason(); });
  document.addEventListener('session:closed', () => {
    syncWithRain.cancel();
    improved = [];
    renderImproved();
    byId('season-list').innerHTML = '';
  });
  renderButton();
}
