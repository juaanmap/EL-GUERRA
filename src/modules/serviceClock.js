// src/modules/serviceClock.js — Pone sola la fecha y el turno que tocan
import { zoneStore } from '../stores/ZoneStore.js';
import { setTurno } from './bookings.js';
import { getCurrentService } from '../utils/schedule.js';

let last = null; // última jornada puesta por la app

/** No cambiar de turno a quien está apuntando una reserva o tiene una ventana abierta. */
function isBusy() {
  const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  const halfDone = ['f-phone', 'f-name'].some(id => document.getElementById(id)?.value.trim());
  const modalOpen = Boolean(document.querySelector('.fixed.inset-0:not(.hidden):not(#auth-screen)'));
  return typing || halfDone || modalOpen;
}

function syncService() {
  const now = getCurrentService();
  if (last && last.date === now.date && last.turno === now.turno) return;
  if (last && isBusy()) return; // se vuelve a mirar en un minuto

  const input = document.getElementById('service-date');
  const pickedByHand = last && input.value !== last.date;
  const previous = last;
  last = now;
  if (pickedByHand) return;

  if (zoneStore.currentTurno !== now.turno) setTurno(now.turno);
  if (input.value !== now.date) {
    input.value = now.date;
    if (previous) input.dispatchEvent(new Event('change')); // al arrancar los datos se cargan después
  }
}

export function initServiceClock() {
  syncService();
  setInterval(syncService, 60_000);
  document.addEventListener('schedule:changed', syncService);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncService();
  });
}
