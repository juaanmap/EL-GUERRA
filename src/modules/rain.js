// src/modules/rain.js
import { zoneStore } from '../stores/ZoneStore.js';
import { bookingStore } from '../stores/BookingStore.js';
import { getDB, reloadBookingsAndCustomers } from './auth.js';
import { closeRainModal } from './ui.js';
import { showToast, showError, escapeHTML, syncZoneSelects } from '../utils/dom.js';
import { TENANT_ID } from '../config.js';

export function initRain() {
  zoneStore.subscribe(() => updateRainButton());

  document.getElementById('btn-lluvia')?.addEventListener('click', handleRainToggle);

  document.querySelectorAll('#rain-modal [data-relocate-zone]').forEach(btn => {
    btn.addEventListener('click', () => relocateAllTo(btn.dataset.relocateZone));
  });

  updateRainButton();
}

function updateRainButton() {
  const rainBtn = document.getElementById('btn-lluvia');
  if (!rainBtn) return;
  const anyExteriorActive = zoneStore.getExteriorZones().some(z => z.active);
  if (anyExteriorActive) {
    rainBtn.textContent = 'Modo Lluvia (Cerrar Exterior)';
    rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-200 transition';
  } else {
    rainBtn.textContent = 'Reactivar Exterior (Solo este día)';
    rainBtn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 transition';
  }
}

function getExteriorBookingsForCurrentTurno() {
  const exteriorNames = new Set(zoneStore.getExteriorZones().map(z => z.name));
  return bookingStore.getActiveByTurno(zoneStore.currentTurno).filter(b => exteriorNames.has(b.zone));
}

async function handleRainToggle() {
  const rainBtn = document.getElementById('btn-lluvia');
  if (rainBtn?.disabled) return;

  const selectedDate = document.getElementById('service-date').value;
  const exteriorZones = zoneStore.getExteriorZones();
  if (exteriorZones.length === 0) return;

  const anyActive = exteriorZones.some(z => z.active);
  const newActive = !anyActive;

  const rows = exteriorZones.map(z => ({
    tenant_id: TENANT_ID,
    fecha: selectedDate,
    zona_nombre: z.name,
    cerrada: !newActive
  }));

  if (rainBtn) rainBtn.disabled = true;

  try {
    const db = getDB();
    const { error } = await db.from('cierres_zona').upsert(rows, { onConflict: 'tenant_id,fecha,zona_nombre' });
    if (error) {
      showError('Error actualizando estado de exterior', error, 'rain');
      return;
    }

    zoneStore.setExteriorActive(newActive);
    syncZoneSelects(zoneStore.zones);

    if (!newActive) {
      const affected = getExteriorBookingsForCurrentTurno();
      if (affected.length > 0) {
        document.getElementById('rain-count').textContent = `${affected.length} reservas`;
        document.getElementById('rain-affected-list').innerHTML = affected.map(a => `
          <div class="p-2.5 flex justify-between items-center bg-stone-50">
            <div><strong>${escapeHTML(a.time)} · ${escapeHTML(a.name)}</strong> (${Number(a.pax)} pax)</div>
            <span class="text-sky-700 font-semibold">${escapeHTML(a.zone)}</span>
          </div>
        `).join('');
        document.getElementById('rain-modal')?.classList.remove('hidden');
      } else {
        showToast(`Exterior cerrado para el ${selectedDate}. Sin reservas afectadas en ${zoneStore.currentTurno}.`);
      }
    } else {
      showToast(`Zonas exteriores reactivadas para el ${selectedDate}`);
    }
  } finally {
    if (rainBtn) rainBtn.disabled = false;
  }
}

async function relocateAllTo(targetZone) {
  const affected = getExteriorBookingsForCurrentTurno();
  if (affected.length === 0) {
    closeRainModal();
    return;
  }

  const buttons = document.querySelectorAll('#rain-modal [data-relocate-zone]');
  buttons.forEach(b => { b.disabled = true; });

  try {
    const db = getDB();
    const results = await Promise.all(
      affected.map(b => {
        const updatedNotes = b.notes?.includes('Reubicado lluvia')
          ? b.notes
          : (b.notes ? `${b.notes} · Reubicado lluvia` : 'Reubicado lluvia');
        return db.from('reservas').update({ zona: targetZone, notas: updatedNotes }).eq('id', b.id);
      })
    );

    const firstError = results.find(r => r.error)?.error;
    await reloadBookingsAndCustomers();

    if (firstError) {
      showError('Algunas reservas no pudieron reubicarse', firstError, 'rain');
      return;
    }

    closeRainModal();
    showToast(`${affected.length} reservas movidas a ${targetZone}`);
  } finally {
    buttons.forEach(b => { b.disabled = false; });
  }
}