// src/utils/logger.js — Caja negra ligera (errores JS, promesas rotas y avisos de red)
import { getDB, getCurrentUserEmail, getCurrentUserRole } from '../modules/auth.js';
import { TENANT_ID } from '../config.js';

const MAX_LOGS_PER_SESSION = 15;
const DEDUPE_WINDOW_MS = 30_000;

let sentCount = 0;
let initialized = false;
const recentFingerprints = new Map();

function getActiveViewName() {
  for (const name of ['servicio', 'stock', 'crm', 'admin']) {
    const el = document.getElementById('view-' + name);
    if (el && !el.classList.contains('hidden')) return name;
  }
  return 'login';
}

function getDeviceTag() {
  const isMobile = window.innerWidth < 768;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ? 'PWA' : 'Web';
  return `${isMobile ? 'Movil' : 'PC'} · ${standalone} (${window.innerWidth}px)`;
}

export async function logAppEvent({ nivel = 'error', origen = 'frontend', mensaje = '', detalle = {} } = {}) {
  try {
    const email = getCurrentUserEmail();
    // Solo enviamos si hay sesión iniciada y conexión
    if (!email || !navigator.onLine) return;
    if (sentCount >= MAX_LOGS_PER_SESSION) return;

    const cleanMsg = String(mensaje || 'Error sin mensaje').slice(0, 400);
    const fingerprint = `${nivel}|${origen}|${cleanMsg}`;
    const now = Date.now();
    const lastSent = recentFingerprints.get(fingerprint);
    if (lastSent && now - lastSent < DEDUPE_WINDOW_MS) return;

    recentFingerprints.set(fingerprint, now);
    sentCount++;

    const db = getDB();
    await db.from('app_logs').insert({
      tenant_id: TENANT_ID,
      nivel,
      origen: String(origen).slice(0, 60),
      mensaje: cleanMsg,
      detalle,
      vista: getActiveViewName(),
      dispositivo: getDeviceTag(),
      usuario_email: email,
      usuario_rol: getCurrentUserRole(),
    });
  } catch {
    // El logger nunca debe provocar un segundo error
  }
}

export function initErrorLogger() {
  if (initialized) return;
  initialized = true;

  window.addEventListener('error', (event) => {
    logAppEvent({
      nivel: 'error',
      origen: 'window.onerror',
      mensaje: event.message || 'Error de ejecución JS',
      detalle: {
        archivo: event.filename || '',
        linea: event.lineno || 0,
        columna: event.colno || 0,
      },
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || 'Promesa rechazada');
    logAppEvent({
      nivel: 'error',
      origen: 'unhandledrejection',
      mensaje: msg,
      detalle: {
        stack: reason instanceof Error ? String(reason.stack || '').slice(0, 600) : '',
      },
    });
  });

  // Atajo para probar desde la consola F12
  window.__testLogElGuerra = () =>
    logAppEvent({
      nivel: 'warn',
      origen: 'prueba_manual',
      mensaje: 'Prueba de caja negra desde navegador',
      detalle: { ok: true },
    });
}