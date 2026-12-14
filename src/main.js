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
import { initAuth, handleLogin, handleLogout, handleForcePasswordChange } from './modules/auth.js';
import { initBookings } from './modules/bookings.js';
import { initStock } from './modules/stock.js';
import { initWaitlist } from './modules/waitlist.js';
import { initCRM } from './modules/crm.js';
import { initAdmin } from './modules/admin.js';
import { initWA } from './modules/wa.js';
import { initRain } from './modules/rain.js';
import { initPrint, preparePrint } from './modules/print.js';
import { initGlobalUI } from './modules/ui.js';

// Utils
import { applySavedTheme, toggleDarkMode } from './utils/dom.js';

// Global exports for inline onclick/onsubmit handlers
window.toggleDarkMode = toggleDarkMode;
window.handleLogin = handleLogin;
window.handleLogout = handleLogout;
window.handleForcePasswordChange = handleForcePasswordChange;
window.preparePrint = preparePrint;

// Initialize app
document.addEventListener('DOMContentLoaded', async () => {
  applySavedTheme();
  initGlobalUI();

  // Inicializar listeners y suscripciones ANTES de cargar la sesión y datos
  initBookings();
  initStock();
  initWaitlist();
  initCRM();
  initAdmin();
  initWA();
  initRain();
  initPrint();

  await initAuth();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});

window.__STORES__ = { zoneStore, bookingStore, customerStore, stockStore, waitlistStore };