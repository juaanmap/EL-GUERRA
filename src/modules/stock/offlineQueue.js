// src/modules/stock/offlineQueue.js — Apuntes guardados en el móvil hasta que el servidor los confirma
import { readJSON, writeJSON } from '../../utils/offlineStorage.js';
import { generateUUID } from '../../utils/uuid.js';

const MAX_SERVER_FAILURES = 8;

let userId = '';
let flushing = false;
const pendingKey = () => `elguerra_apuntes:${userId}`;
const noticesKey = () => `elguerra_avisos_apuntes:${userId}`;
const notify = () => document.dispatchEvent(new CustomEvent('stock:queue'));

/** Cada usuario tiene su cola: lo apuntado por uno nunca se envía con el nombre de otro. */
export function setQueueUser(id) {
  userId = id || '';
  notify();
}

export function getPendingOps() {
  return userId ? readJSON(pendingKey(), []) : [];
}

export function isFlushing() {
  return flushing;
}

/** op: { tipo: 'salida'|'mover'|'entrada'|'conteo', texto, datos }. */
export function enqueueOp(op) {
  const saved = writeJSON(pendingKey(), [...getPendingOps(), { ...op, clave: generateUUID(), hecho: Date.now() }]);
  notify();
  return saved;
}

export function getNotices() {
  return userId ? readJSON(noticesKey(), []) : [];
}

export function clearNotices() {
  writeJSON(noticesKey(), []);
  notify();
}

function addNotice(text) {
  writeJSON(noticesKey(), [...getNotices(), text].slice(-20));
}

/**
 * Envía en orden. `send(op)` devuelve { ok }, { retry } (sin red: se para y se queda guardado)
 * o { rejected: motivo } (el servidor dice que no: sale de la cola y queda el aviso).
 */
export async function flushQueue(send) {
  if (flushing || !userId) return { sent: 0, retry: false, serverFailure: false };
  flushing = true;
  const owner = userId;
  let sent = 0;
  let retry = false;
  let serverFailure = false; // hay red, pero el servidor ha fallado con este apunte
  try {
    for (;;) {
      const op = userId === owner ? getPendingOps()[0] : null;
      if (!op) break;
      const res = await send(op);
      if (userId !== owner) break; // se cerró sesión mientras se enviaba; la clave evita duplicados

      if (res.retry) {
        const failures = (op.fallos || 0) + (res.serverFailure ? 1 : 0);
        if (failures < MAX_SERVER_FAILURES) {
          if (failures) {
            writeJSON(pendingKey(), getPendingOps().map(o => (o.clave === op.clave ? { ...o, fallos: failures } : o)));
          }
          retry = true;
          serverFailure = Boolean(res.serverFailure);
          break;
        }
        res.rejected = 'el servidor no lo admite';
      }

      writeJSON(pendingKey(), getPendingOps().filter(o => o.clave !== op.clave));
      if (res.rejected) addNotice(`No se ha guardado: ${op.texto}. ${res.rejected}`);
      else {
        sent++;
        if (res.notice) addNotice(res.notice);
      }
    }
  } finally {
    flushing = false;
    notify();
  }
  return { sent, retry, serverFailure };
}
