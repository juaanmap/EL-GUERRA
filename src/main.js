// src/main.js — Entry point
import './config.js';
import './styles/main.css';

// Stores
import { zoneStore } from './stores/ZoneStore.js';
import { bookingStore } from './stores/BookingStore.js';
import { customerStore } from './stores/CustomerStore.js';
import { stockStore } from './stores/StockStore.js';
import { waitlistStore } from './stores/WaitlistStore.js';

// Modules
import { initAuth } from './modules/auth.js';
import { initBookings } from './modules/bookings.js';
import { initStock } from './modules/stock/index.js';
import { initWaitlist } from './modules/waitlist.js';
import { initCRM } from './modules/crm.js';
import { initAdmin } from './modules/admin.js';
import { initGaps } from './modules/gaps.js';
import { initAgenda } from './modules/agenda.js';
import { initTeam } from './modules/equipo.js';
import { initHorarios } from './modules/horarios.js';
import { initPreparar } from './modules/preparar.js';
import { initRelevo } from './modules/relevo.js';
import { initNotificaciones } from './modules/notificaciones.js';
import { initProblemas } from './modules/problemas.js';
import { initHealth } from './modules/health.js';
import { initServiceClock } from './modules/serviceClock.js';
import { initShortcuts } from './modules/shortcuts.js';
import { initWA } from './modules/wa.js';
import { initExamen } from './modules/examen.js';
import { initRespuestas } from './modules/respuestas.js';
import { initAdminNav } from './modules/adminNav.js';
import { initExterior } from './modules/exterior.js';
import { initRain } from './modules/rain.js';
import { initPrint } from './modules/print.js';
import { initAvisos } from './modules/avisos.js';
import { initTiempo } from './modules/tiempo.js';
import { initVoiceDemo } from './modules/voiceDemo.js';
import { initGlobalUI } from './modules/ui.js';

// Utils
import { applySavedTheme } from './utils/dom.js';
import { initErrorLogger } from './utils/logger.js';

document.addEventListener('DOMContentLoaded', async () => {
  initErrorLogger();
  applySavedTheme();
  initGlobalUI();

  // Registrar listeners de todos los módulos ANTES de descargar datos en initAuth()
  initBookings();
  initStock();
  initWaitlist();
  initCRM();
  initAdmin();
  initWA();
  initExamen();
  initRespuestas();
  initAdminNav();
  initRain();
  initExterior();
  initPrint();
  initAvisos();
  initVoiceDemo();
  initGaps();
  initPreparar();
  initHorarios();
  initAgenda();
  initTeam();
  initRelevo();
  initHealth();
  initNotificaciones();
  initProblemas();
  initTiempo();
  initShortcuts();
  initServiceClock();

  // La app queda guardada en el móvil para abrir sin cobertura (en desarrollo estorbaría)
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
    navigator.storage?.persist?.().catch(() => {});
  }

  await initAuth();
});

if (import.meta.env.DEV) {
  window.__STORES__ = { zoneStore, bookingStore, customerStore, stockStore, waitlistStore };
}