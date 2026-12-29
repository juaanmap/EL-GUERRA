// src/modules/rain.js — Aviso de lluvia con reservas fuera, ventana para pasarlas dentro y Modo Lluvia
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { getDB, mapBookings, reloadBookingsAndCustomers } from './auth.js';
import { closeRainModal } from './ui.js';
import { getForecastDays } from './tiempo.js';
import { showToast, showError, escapeHTML, syncZoneSelects } from '../utils/dom.js';
import { getLocalDateString } from '../utils/date.js';
import { getCurrentService, TURNOS } from '../utils/schedule.js';
import { debounce } from '../utils/text.js';
import { isNetworkError, readJSON, writeJSON } from '../utils/offlineStorage.js';
import { icon } from '../utils/icons.js';
import { RAIN_ALERT, addRainNote, getRain, getRainRisks, planMove } from '../utils/rainPlan.js';
import { TENANT_ID } from '../config.js';

const SEEN_KEY = 'elguerra_lluvia_vistos'; // { "fecha|turno": personas fuera cuando se ocultó }
const PAGE = 1000;

let data = null; // { loadedFor, bookings, zones, closures } de los días cargados
let panel = null; // { date, turnos }
let chosen = {}; // salón elegido a mano para cada reserva
let confirming = false;
let moving = false;
let failed = false;
let loadSeq = 0;

const byId = (id) => document.getElementById(id);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const seenKey = (r) => `${r.date}|${r.turno}`;

