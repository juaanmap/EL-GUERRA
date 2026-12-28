// src/modules/print.js — Papeles de reservas nuevas, canceladas y cambiadas, y listado A4 del turno.
// Lo ya impreso se guarda en la base de datos: nada sale dos veces desde dos ordenadores.
import { getDB, getCurrentUserEmail, mapBookings } from './auth.js';
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { escapeHTML, showToast, showError } from '../utils/dom.js';
import { getPreparation } from '../utils/preparation.js';
import { getPending, fingerprint, GONE } from '../utils/printState.js';
import { isNetworkError } from '../utils/offlineStorage.js';
import { getLocalDateString } from '../utils/date.js';
import { TENANT_ID } from '../config.js';

const CRITICAL_NOTE_REGEX = /(alerg|cel[ií]a|intoleran|sin gluten|lactosa|trona|carrito|cumple|men[uú]|grupo|silla de ruedas|aniversario)/i;

let rows = null; // lo impreso del día elegido; null = no se sabe todavía
let rowsDate = '';
let shared = true; // false = falta el SQL 12 y solo se recuerda en este aparato
let channel = null;
let reloadTimer = null;
let lastTickets = null;

const byId = (id) => document.getElementById(id);
const getSelectedDate = () => byId('service-date')?.value || getLocalDateString();
const clock = (value = Date.now()) => new Date(value).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

function formatDateES(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

// ==================== LO YA IMPRESO ====================
async function loadPrinted() {
  if (!getCurrentUserEmail()) return;
  const date = getSelectedDate();
  if (rowsDate !== date) {
    rows = shared ? null : [];
    rowsDate = date;
    lastTickets = null;
    renderPanel();
  }
  if (!shared) return;
  const { data, error } = await getDB().from('reservas_impresas')
    .select('reserva_id, fecha, turno, tipo, huella, impresa_en, reservas(*)')
    .eq('tenant_id', TENANT_ID).eq('fecha', date);
  if (date !== getSelectedDate()) return; // ya se ha cambiado de día
  if (error) {
    if (['PGRST205', 'PGRST200', '42P01'].includes(error.code)) { shared = false; rows = []; }
    else if (!isNetworkError(error)) showError('Error mirando qué está impreso', error, 'print');
    else rows ??= []; // sin cobertura también se tiene que poder imprimir
  } else {
    rows = (data || []).map(r => ({ ...r, booking: r.reservas ? { ...mapBookings([r.reservas])[0], date: r.reservas.fecha } : null }));
    subscribe();
  }
  renderPanel();
  document.dispatchEvent(new CustomEvent('print:updated'));
}

function scheduleLoad() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(loadPrinted, 300);
}

