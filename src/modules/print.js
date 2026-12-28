// src/modules/print.js — Hoja A4 de servicio y seguimiento de cambios tras imprimir
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { customerStore } from '../stores/CustomerStore.js';
import { escapeHTML } from '../utils/dom.js';
import { getPreparation } from '../utils/preparation.js';

const CRITICAL_NOTE_REGEX = /(alerg|cel[ií]a|intoleran|sin gluten|lactosa|trona|carrito|cumple|men[uú]|grupo|silla de ruedas|aniversario)/i;

function getSelectedDate() {
  return document.getElementById('service-date')?.value || '';
}

function getSnapshotKey(dateStr, turno) {
  return `elguerra_print_snap_${dateStr}_${turno}`;
}

function bookingFingerprint(b) {
  const prep = getPreparation({ ...b, notes: '' }).map(p => p.text).join('|');
  return `${b.time}|${b.name}|${b.pax}|${b.zone}|${b.status}|${b.notes || ''}${prep && `|${prep}`}`;
}

function readSnapshot(dateStr, turno) {
  if (!dateStr || !turno) return null;
  try {
    const raw = sessionStorage.getItem(getSnapshotKey(dateStr, turno));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSnapshot(dateStr, turno, activeList, timeLabel) {
  if (!dateStr || !turno) return;
  const items = {};
  activeList.forEach(b => {
    items[String(b.id)] = bookingFingerprint(b);
  });
  try {
    sessionStorage.setItem(
      getSnapshotKey(dateStr, turno),
      JSON.stringify({ printedAt: timeLabel, items })
    );
  } catch {
    // Ignorar si sessionStorage no está disponible
  }
}

function formatDateES(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function formatNow() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return {
    time: `${hh}:${mm}`,
    full: `${dd}/${mo}/${yyyy} ${hh}:${mm}`
  };
}

/**
 * Devuelve el estado de una reserva respecto a la última impresión del turno actual:
 * 'none' (aún no se ha impreso este turno) | 'unchanged' | 'new' | 'modified'
 */
export function getBookingPrintState(booking) {
  if (!booking || booking.status === 'Cancelada') return 'none';
  const snap = readSnapshot(getSelectedDate(), zoneStore.currentTurno);
  if (!snap || !snap.items) return 'none';

  const key = String(booking.id);
  if (!(key in snap.items)) return 'new';
  return snap.items[key] === bookingFingerprint(booking) ? 'unchanged' : 'modified';
}

function getPrintDiffSummary() {
  const dateStr = getSelectedDate();
  const turno = zoneStore.currentTurno;
  const snap = readSnapshot(dateStr, turno);
  if (!snap || !snap.items) return null;

  const activeList = bookingStore.getActiveByTurno(turno);
  const activeIds = new Set(activeList.map(b => String(b.id)));

  let added = 0;
  let modified = 0;
  let removed = 0;

  activeList.forEach(b => {
    const key = String(b.id);
    if (!(key in snap.items)) {
      added++;
    } else if (snap.items[key] !== bookingFingerprint(b)) {
      modified++;
    }
  });

  Object.keys(snap.items).forEach(oldId => {
    if (!activeIds.has(oldId)) removed++;
  });

  return {
    printedAt: snap.printedAt,
    added,
    modified,
    removed,
    totalChanges: added + modified + removed
  };
}

function updatePrintStatusUI() {
  const banner = document.getElementById('print-status-banner');
  const badge = document.getElementById('print-pending-badge');
  const diff = getPrintDiffSummary();

  if (!diff) {
    banner?.classList.add('hidden');
    badge?.classList.add('hidden');
    return;
  }

  if (badge) {
    if (diff.totalChanges > 0) {
      badge.textContent = String(diff.totalChanges);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  if (!banner) return;
  banner.classList.remove('hidden');

  if (diff.totalChanges === 0) {
    banner.className = 'rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2';
    banner.innerHTML = `
      <div>
        <strong>Hoja de sala al día</strong> · Última impresión a las <strong>${escapeHTML(diff.printedAt)}</strong> (sin novedades desde entonces).
      </div>
      <button type="button" data-action="reprint" class="underline font-semibold hover:opacity-80">Volver a imprimir</button>
    `;
    return;
  }

  const parts = [];
  if (diff.added > 0) parts.push(`${diff.added} nueva${diff.added > 1 ? 's' : ''}`);
  if (diff.modified > 0) parts.push(`${diff.modified} editada${diff.modified > 1 ? 's' : ''}`);
  if (diff.removed > 0) parts.push(`${diff.removed} cancelada${diff.removed > 1 ? 's' : ''}`);

  banner.className = 'rounded-xl border-2 border-amber-400 bg-amber-50 text-amber-950 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 shadow-sm';
  banner.innerHTML = `
    <div>
      <strong>Cambios tras imprimir (${escapeHTML(diff.printedAt)}):</strong> ${escapeHTML(parts.join(' · '))}. La hoja en sala está desactualizada.
    </div>
    <button type="button" data-action="reprint" class="bg-stone-900 hover:bg-stone-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition">
      Reimprimir A4 actualizada
    </button>
  `;
}

export function initPrint() {
  document.getElementById('btn-print')?.addEventListener('click', preparePrint);

  document.getElementById('print-status-banner')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="reprint"]')) {
      preparePrint();
    }
  });

  document.getElementById('service-date')?.addEventListener('change', updatePrintStatusUI);
  bookingStore.subscribe(updatePrintStatusUI);
  zoneStore.subscribe(updatePrintStatusUI);

  updatePrintStatusUI();
}