function dayName(iso) {
  if (iso === getLocalDateString()) return 'Hoy';
  if (iso === getLocalDateString(1)) return 'Mañana';
  return capital(new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' }));
}

// ==================== DATOS ====================
const rainyDays = () => getForecastDays().filter(d => TURNOS.some(t => getRain(d, t).percent >= RAIN_ALERT));

/** Solo se pregunta por los días con lluvia y por el que esté abierto en la ventana. */
async function load() {
  const seq = ++loadSeq;
  const db = getDB();
  const dates = [...new Set([...rainyDays().map(d => d.fecha), ...(panel ? [panel.date] : [])])];
  if (dates.length === 0 || !db) {
    data = null;
    render();
    return;
  }
  const { data: { session } } = await db.auth.getSession();
  if (!session || seq !== loadSeq) return;

  const [zones, closures] = await Promise.all([
    db.from('zonas').select('*').eq('tenant_id', TENANT_ID).order('id'),
    db.from('cierres_zona').select('fecha, zona_nombre, cerrada').eq('tenant_id', TENANT_ID).in('fecha', dates),
  ]);
  const rows = [];
  let error = zones.error || closures.error;
  while (!error) {
    const page = await db.from('reservas').select('*').eq('tenant_id', TENANT_ID).neq('estado', 'Cancelada').in('fecha', dates)
      .order('id').range(rows.length, rows.length + PAGE - 1);
    error = page.error;
    if (error) break;
    rows.push(...page.data);
    if (page.data.length < PAGE) break;
  }
  if (seq !== loadSeq) return;
  failed = Boolean(error);
  if (error) {
    if (!isNetworkError(error)) showError('Error mirando las reservas de fuera', error, 'rain');
  } else {
    data = { loadedFor: dates, zones: zones.data, closures: closures.data, bookings: mapBookings(rows).map((b, i) => ({ ...b, date: rows[i].fecha })) };
  }
  render();
}

function zonesOf(date) {
  return data.zones.map(z => {
    const closure = data.closures.find(c => c.fecha === date && c.zona_nombre === z.nombre);
    return { name: z.nombre, env: z.ambiente, capacity: z.aforo_orientativo, active: closure ? !closure.cerrada : z.activa };
  });
}

// ==================== AVISO EN SERVICIO ====================
const fitText = ({ unplaced }) => (unplaced === 0 ? 'Caben dentro' : `Sin sitio dentro para ${unplaced}`);

function renderCard() {
  const card = byId('rain-card');
  const seen = readJSON(SEEN_KEY) || {};
  const risks = data ? getRainRisks(rainyDays(), data.bookings, zonesOf, getCurrentService()).filter(r => !(r.pax <= seen[seenKey(r)])) : [];
  card.classList.toggle('hidden', risks.length === 0);
  card.innerHTML = risks.map(r => `
    <button type="button" data-rain-open="${escapeHTML(r.date)}" data-rain-turno="${escapeHTML(r.turno)}" class="w-full min-h-[56px] px-4 py-3 flex items-center gap-3 text-left text-sm text-[var(--eg-ink)] hover:bg-[var(--eg-surface-hover)]">
      ${icon('cloudRain', 'w-7 h-7 shrink-0 text-sky-700')}
      <span class="flex-1 min-w-0">
        <span class="block font-semibold">${escapeHTML(dayName(r.date))}, ${escapeHTML(r.turno.toLowerCase())}: <span class="text-sky-700 whitespace-nowrap">lluvia ${Math.round(r.percent)} %</span></span>
        <span class="block text-[var(--eg-ink-soft)]"><strong class="text-[var(--eg-ink)]">${plural(r.pax, 'persona', 'personas')} fuera</strong> · <span class="${r.unplaced ? 'font-semibold text-[var(--eg-accent)]' : ''}">${fitText(r)}</span></span>
      </span>
      <span class="shrink-0 font-semibold text-[var(--eg-ink-soft)]">Ver</span>
    </button>`).join('');
}

// ==================== VENTANA ====================
const getPlans = () => panel.turnos.map(turno => planMove(data.bookings, zonesOf(panel.date), panel.date, turno)).filter(p => p.outside.length > 0);
const targetOf = (plan, b) => (plan.indoor.some(z => z.name === chosen[b.id]) ? chosen[b.id] : plan.target[b.id] || '');

function bookingHTML(plan, b) {
  const target = targetOf(plan, b);
  const phone = String(b.phone || '').replace(/[^\d+]/g, '');
  return `
    <li class="py-3 space-y-2">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="font-semibold text-[var(--eg-ink)] break-words"><span class="tabular-nums">${escapeHTML(b.time)}</span> · ${escapeHTML(b.name)}</p>
          <p class="text-sm text-[var(--eg-ink-soft)] break-words">${plural(Number(b.pax), 'persona', 'personas')} · ${escapeHTML(b.zone)}${b.notes ? ` · ${escapeHTML(b.notes)}` : ''}</p>
        </div>
        ${phone ? `<a href="tel:${escapeHTML(phone)}" class="eg-btn-secondary shrink-0 min-h-[44px] px-3 inline-flex items-center text-sm rounded-xl">Llamar</a>` : ''}
      </div>
      <div class="flex gap-2">
        <select data-rain-target="${Number(b.id)}" aria-label="Salón para ${escapeHTML(b.name)}" class="eg-input flex-1 min-w-0 min-h-[44px] px-3 text-sm">
          ${target ? '' : '<option value="">No cabe entera: elige salón</option>'}
          ${plan.indoor.map(z => `<option value="${escapeHTML(z.name)}" ${z.name === target ? 'selected' : ''}>${escapeHTML(z.name)} (${z.free < b.pax ? 'no cabe, ' : ''}quedan ${z.free})</option>`).join('')}
        </select>
        <button type="button" data-rain-move="${Number(b.id)}" ${moving || !target ? 'disabled' : ''} class="eg-btn-secondary shrink-0 min-h-[44px] px-4 text-sm disabled:opacity-60">Pasar dentro</button>
      </div>
    </li>`;
}

function renderPanel() {
  if (!panel) return;
  const day = getForecastDays().find(d => d.fecha === panel.date);
  byId('rain-title').textContent = `Reservas fuera · ${dayName(panel.date)}`;
  const body = byId('rain-body');
  const footer = byId('rain-footer');
  if (!data || !data.loadedFor?.includes(panel.date)) {
    body.innerHTML = `<p class="py-4 text-sm text-[var(--eg-ink-soft)]">${failed ? 'No se han podido cargar las reservas. Se vuelve a intentar al recuperar la conexión.' : 'Cargando…'}</p>`;
    footer.innerHTML = '';
    return;
  }
  const plans = getPlans();
  const ready = plans.flatMap(plan => plan.outside.filter(b => targetOf(plan, b)));
  body.innerHTML = plans.length === 0
    ? '<p class="py-4 text-sm text-[var(--eg-ink-soft)]">No queda ninguna reserva fuera.</p>'
    : plans.map(plan => {
      const rain = getRain(day, plan.turno);
      return `
        <section class="pt-3">
          <h3 class="font-semibold text-[var(--eg-ink)]">${escapeHTML(plan.turno)}: ${plural(plan.pax, 'persona', 'personas')} fuera</h3>
          <p class="text-sm text-[var(--eg-ink-soft)]">${rain.percent === null ? '' : `Lluvia ${Math.round(rain.percent)} %${rain.wholeDay ? ' en todo el día' : ' a esas horas'}. `}<span class="${plan.unplaced ? 'font-semibold text-[var(--eg-accent)]' : ''}">${fitText(plan)}</span>, según el aforo orientativo.</p>
          <ul class="divide-y divide-[var(--eg-border)]">${plan.outside.map(b => bookingHTML(plan, b)).join('')}</ul>
        </section>`;
    }).join('');
  const risky = plans.some(p => getRain(day, p.turno).percent >= RAIN_ALERT);
  footer.innerHTML = plans.length === 0 ? '' : `
    ${ready.length > 1 ? `<button type="button" data-rain-action="all" ${moving ? 'disabled' : ''} class="eg-btn-primary w-full min-h-[48px] px-4 text-sm disabled:opacity-60">${moving ? 'Pasando...' : confirming ? `Confirmar: pasar ${ready.length} reservas dentro` : `Pasar las ${ready.length} como está propuesto`}</button>` : ''}
    ${risky ? '<button type="button" data-rain-action="hide" class="eg-btn-secondary w-full min-h-[44px] px-4 text-sm">Se quedan fuera: ocultar el aviso</button>' : ''}
    <p class="text-xs text-[var(--eg-ink-soft)]">Al cliente no se le manda ningún mensaje. La previsión puede cambiar.</p>`;
}

function render() {
  renderCard();
  renderPanel();
}

function openPanel(date, turnos) {
  panel = { date, turnos };
  chosen = {};
  confirming = false;
  render();
  byId('rain-modal').classList.remove('hidden');
  load();
}

function hideWarning() {
  const today = getLocalDateString();
  const seen = Object.fromEntries(Object.entries(readJSON(SEEN_KEY) || {}).filter(([key]) => key >= today));
  // Si después entra más gente fuera, vuelve a avisar
  getPlans().forEach(p => { seen[seenKey(p)] = p.pax; });
  writeJSON(SEEN_KEY, seen);
  closeRainModal();
  renderCard();
}

/** Solo mueve la que sigue activa y donde estaba: otro compañero puede haberla cambiado. */
async function moveInside(list) {
  if (moving || list.length === 0) return;
  moving = true;
  confirming = false;
  renderPanel();
  try {
    const results = await Promise.all(list.map(({ booking: b, target }) => getDB().from('reservas')
      .update({ zona: target, notas: addRainNote(b.notes) })
      .eq('id', b.id).eq('zona', b.zone).eq('fecha', b.date).neq('estado', 'Cancelada').select('id')));
    const error = results.find(r => r.error)?.error;
    const done = results.filter(r => !r.error && r.data?.length > 0).length;
    if (error) showError(done > 0 ? `Pasadas ${done} de ${list.length}; las demás no` : 'No se ha podido pasar dentro', error, 'rain');
    else if (done < list.length) showToast(`${plural(list.length - done, 'reserva ya había cambiado', 'reservas ya habían cambiado')}: revisa la lista`, true);
    else showToast(done === 1 ? `${list[0].booking.name}: pasa a ${list[0].target}` : `${done} reservas pasadas dentro`);
  } finally {
    moving = false;
    await Promise.all([load(), reloadBookingsAndCustomers()]);
  }
}

function handlePanelClick(e) {
  const one = e.target.closest('[data-rain-move]');
  const action = e.target.closest('[data-rain-action]')?.dataset.rainAction;
  if (action === 'hide') hideWarning();
  if (!one && action !== 'all') return;
  if (action === 'all' && !confirming) {
    confirming = true;
    renderPanel();
    return;
  }
  const all = getPlans().flatMap(plan => plan.outside.map(booking => ({ booking, target: targetOf(plan, booking) }))).filter(m => m.target);
  moveInside(one ? all.filter(m => m.booking.id === Number(one.dataset.rainMove)) : all);
}

// ==================== MODO LLUVIA ====================
function updateRainButton() {
  const rainBtn = byId('btn-lluvia');
  if (!rainBtn) return;
  if (zoneStore.getExteriorZones().some(z => z.active)) {
    rainBtn.textContent = 'Modo Lluvia (Cerrar Exterior)';
    rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-200 transition';
  } else {
    rainBtn.textContent = 'Reactivar Exterior (Solo este día)';
    rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 transition';
  }
}

async function handleRainToggle() {
  const rainBtn = byId('btn-lluvia');
  if (rainBtn?.disabled) return;
  const date = byId('service-date').value;
  const exteriorZones = zoneStore.getExteriorZones();
  if (exteriorZones.length === 0) return;
  const newActive = !exteriorZones.some(z => z.active);

  rainBtn.disabled = true;
  try {
    const { error } = await getDB().from('cierres_zona').upsert(
      exteriorZones.map(z => ({ tenant_id: TENANT_ID, fecha: date, zona_nombre: z.name, cerrada: !newActive })),
      { onConflict: 'tenant_id,fecha,zona_nombre' });
    if (error) {
      showError('Error actualizando estado de exterior', error, 'rain');
      return;
    }
    zoneStore.setExteriorActive(newActive);
    syncZoneSelects(zoneStore.zones);
    if (newActive) {
      showToast(`Zonas exteriores reactivadas para el ${date}`);
      return;
    }
    // El cierre es de todo el día: se miran los dos turnos, menos la comida si ya ha pasado
    const now = getCurrentService();
    const turnos = date === now.date && now.turno === 'Noche' ? ['Noche'] : TURNOS;
    const outdoor = new Set(exteriorZones.map(z => z.name));
    const affected = turnos.filter(t => bookingStore.getActiveByTurno(t).some(b => outdoor.has(b.zone)));
    if (affected.length > 0) openPanel(date, affected);
    else showToast(`Exterior cerrado para el ${date}. No había reservas fuera.`);
  } finally {
    rainBtn.disabled = false;
  }
}

export function initRain() {
  zoneStore.subscribe(updateRainButton);
  byId('btn-lluvia')?.addEventListener('click', handleRainToggle);
  byId('rain-card').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rain-open]');
    if (btn) openPanel(btn.dataset.rainOpen, [btn.dataset.rainTurno]);
  });
  byId('rain-modal').addEventListener('click', handlePanelClick);
  byId('rain-body').addEventListener('change', (e) => {
    const select = e.target.closest('[data-rain-target]');
    if (!select) return;
    chosen[select.dataset.rainTarget] = select.value;
    confirming = false;
    renderPanel();
  });
  document.addEventListener('modal:closed', (e) => { if (e.detail.modal === 'rain') panel = null; });

  // El tiempo real refresca las reservas del día elegido con cualquier cambio, sea de la fecha que sea
  const refresh = debounce(load, 500);
  bookingStore.subscribe(refresh);
  zoneStore.subscribe(refresh);
  document.addEventListener('weather:updated', refresh);
  document.addEventListener('session:closed', () => {
    loadSeq++;
    refresh.cancel();
    data = null;
    closeRainModal();
    panel = null;
    byId('rain-body').innerHTML = '';
    byId('rain-footer').innerHTML = '';
    renderCard();
  });
  updateRainButton();
}
