// src/utils/logger.js — Caja negra ligera (errores JS, promesas rotas y avisos de red)
import { getDB, getCurrentUserEmail, getCurrentUserRole } from '../modules/app/auth.js';
import { TENANT_ID } from '../config.js';

const MAX_LOGS_PER_SESSION = 15;
const DEDUPE_WINDOW_MS = 30_000;
const QUEUE_KEY = 'elguerra_logs_pendientes';
const MAX_QUEUED = 30;

let sentCount = 0;
let initialized = false;
let flushing = false;
const recentFingerprints = new Map();

export function getActiveViewName() {
  for (const name of ['servicio', 'stock', 'crm', 'admin']) {
    const el = document.getElementById('view-' + name);
    if (el && !el.classList.contains('hidden')) return name;
  }
  return 'login';
}

export function getDeviceTag() {
  const isMobile = window.innerWidth < 768;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ? 'PWA' : 'Web';
  return `${isMobile ? 'Movil' : 'PC'} · ${standalone} (${window.innerWidth}px)`;
}

/** Quita teléfonos, correos y valores de clientes que a veces incluye Postgres en sus errores. */
export function scrubPersonalData(text) {
  return String(text ?? '')
    .replace(/=\([^)]*\)/g, '=(…)')
    .replace(/[^\s@"'(]+@[^\s@"')]+\.[^\s@"')]+/g, '[correo]')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '[número]');
}

function readQueue() {
  try {
    const list = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeQueue(list) {
  try {
    if (list.length > 0) localStorage.setItem(QUEUE_KEY, JSON.stringify(list.slice(-MAX_QUEUED)));
    else localStorage.removeItem(QUEUE_KEY);
  } catch {
    // Sin espacio o almacenamiento bloqueado: se pierde el registro, no la app
  }
}

function enqueue(row) {
  writeQueue([...readQueue(), { ...row, detalle: { ...row.detalle, sin_red: true, ocurrido_en: new Date().toISOString() } }]);
}

/** Envía lo que se registró sin cobertura. Solo lo del usuario que tiene la sesión abierta. */
async function flushLogQueue() {
  const email = getCurrentUserEmail();
  if (!email || !navigator.onLine || flushing) return;
  const mine = readQueue().filter(r => r.usuario_email === email);
  if (mine.length === 0) return;

  flushing = true;
  try {
    const { error } = await getDB().from('app_logs').insert(mine);
    if (!error) {
      const sent = new Set(mine.map(r => JSON.stringify(r)));
      writeQueue(readQueue().filter(r => !sent.has(JSON.stringify(r))));
    }
  } catch {
    // Se reintenta en la próxima carga
  } finally {
    flushing = false;
  }
}

export async function logAppEvent({ nivel = 'error', origen = 'frontend', mensaje = '', detalle = {} } = {}) {
  try {
    const email = getCurrentUserEmail();
    if (!email) return; // solo con sesión iniciada
    if (sentCount >= MAX_LOGS_PER_SESSION) return;

    const cleanMsg = scrubPersonalData(mensaje || 'Error sin mensaje').slice(0, 400);
    const fingerprint = `${nivel}|${origen}|${cleanMsg}`;
    const now = Date.now();
    const lastSent = recentFingerprints.get(fingerprint);
    if (lastSent && now - lastSent < DEDUPE_WINDOW_MS) return;

    recentFingerprints.set(fingerprint, now);
    sentCount++;

    const row = {
      tenant_id: TENANT_ID,
      nivel,
      origen: String(origen).slice(0, 60),
      mensaje: cleanMsg,
      detalle,
      vista: getActiveViewName(),
      dispositivo: getDeviceTag(),
      usuario_email: email,
      usuario_rol: getCurrentUserRole(),
    };

    if (!navigator.onLine) {
      enqueue(row);
      return;
    }
    const { error, status } = await getDB().from('app_logs').insert(row);
    if (error && !status) enqueue(row); // sin respuesta del servidor
  } catch {
    // El logger nunca debe provocar un segundo error
  }
}

export function initErrorLogger() {
  if (initialized) return;
  initialized = true;

  // Fallos al guardar o cargar que el usuario ha visto en pantalla (showError)
  document.addEventListener('app:error', ({ detail }) => {
    logAppEvent({
      nivel: 'error',
      origen: detail.origen,
      mensaje: `${detail.context}: ${detail.reason}`,
      detalle: detail.code ? { codigo: String(detail.code) } : {},
    });
  });
  document.addEventListener('stores:updated', () => flushLogQueue());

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
        stack: reason instanceof Error ? scrubPersonalData(reason.stack).slice(0, 600) : '',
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