function subscribe() {
  if (channel) return;
  channel = getDB().channel(`impresas-${TENANT_ID}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reservas_impresas' }, scheduleLoad)
    .subscribe();
}

function reset() {
  clearTimeout(reloadTimer);
  if (channel) getDB().removeChannel(channel);
  channel = null;
  rows = null;
  rowsDate = '';
  shared = true;
  lastTickets = null;
  for (const id of ['ticket-sheet', 'print-zones-container']) byId(id)?.replaceChildren();
  renderPanel();
}

/** Apunta que ha salido. entries: [{ booking, gone }] */
async function markPrinted(tipo, entries) {
  if (entries.length === 0) return;
  const fecha = getSelectedDate();
  const turno = zoneStore.currentTurno;
  const now = new Date().toISOString();
  const news = entries.map(({ booking, gone }) => ({
    tenant_id: TENANT_ID, reserva_id: booking.id, fecha, turno, tipo, huella: gone ? GONE : fingerprint(booking), impresa_en: now,
  }));
  const same = (a, b) => a.reserva_id === b.reserva_id && a.turno === b.turno && a.tipo === b.tipo;
  rows = [
    ...(rows || []).filter(r => !news.some(n => same(n, r))),
    ...news.map((n, i) => ({ ...n, booking: { ...entries[i].booking, date: entries[i].booking.date || fecha } })),
  ];
  renderPanel();
  document.dispatchEvent(new CustomEvent('print:updated'));
  if (!shared) return;
  const { error } = await getDB().from('reservas_impresas').upsert(news, { onConflict: 'reserva_id,fecha,turno,tipo' });
  if (!error) return;
  if (isNetworkError(error)) showToast('Impreso, pero sin cobertura: en los demás aparatos seguirá saliendo como pendiente', true);
  else showError('Impreso, pero no se ha podido apuntar', error, 'print');
}

const pending = (tipo) => getPending(tipo, bookingStore.bookings, rows || [], { fecha: getSelectedDate(), turno: zoneStore.currentTurno });

/** 'none' (de este turno no se ha impreso nada) | 'unchanged' | 'new' | 'modified' */
export function getBookingPrintState(booking) {
  if (!booking || booking.status === 'Cancelada') return 'none';
  const printed = (rows || []).filter(r => r.turno === booking.turno);
  if (printed.length === 0) return 'none';
  const own = printed.filter(r => r.reserva_id === booking.id && r.huella !== GONE);
  if (own.length === 0) return 'new';
  return own.some(r => r.huella !== fingerprint(booking)) ? 'modified' : 'unchanged';
}

// ==================== PANEL ====================
const plural = (n, one, many) => (n > 0 ? `${n} ${n === 1 ? one : many}` : '');

function renderPanel() {
  const ready = rows !== null;
  const paper = pending('papel');
  const list = pending('lista');
  const changes = paper.changed.length + paper.gone.length;
  const setCount = (id, count) => {
    const button = byId(`btn-print-${id}`);
    const badge = byId(`print-count-${id}`);
    if (!button || !badge) return;
    badge.textContent = String(count);
    badge.classList.toggle('hidden', !ready || count === 0);
    button.disabled = !ready || count === 0;
  };
  setCount('new', paper.fresh.length);
  setCount('changes', changes);

  const listRows = (rows || []).filter(r => r.tipo === 'lista' && r.turno === zoneStore.currentTurno);
  const stale = list.fresh.length + list.changed.length + list.gone.length;
  const badge = byId('print-pending-badge');
  if (badge) {
    badge.textContent = String(stale);
    badge.classList.toggle('hidden', listRows.length === 0 || stale === 0);
  }

  const summary = byId('print-note');
  if (summary) {
    summary.textContent = [
      ready && paper.fresh.length ? plural(paper.fresh.length, 'reserva nueva', 'reservas nuevas') : '',
      ready && changes ? plural(changes, 'cancelada o cambiada', 'canceladas o cambiadas') : '',
      listRows.length > 0 && stale > 0 ? 'listado antiguo' : '',
    ].filter(Boolean).join(' · ') || (ready ? 'Nada pendiente' : 'Listado del turno');
  }

  const note = byId('print-status-banner');
  if (!note) return;
  const lines = [];
  if (lastTickets) {
    lines.push(`${plural(lastTickets.count, 'papel enviado', 'papeles enviados')} a imprimir a las ${lastTickets.at}. <button type="button" data-action="repeat" class="underline font-semibold min-h-[44px]">Repetir</button>`);
  }
  if (listRows.length > 0) {
    const at = clock(Math.max(...listRows.map(r => Date.parse(r.impresa_en))));
    const what = [plural(list.fresh.length, 'nueva', 'nuevas'), plural(list.changed.length, 'cambiada', 'cambiadas'), plural(list.gone.length, 'que ya no viene', 'que ya no vienen')].filter(Boolean).join(' · ');
    lines.push(stale === 0 ? `Listado de las ${at}, al día.` : `<strong>El listado de las ${at} se ha quedado antiguo:</strong> ${what}.`);
  }
  note.innerHTML = lines.map(l => `<p>${l}</p>`).join('');
  note.classList.toggle('hidden', lines.length === 0);
}

export function initPrint() {
  byId('btn-print')?.addEventListener('click', printList);
  byId('btn-print-list')?.addEventListener('click', printList);
  byId('btn-print-new')?.addEventListener('click', () => {
    printTickets(pending('papel').fresh.map(booking => ({ booking, title: 'Reserva' })));
  });
  byId('btn-print-changes')?.addEventListener('click', () => {
    const { changed, gone } = pending('papel');
    printTickets([
      ...gone.map(booking => ({ booking, gone: true, title: booking.status === 'Cancelada' ? 'Cancelada' : 'Ya no viene en este turno' })),
      ...changed.map(booking => ({ booking, title: 'Cambiada' })),
    ]);
  });
  byId('print-status-banner')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="repeat"]')) sendTickets();
  });

  byId('service-date')?.addEventListener('change', loadPrinted);
  // Al cambiar una reserva se vuelve a mirar: la que se ha ido a otro día ya no está en la lista
  bookingStore.subscribe(() => { renderPanel(); scheduleLoad(); });
  zoneStore.subscribe(() => {
    if (lastTickets && lastTickets.turno !== zoneStore.currentTurno) lastTickets = null;
    renderPanel();
  });
  document.addEventListener('session:closed', reset);
  renderPanel();
}

// ==================== PAPEL DE CADA RESERVA ====================
// Formato provisional: se cambiará por la plantilla del restaurante
function ticketHTML({ booking: b, gone, title }) {
  const moved = gone && b.status !== 'Cancelada';
  const prep = gone ? [] : getPreparation(b, customerStore.findByPhone(b.phone)?.notes).filter(p => !p.fromNotes);
  const notes = gone ? '' : (b.notes || '').trim();
  return `
    <article class="ticket">
      <div class="ticket-head">
        <strong>${escapeHTML(title)}</strong>
        <span>${escapeHTML(formatDateES(getSelectedDate()))} · ${escapeHTML(zoneStore.currentTurno)}</span>
      </div>
      <div class="ticket-main">
        <span class="ticket-time">${escapeHTML(b.time)}</span>
        <span class="ticket-name ${gone ? 'line-through' : ''}">${escapeHTML(b.name)}</span>
        <span class="ticket-pax">${Number(b.pax)} ${Number(b.pax) === 1 ? 'persona' : 'personas'}</span>
      </div>
      <p>${escapeHTML(b.zone)}${gone ? '' : ' · Mesa: ________'}</p>
      ${moved ? `<p><strong>Ahora viene el ${escapeHTML(formatDateES(b.date || getSelectedDate()))}, ${escapeHTML(b.turno)}</strong></p>` : ''}
      ${b.status === 'Pendiente grupo' && !gone ? '<p><strong>Grupo sin confirmar</strong></p>' : ''}
      ${prep.map(p => `<p><strong>${escapeHTML(p.text)}</strong></p>`).join('')}
      ${notes ? `<p>${escapeHTML(notes)}</p>` : ''}
    </article>`;
}

function sendTickets() {
  document.body.classList.add('print-tickets');
  window.addEventListener('afterprint', () => document.body.classList.remove('print-tickets'), { once: true });
  window.print();
}

function printTickets(entries) {
  if (entries.length === 0) return;
  const sorted = [...entries].sort((a, b) => Number(Boolean(b.gone)) - Number(Boolean(a.gone)) || a.booking.time.localeCompare(b.booking.time));
  byId('ticket-sheet').innerHTML = pageHTML(sorted.map(ticketHTML).join(''));
  lastTickets = { count: entries.length, at: clock(), turno: zoneStore.currentTurno };
  markPrinted('papel', entries);
  setTimeout(sendTickets, 150);
}

/** Hoja sin márgenes de navegador (ahí es donde pone la dirección de la web): el margen lo ponen estas filas, que se repiten en cada página. */
export const pageHTML = (content) => `
  <table class="print-page"><thead><tr><td class="print-gap"></td></tr></thead><tfoot><tr><td class="print-gap"></td></tr></tfoot>
  <tbody><tr><td>${content}</td></tr></tbody></table>`;

// ==================== LISTADO DEL TURNO ====================
function formatPrintNotes(booking) {
  const parts = [];
  if (booking.status === 'Pendiente grupo') parts.push('<span class="print-note-alert">Grupo sin confirmar</span>');

  const notes = (booking.notes || '').trim();
  if (notes) {
    parts.push(CRITICAL_NOTE_REGEX.test(notes) ? `<span class="print-note-alert">${escapeHTML(notes)}</span>` : escapeHTML(notes));
  }

  // Lo que ya está escrito en las notas no se repite
  getPreparation(booking, customerStore.findByPhone(booking.phone)?.notes)
    .filter(p => !p.fromNotes)
    .forEach(p => parts.push(`<span class="print-note-alert">${escapeHTML(p.text)}</span>`));

  return parts.join(' ');
}

function printList() {
  const dateStr = getSelectedDate();
  const currentTurno = zoneStore.currentTurno;
  const turnoList = bookingStore.getActiveByTurno(currentTurno);

  byId('print-date').textContent = formatDateES(dateStr);
  byId('print-turno').textContent = currentTurno;
  byId('print-total-pax').textContent = String(turnoList.reduce((acc, b) => acc + b.pax, 0));
  byId('print-total-res').textContent = String(turnoList.length);
  byId('print-timestamp').textContent = `${formatDateES(getLocalDateString())} ${clock()}`;

  byId('print-zones-container').innerHTML = zoneStore.zones.map(z => {
    const zList = turnoList.filter(b => b.zone === z.name).sort((a, b) => a.time.localeCompare(b.time));
    const zPax = zList.reduce((acc, b) => acc + b.pax, 0);

    // Sin reservas: una línea, para ahorrar papel
    if (zList.length === 0) {
      return `
        <div class="zone-print-block border border-gray-400 rounded px-3 py-1.5 flex justify-between items-center text-xs">
          <span class="font-bold">${escapeHTML(z.name)}</span>
          <span>${z.active ? 'Sin reservas' : 'Cerrado'}</span>
        </div>
      `;
    }

    return `
      <div class="zone-print-block border border-black rounded p-2.5">
        <div class="flex justify-between items-center border-b-2 border-black pb-1 mb-2">
          <h2 class="font-black text-sm">${escapeHTML(z.name)}${!z.active ? ' (cerrado)' : ''}</h2>
          <span class="font-bold text-xs">${plural(zList.length, 'reserva', 'reservas')} · ${zPax} personas</span>
        </div>
        <table class="w-full text-xs border-collapse">
          <thead>
            <tr class="border-b border-black text-left">
              <th class="py-1 w-14">Mesa</th>
              <th class="py-1 w-14">Hora</th>
              <th class="py-1">Nombre</th>
              <th class="py-1 w-16 text-center">Personas</th>
              <th class="py-1 pl-3 w-28">Teléfono</th>
              <th class="py-1">Observaciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-300">
            ${zList.map(r => `
              <tr>
                <td class="py-1.5 pr-2"><div class="border border-black h-5 w-11"></div></td>
                <td class="py-1.5 font-bold tabular-nums">${escapeHTML(r.time)}</td>
                <td class="py-1.5 pr-2 font-bold">${escapeHTML(r.name)}</td>
                <td class="py-1.5 text-center font-black tabular-nums">${Number(r.pax)}</td>
                <td class="py-1.5 pl-3 tabular-nums">${escapeHTML(r.phone)}</td>
                <td class="py-1.5">${formatPrintNotes(r)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }).join('');

  const gone = pending('lista').gone.map(booking => ({ booking, gone: true }));
  markPrinted('lista', [...turnoList.map(booking => ({ booking })), ...gone]);
  setTimeout(() => window.print(), 150);
}
