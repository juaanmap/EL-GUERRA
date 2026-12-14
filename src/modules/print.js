// src/modules/print.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { escapeHTML } from '../utils/dom.js';

export function initPrint() {
  document.querySelector('[onclick="preparePrint()"]')?.addEventListener('click', preparePrint);
}

export function preparePrint() {
  document.getElementById('print-date').textContent = document.getElementById('service-date').value;
  document.getElementById('print-turno').textContent = zoneStore.currentTurno;

  const currentTurno = zoneStore.currentTurno;
  const turnoList = bookingStore.getActiveByTurno(currentTurno);
  const totalPax = turnoList.reduce((acc, b) => acc + b.pax, 0);
  document.getElementById('print-total-pax').textContent = totalPax;

  document.getElementById('print-zones-container').innerHTML = zoneStore.state.zones.map(z => {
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