function formatPrintNotes(booking) {
  const parts = [];
  if (booking.status === 'Pendiente grupo') {
    parts.push('<span class="print-note-alert">PEND. GRUPO</span>');
  }

  const notes = (booking.notes || '').trim();
  if (notes) {
    if (CRITICAL_NOTE_REGEX.test(notes)) {
      parts.push(`<span class="print-note-alert">! ${escapeHTML(notes)}</span>`);
    } else {
      parts.push(escapeHTML(notes));
    }
  }

  // Lo que ya está escrito en las notas no se repite
  getPreparation(booking, customerStore.findByPhone(booking.phone)?.notes)
    .filter(p => !p.fromNotes)
    .forEach(p => parts.push(`<span class="print-note-alert">${escapeHTML(p.text)}</span>`));

  return parts.join(' ');
}

function preparePrint() {
  const dateStr = getSelectedDate();
  const currentTurno = zoneStore.currentTurno;
  const turnoList = bookingStore.getActiveByTurno(currentTurno);
  const totalPax = turnoList.reduce((acc, b) => acc + b.pax, 0);
  const now = formatNow();

  document.getElementById('print-date').textContent = formatDateES(dateStr);
  document.getElementById('print-turno').textContent = currentTurno;
  document.getElementById('print-total-pax').textContent = String(totalPax);

  const totalResEl = document.getElementById('print-total-res');
  if (totalResEl) totalResEl.textContent = String(turnoList.length);

  const tsEl = document.getElementById('print-timestamp');
  if (tsEl) tsEl.textContent = now.full;

  const tsFooter = document.getElementById('print-timestamp-footer');
  if (tsFooter) tsFooter.textContent = now.full;

  document.getElementById('print-zones-container').innerHTML = zoneStore.zones.map(z => {
    const zList = turnoList
      .filter(b => b.zone === z.name)
      .sort((a, b) => a.time.localeCompare(b.time));
    const zPax = zList.reduce((acc, b) => acc + b.pax, 0);

    // Zona cerrada sin reservas: resumen compacto de 1 línea para ahorrar papel
    if (!z.active && zList.length === 0) {
      return `
        <div class="zone-print-block border border-gray-400 rounded px-3 py-1.5 flex justify-between items-center text-xs">
          <span class="font-bold uppercase">${escapeHTML(z.name)} (${escapeHTML(z.env)})</span>
          <span class="font-bold uppercase">CERRADA EN ESTE SERVICIO</span>
        </div>
      `;
    }

    return `
      <div class="zone-print-block border border-black rounded p-2.5">
        <div class="flex justify-between items-center border-b-2 border-black pb-1 mb-2">
          <h2 class="font-black text-sm uppercase">
            ${escapeHTML(z.name)} (${escapeHTML(z.env)})${!z.active ? ' — [CERRADA]' : ''}
          </h2>
          <span class="font-bold text-xs">${zList.length} reservas · ${zPax} personas</span>
        </div>
        ${zList.length === 0
          ? '<p class="text-xs italic py-1.5">Sin reservas asignadas en este turno.</p>'
          : `<table class="w-full text-xs border-collapse">
              <thead>
                <tr class="border-b border-black text-left">
                  <th class="py-1 w-14">MESA</th>
                  <th class="py-1 w-14">HORA</th>
                  <th class="py-1">NOMBRE</th>
                  <th class="py-1 w-12 text-center">PAX</th>
                  <th class="py-1 w-24">TELÉFONO</th>
                  <th class="py-1">OBSERVACIONES</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-300">
                ${zList.map(r => `
                  <tr>
                    <td class="py-1.5 pr-2"><div class="border border-black h-5 w-11"></div></td>
                    <td class="py-1.5 font-mono font-bold">${escapeHTML(r.time)}</td>
                    <td class="py-1.5 font-bold">${escapeHTML(r.name)}</td>
                    <td class="py-1.5 text-center font-black">${Number(r.pax)}</td>
                    <td class="py-1.5 font-mono text-[11px]">${escapeHTML(r.phone)}</td>
                    <td class="py-1.5">${formatPrintNotes(r)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>`}
      </div>
    `;
  }).join('');

  saveSnapshot(dateStr, currentTurno, turnoList, now.time);
  updatePrintStatusUI();
  document.dispatchEvent(new CustomEvent('print:updated'));

  setTimeout(() => window.print(), 150);
}