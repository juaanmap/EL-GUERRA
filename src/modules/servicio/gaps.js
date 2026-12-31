// src/modules/servicio/gaps.js — Al cancelarse una reserva, quién de la lista de espera cabe en ese hueco
import { bookingStore } from '../../stores/BookingStore.js';
import { waitlistStore } from '../../stores/WaitlistStore.js';
import { zoneStore } from '../../stores/ZoneStore.js';
import { promoteWaitlist } from './waitlist.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { cleanPhone } from '../../utils/validation.js';

const MAX_CANDIDATES = 3;

let knownDate = '';
let knownStatus = new Map(); // id -> estado, para detectar también lo que se cancela desde otro sitio
let gapIds = [];

const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Caben en la mesa liberada: primero quien pidió ese salón y luego quien quería una hora más parecida. */
export function getCandidates(booking) {
  if (zoneStore.getZoneByName(booking.zone)?.active === false) return [];
  const distance = (w) => Math.abs(toMinutes(w.time) - toMinutes(booking.time));
  return waitlistStore.getByTurno(booking.turno)
    .filter(w => w.id > 0 && w.pax <= booking.pax)
    .sort((a, b) =>
      Number(b.zone === booking.zone) - Number(a.zone === booking.zone) ||
      distance(a) - distance(b) ||
      a.id - b.id);
}

function trackCancellations() {
  const date = document.getElementById('service-date')?.value || '';
  if (date !== knownDate) {
    knownDate = date;
    knownStatus = new Map();
    gapIds = [];
  }
  const isPast = date < getLocalDateString(-1);
  for (const b of bookingStore.bookings) {
    const before = knownStatus.get(b.id);
    if (!isPast && before && before !== 'Cancelada' && b.status === 'Cancelada') gapIds = [b.id, ...gapIds.filter(id => id !== b.id)];
    knownStatus.set(b.id, b.status);
  }
}

function render() {
  const el = document.getElementById('gap-notice');
  if (!el) return;
  const gap = gapIds
    .map(id => bookingStore.getById(id))
    .filter(b => b?.status === 'Cancelada')
    .map(booking => ({ booking, candidates: getCandidates(booking) }))
    .find(g => g.candidates.length > 0);

  if (!gap) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }

  const { booking, candidates } = gap;
  el.innerHTML = `
    <div class="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2">
      <div>
        <h3 class="font-semibold text-[var(--eg-ink)]">Hueco libre: ${Number(booking.pax)} personas en ${escapeHTML(booking.zone)}</h3>
        <p class="text-sm text-[var(--eg-ink-soft)]">${escapeHTML(booking.turno)}, ${escapeHTML(booking.time)}. En espera ${candidates.length === 1 ? 'cabe' : 'caben'}:</p>
      </div>
      <button type="button" data-gap-action="dismiss" data-id="${Number(booking.id)}" aria-label="Quitar aviso" class="eg-icon-btn shrink-0 w-11 h-11 text-xl">&times;</button>
    </div>
    <div class="divide-y divide-[var(--eg-border)]">
      ${candidates.slice(0, MAX_CANDIDATES).map(w => `
        <div class="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-[var(--eg-ink)]">${escapeHTML(w.name)} · ${Number(w.pax)} pax</p>
            <p class="text-xs text-[var(--eg-ink-soft)]">Pidió ${escapeHTML(w.zone)} a las ${escapeHTML(w.time)}</p>
          </div>
          <div class="flex gap-2 max-sm:w-full">
            <a href="tel:${escapeHTML(cleanPhone(w.phone))}" class="eg-btn-secondary max-sm:flex-1 min-h-[44px] px-3.5 text-sm inline-flex items-center justify-center">Llamar</a>
            <button type="button" data-gap-action="promote" data-id="${Number(booking.id)}" data-wait-id="${Number(w.id)}" class="eg-btn-primary max-sm:flex-1 min-h-[44px] px-3.5 text-sm">Pasar a reservas</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;
  el.classList.remove('hidden');
}

export function initGaps() {
  bookingStore.subscribe(() => {
    trackCancellations();
    render();
  });
  waitlistStore.subscribe(render);
  zoneStore.subscribe(render);

  document.getElementById('gap-notice')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-gap-action]');
    if (!btn) return;
    const bookingId = Number(btn.dataset.id);
    if (btn.dataset.gapAction === 'promote') {
      btn.disabled = true;
      const booking = bookingStore.getById(bookingId);
      const ok = await promoteWaitlist(Number(btn.dataset.waitId), { zone: booking?.zone });
      if (!ok) {
        render();
        return;
      }
    }
    gapIds = gapIds.filter(id => id !== bookingId);
    render();
  });
}
