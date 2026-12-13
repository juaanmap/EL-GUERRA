// src/modules/rain.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { getDB } from './auth.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { TENANT_ID } from '../config.js';

let currentTurno = 'Mediodía';

export function initRain() {
  zoneStore.subscribe(() => updateRainButton());
  document.getElementById('btn-lluvia')?.addEventListener('click', handleRainToggle);
  document.querySelector('#rain-modal [onclick="closeRainModal()"]')?.addEventListener('click', closeRainModal);
  document.querySelectorAll('#rain-modal [onclick^="relocateAllTo"]').forEach(btn => {
    btn.addEventListener('click', () => relocateAllTo(btn.dataset.zone));
  });
}

export function setCurrentTurno(turno) {
  currentTurno = turno;
}

function updateRainButton() {
  const rainBtn = document.getElementById('btn-lluvia');
  if (!rainBtn) return;
  const anyExteriorActive = zoneStore.state.zones.some(z => z.env === 'Exterior' && z.active);
  if (anyExteriorActive) {
    rainBtn.textContent = 'Modo Lluvia (Cerrar Exterior)';
    rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-200 transition';
  } else {
    rainBtn.textContent = 'Reactivar Exterior (Solo este día)';
    rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 transition';
  }
}

async function handleRainToggle() {
  const selectedDate = document.getElementById('service-date').value;
  const exteriorZones = zoneStore.state.zones.filter(z => z.env === 'Exterior');
  const anyActive = exteriorZones.some(z => z.active);
  const newState = !anyActive;

  const rows = exteriorZones.map(z => ({
    tenant_id: TENANT_ID, fecha: selectedDate, zona_nombre: z.name, cerrada: !newState
  }));

  const db = getDB();
  const { error } = await db.from('cierres_zona').upsert(rows, { onConflict: 'tenant_id,fecha,zona_nombre' });
  if (error) { showToast('Error actualizando estado de exterior: ' + error.message, true); return; }

  exteriorZones.forEach(z => zoneStore.updateZoneCapacity(z.id, z.capacity)); // triggers reactivity
  zoneStore.state.zones.forEach(z => { if (z.env === 'Exterior') z.active = newState; });
  zoneStore.dispatchEvent(new CustomEvent('change', { detail: zoneStore.state }));

  if (!newState) {
    const affected = bookingStore.getActiveByTurno(currentTurno).filter(
      b => b.zone === 'Terraza' || b.zone === 'Los Toneles'
    );
    if (affected.length > 0) {
      document.getElementById('rain-count').textContent = `${affected.length} reservas`;
      document.getElementById('rain-affected-list').innerHTML = affected.map(a => `
        <div class="p-2.5 flex justify-between items-center bg-stone-50">
          <div><strong>${escapeHTML(a.time)} · ${escapeHTML(a.name)}</strong> (${a.pax} pax)</div>
          <span class="text-sky-700 font-semibold">${escapeHTML(a.zone)}</span>
        </div>
      `).join('');
      document.getElementById('rain-modal').classList.remove('hidden');
    } else {
      showToast(`Exterior cerrado para el ${selectedDate}. Sin reservas afectadas.`);
    }
  } else {
    showToast(`Terraza y Los Toneles reactivados para el ${selectedDate}`);
  }
}

function closeRainModal() {
  document.getElementById('rain-modal').classList.add('hidden');
}

async function relocateAllTo(targetZone) {
  const affected = bookingStore.getActiveByTurno(currentTurno).filter(
    b => b.zone === 'Terraza' || b.zone === 'Los Toneles'
  );

  const oldZones = new Map();
  affected.forEach(b => { oldZones.set(b.id, b.zone); b.zone = targetZone; });
  bookingStore.dispatchEvent(new CustomEvent('change', { detail: bookingStore.state }));

  const db = getDB();
  let hasError = false;
  for (const b of affected) {
    const { error } = await db.from('reservas').update({
      zona: targetZone, notas: b.notes ? `${b.notes} · Reubicado lluvia` : 'Reubicado lluvia'
    }).eq('id', b.id);
    if (error) { hasError = true; showToast('Error reubicando reservas: ' + error.message, true); break; }
  }

  if (hasError) {
    affected.forEach(b => { b.zone = oldZones.get(b.id); });
    bookingStore.dispatchEvent(new CustomEvent('change', { detail: bookingStore.state }));
    return;
  }

  closeRainModal();
  bookingStore.dispatchEvent(new CustomEvent('change', { detail: bookingStore.state }));
  showToast(`Reservas movidas a ${targetZone}`);
}

// Expose globally
window.handleRainToggle = handleRainToggle;
window.closeRainModal = closeRainModal;
window.relocateAllTo = relocateAllTo;