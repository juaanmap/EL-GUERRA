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
import { initAuth } from './modules/app/auth.js';
import { initBookings } from './modules/servicio/bookings.js';
import { initStock } from './modules/stock/index.js';
import { initWaitlist } from './modules/servicio/waitlist.js';
import { initCRM } from './modules/clientes/crm.js';
import { initAdmin } from './modules/direccion/admin.js';
import { initGaps } from './modules/servicio/gaps.js';
import { initAgenda } from './modules/servicio/agenda.js';
import { initTeam } from './modules/direccion/equipo.js';
import { initHorarios } from './modules/direccion/horarios.js';
import { initPreparar } from './modules/servicio/preparar.js';
import { initRelevo } from './modules/servicio/relevo.js';
import { initNotificaciones } from './modules/direccion/notificaciones.js';
import { initProblemas } from './modules/app/problemas.js';
import { initHealth } from './modules/direccion/health.js';
import { initServiceClock } from './modules/servicio/serviceClock.js';
import { initShortcuts } from './modules/app/shortcuts.js';
import { initWA } from './modules/direccion/wa.js';
import { initExamen } from './modules/direccion/examen.js';
import { initRespuestas } from './modules/direccion/respuestas.js';
import { initAdminNav } from './modules/direccion/adminNav.js';
import { initExterior } from './modules/servicio/exterior.js';
import { initRain } from './modules/servicio/rain.js';
import { initPrint } from './modules/servicio/print.js';
import { initAvisos } from './modules/servicio/avisos.js';
import { initTiempo } from './modules/servicio/tiempo.js';
import { initVoiceDemo } from './modules/direccion/voiceDemo.js';
import { initGlobalUI } from './modules/app/ui.js';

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