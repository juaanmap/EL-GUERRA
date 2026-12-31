// src/modules/servicio/agenda.js — Próximos 14 días de un vistazo y buscador de reservas en cualquier fecha futura
import { skeletonHTML } from '../../utils/skeleton.js';
import { switchTab } from '../app/ui.js';
import { bookingStore } from '../../stores/BookingStore.js';
import { getDB, mapBookings } from '../app/auth.js';
import { setTurno } from './bookings.js';
import { showError, escapeHTML, scrollMode } from '../../utils/dom.js';
import { isNetworkError } from '../../utils/offlineStorage.js';
import { getLocalDateString } from '../../utils/date.js';
import { getPreparation, summarizePreparation } from '../../utils/preparation.js';
import { getDaySchedule, TURNOS } from '../../utils/schedule.js';
import { debounce, matchesSearch } from '../../utils/text.js';
import { TENANT_ID } from '../../config.js';

const DAYS = 14;
const MAX_RESULTS = 30;
const PAGE = 1000;
const WEEK = 7;

let upcoming = null; // reservas activas de hoy en adelante; null = sin cargar
let loadSeq = 0;

const card = () => document.getElementById('agenda-card');
const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

async function load() {
  const seq = ++loadSeq;
  const rows = [];
  while (true) {
    const { data, error } = await getDB().from('reservas').select('*')
      .eq('tenant_id', TENANT_ID).neq('estado', 'Cancelada').gte('fecha', getLocalDateString())
      .order('fecha').order('id').range(rows.length, rows.length + PAGE - 1);
    if (seq !== loadSeq) return;
    if (error) {
      if (!isNetworkError(error)) showError('Error cargando los próximos días', error, 'agenda');
      if (upcoming === null) document.getElementById('agenda-body').innerHTML = '<p class="px-4 py-3 text-sm text-[var(--eg-ink-soft)]">No se ha podido cargar. Ciérralo y ábrelo otra vez.</p>';
      return;
    }
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  upcoming = mapBookings(rows).map((b, i) => ({ ...b, date: rows[i].fecha }));
  render();
}

function turnoHTML(bookings, turno, open) {
  if (bookings.length === 0 && !open) return `<span class="text-[var(--eg-ink-soft)]">${turno}: cerrado</span>`;
  const pax = bookings.reduce((sum, b) => sum + b.pax, 0);
  return `<span class="${pax ? 'text-[var(--eg-ink)]' : 'text-[var(--eg-ink-soft)]'}">${turno}: <strong>${pax}</strong> pax${bookings.length ? ` (${bookings.length} res.)` : ''}${open ? '' : ' · fuera de horario'}</span>`;
}

const getDays = (count) => Array.from({ length: count }, (_, i) => {
  const date = getLocalDateString(i);
  return { date, i, schedule: getDaySchedule(date), list: upcoming.filter(b => b.date === date) };
});

/** Turno que se abre al tocar un día: el que tenga reservas. */
const bestTurno = (list) => (list.some(b => b.turno === 'Noche') && !list.some(b => b.turno === 'Mediodía') ? 'Noche' : 'Mediodía');

/** Comensales de cada uno de los próximos 7 días. Al tocar uno se va a ese día. */
function weekHTML() {
  const days = getDays(WEEK).map(d => ({ ...d, pax: d.list.reduce((sum, b) => sum + b.pax, 0), open: TURNOS.some(t => d.schedule[t].open) }));
  const top = Math.max(1, ...days.map(d => d.pax));
  return `
    <section class="px-3 pt-3 pb-2" aria-label="Comensales de los próximos 7 días">
      <h3 class="px-1 text-sm font-semibold text-[var(--eg-ink)]">Comensales, próximos 7 días</h3>
      <div class="mt-1 grid grid-cols-7">
        ${days.map(d => {
          const name = d.i === 0 ? 'Hoy' : new Date(`${d.date}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short' });
          const text = !d.open && d.pax === 0 ? 'Cierra' : d.pax;
          return `
          <button type="button" data-agenda-date="${d.date}" data-agenda-turno="${bestTurno(d.list)}" aria-label="${dayName(d.date)}: ${d.pax} comensales" class="eg-column">
            <span class="eg-column-plot"><span class="text-sm font-semibold text-[var(--eg-ink)] tabular-nums">${text}</span><span class="eg-column-bar" style="--part:${d.pax / top}"></span></span>
            <span class="text-xs text-[var(--eg-ink-soft)] first-letter:uppercase">${name}</span>
            <span class="text-xs text-[var(--eg-ink-muted)] tabular-nums">${Number(d.date.slice(8))}</span>
          </button>`;
        }).join('')}
      </div>
    </section>`;
}

function daysHTML() {
  return getDays(DAYS).map(({ date, i, schedule, list }) => {
    const byTurno = (turno) => list.filter(b => b.turno === turno);
    const prep = list.map(booking => ({ booking, prep: getPreparation(booking) })).filter(x => x.prep.length > 0);
    const groups = list.filter(b => b.status === 'Pendiente grupo').length;
    const extra = [
      groups ? `${groups} ${groups === 1 ? 'grupo' : 'grupos'} por confirmar` : '',
      prep.length ? `Preparar: ${summarizePreparation(prep)}` : '',
    ].filter(Boolean).join(' · ');
    return `
      <li>
        <button type="button" data-agenda-date="${date}" data-agenda-turno="${bestTurno(list)}" class="w-full text-left px-4 py-3 min-h-[44px] hover:bg-[var(--eg-surface-muted)] text-sm sm:grid sm:grid-cols-[13rem_1fr] sm:gap-3">
          <span class="block font-semibold text-[var(--eg-ink)]">${i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : dayName(date)}${schedule.nombre ? ` · ${escapeHTML(schedule.nombre)}` : ''}</span>
          <span class="block">
            <span class="flex flex-wrap gap-x-4 tabular-nums">${TURNOS.map(t => turnoHTML(byTurno(t), t, schedule[t].open)).join('')}</span>
            ${extra ? `<span class="block text-[var(--eg-ochre)] font-medium mt-0.5">${escapeHTML(extra)}</span>` : ''}
          </span>
        </button>
      </li>`;
  }).join('');
}

function resultsHTML(query) {
  const found = upcoming.filter(b => matchesSearch(query, [b.name, b.notes, b.menu, b.celebration], b.phone))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  if (found.length === 0) return '<li class="px-4 py-3 text-sm text-[var(--eg-ink-soft)]">Ninguna reserva de hoy en adelante.</li>';
  return found.slice(0, MAX_RESULTS).map(b => `
    <li>
      <button type="button" data-agenda-date="${escapeHTML(b.date)}" data-agenda-turno="${escapeHTML(b.turno)}" data-agenda-name="${escapeHTML(b.name)}" class="w-full text-left px-4 py-3 min-h-[44px] hover:bg-[var(--eg-surface-muted)] text-sm">
        <span class="block font-semibold text-[var(--eg-ink)] break-words">${escapeHTML(b.name)} · ${Number(b.pax)} pax</span>
        <span class="block text-[var(--eg-ink-soft)]">${dayName(b.date)}, ${escapeHTML(b.time)} · ${escapeHTML(b.zone)} · ${escapeHTML(b.phone)}</span>
      </button>
    </li>`).join('')
    + (found.length > MAX_RESULTS ? `<li class="px-4 py-3 text-sm text-[var(--eg-ink-soft)]">Y ${found.length - MAX_RESULTS} más: escribe algo más concreto.</li>` : '');
}

function render() {
  const body = document.getElementById('agenda-body');
  if (!body || !card().open) return;
  if (upcoming === null) {
    body.innerHTML = skeletonHTML(5);
    return;
  }
  const query = document.getElementById('agenda-search').value.trim();
  body.innerHTML = `${query ? '' : weekHTML()}<ul class="divide-y divide-[var(--eg-border)]${query ? '' : ' border-t border-[var(--eg-border)]'}">${query ? resultsHTML(query) : daysHTML()}</ul>`;
}

function goTo({ agendaDate, agendaTurno, agendaName }) {
  const input = document.getElementById('service-date');
  if (input.value !== agendaDate) {
    input.value = agendaDate;
    input.dispatchEvent(new Event('change'));
  }
  setTurno(agendaTurno);
  if (agendaName) {
    const search = document.getElementById('booking-search');
    search.value = agendaName;
    search.dispatchEvent(new Event('input'));
  }
  card().open = false;
  document.getElementById(agendaName ? 'booking-search' : 'view-servicio')?.scrollIntoView({ behavior: scrollMode(), block: agendaName ? 'center' : 'start' });
}

export function goToDay(date, turno) {
  switchTab('servicio');
  goTo({ agendaDate: date, agendaTurno: turno });
}

export function initAgenda() {
  const el = card();
  if (!el) return;
  el.addEventListener('toggle', () => {
    if (!el.open) return;
    render();
    load();
  });
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-agenda-date]');
    if (btn) goTo(btn.dataset);
  });
  document.getElementById('agenda-search').addEventListener('input', debounce(render));
  // El tiempo real refresca las reservas del día elegido con cualquier cambio, sea de la fecha que sea
  const refresh = debounce(() => { if (el.open) load(); }, 500);
  bookingStore.subscribe(refresh);
  document.addEventListener('schedule:changed', render);
  document.addEventListener('session:closed', () => {
    loadSeq++;
    refresh.cancel();
    upcoming = null;
    el.open = false;
    document.getElementById('agenda-search').value = '';
    document.getElementById('agenda-body').innerHTML = '';
  });
}
