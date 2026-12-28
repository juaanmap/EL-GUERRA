// src/utils/offlineStorage.js — Lo que se guarda en el móvil para trabajar sin cobertura
import { generateUUID } from './uuid.js';

const SNAPSHOT_KEY = 'elguerra_ultimos_datos';
const DEVICE_KEY = 'elguerra_dispositivo';

const memory = new Map(); // respaldo si el navegador no deja guardar

export function readJSON(key, fallback = null) {
  if (memory.has(key)) return memory.get(key);
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Devuelve false si solo se ha podido guardar en memoria (se perdería al cerrar la app). */
export function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    memory.delete(key);
    return true;
  } catch {
    memory.set(key, value);
    return false;
  }
}

export function getDeviceId() {
  let id = readJSON(DEVICE_KEY);
  if (!id) {
    id = generateUUID();
    writeJSON(DEVICE_KEY, id);
  }
  return id;
}

/** Red caída, servidor sin responder o tiempo agotado: se puede reintentar tal cual. */
export function isNetworkError(error) {
  if (!error) return false;
  if (!navigator.onLine || error.isTimeout || error.name === 'AuthRetryableFetchError') return true;
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed|connection was lost|appears to be offline/i
    .test(error.message || '');
}

// ==================== ÚLTIMOS DATOS DE STOCK ====================
export function readSnapshot() {
  const snap = readJSON(SNAPSHOT_KEY);
  return snap?.user?.id && snap.stock ? snap : null;
}

/** Solo stock. De los grupos se guardan fecha y personas, nunca el nombre del cliente. */
export function saveSnapshot(user, stock) {
  if (!user?.id) return;
  const forecast = stock.forecast && {
    ...stock.forecast,
    grupos_destacados: (stock.forecast.grupos_destacados || []).map(({ fecha, turno, personas, zona }) => ({ fecha, turno, personas, zona })),
  };
  const snap = { user, savedAt: new Date().toISOString(), stock: { ...stock, forecast } };
  if (writeJSON(SNAPSHOT_KEY, snap)) return;
  // Sin espacio: mejor sin el historial de gasto que sin stock
  if (!writeJSON(SNAPSHOT_KEY, { ...snap, stock: { ...snap.stock, usage: [], movements: [] } })) memory.delete(SNAPSHOT_KEY);
}

export function clearSnapshot() {
  memory.delete(SNAPSHOT_KEY);
  try {
    localStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // Almacenamiento bloqueado: no había nada guardado
  }
}
