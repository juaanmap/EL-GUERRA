// src/modules/stock/stockApi.js
import { stockStore } from '../../stores/StockStore.js';
import { showToast, showError } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { generateUUID } from '../../utils/uuid.js';
import { getDeviceId, isNetworkError, readJSON, writeJSON, saveSnapshot } from '../../utils/offlineStorage.js';
import { setConnection } from '../app/connection.js';
import { enqueueOp, flushQueue, getPendingOps, isFlushing } from './offlineQueue.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, TENANT_ID } from '../../config.js';

/** Respuesta esperable del almacén (sin stock, caducado...): se avisa, pero no es un fallo técnico */
function businessError(msg) {
  return Object.assign(new Error(msg), { isBusiness: true });
}

const RPC_TIMEOUT_MS = 10_000;
const AI_TIMEOUT_MS = 25_000;

let _db = null;
let _role = 'sala';
let loadSeq = 0;
let pendingOptimisticOps = 0;
let deferredReload = false;

const SYNC_READY_KEY = 'elguerra_sql_sincronizar';
// La función SQL 03 permite guardar sin cobertura conteos y llegadas. Se recuerda para abrir sin red.
let syncReady = readJSON(SYNC_READY_KEY) === true ? true : null; // null = aún no se sabe
let snapshotUser = null;

export const generateIdempotencyKey = generateUUID;

function withTimeout(promise, ms = RPC_TIMEOUT_MS, msg = 'Tiempo de espera agotado. Revisa la cobertura en cámara.') {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(msg), { isTimeout: true })), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function beginOptimisticOp() {
  pendingOptimisticOps++;
}

export function endOptimisticOp({ forceReload = false } = {}) {
  pendingOptimisticOps = Math.max(0, pendingOptimisticOps - 1);
  if (pendingOptimisticOps === 0 && (deferredReload || forceReload)) {
    deferredReload = false;
    loadStockData(null, null, { force: true });
  }
}

export function getPendingOptimisticCount() {
  return pendingOptimisticOps;
}

/** Salidas y conteos de 28 días, por páginas de 1.000 (el tope de Supabase por consulta). */
async function fetchUsage() {
  const since = new Date(Date.now() - 28 * 24 * 3600 * 1000).toISOString();
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await _db
      .from('bebidas_movimientos')
      .select('id, producto_id, cantidad, motivo, detalle, created_at')
      .eq('tenant_id', TENANT_ID)
      .in('motivo', ['salida_barra', 'cuadre_semanal', 'entrada_manual'])
      .gte('created_at', since)
      .order('id')
      .range(from, from + 999);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < 1000) return { data: rows, error: null };
  }
}

/** Cada cifra contada en 28 días, coincida o no. Si falla, solo falta el resumen: el stock carga igual. */
async function fetchCounts() {
  const since = new Date(Date.now() - 28 * 24 * 3600 * 1000).toISOString();
  const { data, error } = await _db
    .from('bebidas_operaciones')
    .select('respuesta')
    .eq('tenant_id', TENANT_ID)
    .eq('operacion', 'conteo')
    .gte('created_at', since)
    .order('id', { ascending: false })
    .limit(1000);
  if (error) return [];
  return data.map(row => row.respuesta).filter(r => r && !r.omitido && Number.isFinite(r.diferencia))
    .map(({ producto_id, ubicacion_id, actual, diferencia, hecho_en }) => ({ producto_id, ubicacion_id, actual, diferencia, hecho_en }));
}

/** Con quién se guardan los últimos datos en este móvil. */
export function setSnapshotUser(user) {
  snapshotUser = user;
}

/** Datos del servidor (o los últimos guardados) más lo apuntado que aún no se ha enviado. */
export function showStockData(role, data) {
  _role = role;
  stockStore.setAllData({ role, ...data });
  getPendingOps().forEach(op => stockStore.applyOp(op));
}

async function checkSyncReady() {
  const { error } = await _db.rpc('stock_sincronizar', {
    p_clave: null, p_dispositivo: getDeviceId(), p_operacion: 'comprobar', p_datos: {},
  });
  if (!error) markSyncReady(true);
  else if (error.code === 'PGRST202') markSyncReady(false);
}

function markSyncReady(ready) {
  if (syncReady === ready) return;
  syncReady = ready;
  writeJSON(SYNC_READY_KEY, ready);
}

/** Conteos y llegadas solo van a la cola si el servidor sabe evitar duplicados. */
export function canQueueCounts() {
  return syncReady === true;
}

/** Apunta algo: se ve al momento, queda guardado en el móvil y se envía en cuanto se pueda. */
export function recordOp(op) {
  const local = stockStore.applyOp(op);
  if (!local.ok) return local;
  const saved = enqueueOp(op);
  syncPendingOps();
  return { ok: true, saved };
}

/** Envía lo guardado y, si se ha podido, vuelve a cargar el stock. */
export async function syncPendingOps() {
  if (!_db || isFlushing() || getPendingOps().length === 0) return;
  await loadStockData(null, null, { force: true });
}

/** Devuelve false si no hay red: en ese caso no merece la pena pedir nada más. */
async function flushPendingOps() {
  if (!navigator.onLine) return false;
  const waiting = getPendingOps().filter(op => Date.now() - op.hecho > 15_000).length;
  loadSeq++; // una carga a medias podría no incluir lo que se envía ahora
  const { sent, retry, serverFailure } = await flushQueue(sendOp);
  if (waiting > 0 && sent > 0) showToast(sent === 1 ? 'Enviado 1 apunte que estaba guardado' : `Enviados ${sent} apuntes que estaban guardados`);
  return !retry || serverFailure;
}

function legacyCall({ tipo, datos, clave }) {
  if (tipo === 'salida') {
    return _db.rpc('stock_salida_rapida', {
      p_producto_id: datos.producto_id, p_ubicacion_id: datos.ubicacion_id, p_cantidad: datos.cantidad,
      p_motivo: datos.motivo, p_idempotency_key: clave,
    });
  }
  return _db.rpc('stock_mover_patio_camara', {
    p_producto_id: datos.producto_id, p_cantidad: datos.cantidad, p_idempotency_key: clave,
  });
}

async function sendOp(op) {
  try {
    let res = null;
    const usesOldFunction = ['salida', 'mover'].includes(op.tipo);
    if (syncReady !== false || !usesOldFunction) {
      res = await withTimeout(_db.rpc('stock_sincronizar', {
        p_clave: op.clave,
        p_dispositivo: getDeviceId(),
        p_operacion: op.tipo,
        p_datos: op.datos,
        p_hace_segundos: Math.max(0, (Date.now() - op.hecho) / 1000),
      }));
      if (!res.error) markSyncReady(true);
      else if (res.error.code === 'PGRST202') {
        markSyncReady(false);
        res = null;
      }
    }
    if (!res && !usesOldFunction) return { retry: true, serverFailure: true };
    if (!res) res = await withTimeout(legacyCall(op));

    const { data, error, status } = res;
    if (error) {
      if (isNetworkError(error) || !status || [401, 408, 429].includes(status)) return { retry: true };
      if (status >= 500) return { retry: true, serverFailure: true };
      return { rejected: error.message };
    }
    if (data?.ok === false) return { rejected: data.mensaje || 'No hay stock' };
    if (data?.ajuste) return { ok: true, notice: `${op.texto}: mientras tanto se apuntó algo desde otro móvil, así que queda en ${data.actual}.` };
    if (data?.revisar) return { ok: true, notice: `${op.texto}: se contó desde otro móvil casi a la vez. Comprueba la cantidad.` };
    return { ok: true };
  } catch (err) {
    return isNetworkError(err) ? { retry: true } : { retry: true, serverFailure: true };
  }
}

export async function loadStockData(client, role, { force = false } = {}) {
  if (client) _db = client;
  if (role) _role = role;
  if (!_db) return;

  // Lo guardado en el móvil va primero; al terminar de enviarse se carga el stock
  if (isFlushing()) return;
  if (getPendingOps().length > 0 && !(await flushPendingOps())) {
    stockStore.setLoading(false);
    setConnection({ failing: true });
    return;
  }

  // Si hay toques optimistas en vuelo, posponemos el refresco de Realtime hasta reconciliar
  if (!force && pendingOptimisticOps > 0) {
    deferredReload = true;
    return;
  }

  const reqId = ++loadSeq;
  const isAdmin = _role === 'superadmin';
  const today = getLocalDateString();
  const ordersSince = getLocalDateString(-90);

  const commonPromises = [
    _db.from('bebidas_productos').select('*').eq('tenant_id', TENANT_ID).order('familia').order('nombre'),
    _db.from('bebidas_ubicaciones').select('*').eq('tenant_id', TENANT_ID).order('orden').order('id'),
    _db.from('bebidas_camara_lotes').select('*').eq('tenant_id', TENANT_ID).gt('cantidad', 0).order('caducidad', { ascending: true }),
    _db.from('bebidas_frigo_stock').select('*').eq('tenant_id', TENANT_ID),
    _db.from('bebidas_movimientos').select('*').eq('tenant_id', TENANT_ID).order('created_at', { ascending: false }).limit(50),
    _db.from('eventos_semana').select('*').eq('tenant_id', TENANT_ID).gte('fecha', today).order('fecha', { ascending: true }),
    _db.rpc('get_prevision_semanal', { p_fecha_inicio: today, p_dias: 7 }),
    fetchUsage(),
  ];

  const adminPromises = isAdmin
    ? [
        _db.from('bebidas_proveedores').select('*').eq('tenant_id', TENANT_ID).order('nombre'),
        // Últimos 90 días y, además, todo lo que siga abierto
        _db.from('bebidas_pedidos').select('*').eq('tenant_id', TENANT_ID)
          .or(`fecha_pedido.gte.${ordersSince},fecha_recepcion.gte.${ordersSince},estado.in.(Borrador,Pedido,Parcial)`)
          .order('created_at', { ascending: false }),
        fetchCounts(),
      ]
    : [];

  let results;
  try {
    results = await withTimeout(
      Promise.all([...commonPromises, ...adminPromises]),
      RPC_TIMEOUT_MS,
      'La carga de stock tardó demasiado. Comprueba tu conexión.'
    );
  } catch (err) {
    if (reqId === loadSeq) {
      stockStore.setLoading(false);
      if (isNetworkError(err)) setConnection({ failing: true });
      else showError('No se pudo cargar el stock', err, 'stock');
    }
    return;
  }

  // Descartar respuestas antiguas si llegó una más reciente o empezó un toque optimista
  if (reqId !== loadSeq) return;
  if (!force && pendingOptimisticOps > 0) {
    deferredReload = true;
    return;
  }

  const [resProd, resUbi, resLotes, resFrigos, resMovs, resEvents, resForecast, resUsage, resProv, resPedidos, counts] = results;
  const firstErr = [resProd, resUbi, resLotes, resFrigos, resMovs, resEvents, resUsage, resProv, resPedidos]
    .find(r => r && r.error)?.error;

  if (firstErr) {
    stockStore.setLoading(false);
    if (isNetworkError(firstErr)) setConnection({ failing: true });
    else showError('Error cargando stock', firstErr, 'stock');
    return;
  }

  const data = {
    products: resProd.data || [],
    locations: resUbi.data || [],
    batches: resLotes.data || [],
    fridgeStock: resFrigos.data || [],
    movements: resMovs.data || [],
    usage: resUsage.data || [],
    counts: counts || [],
    events: resEvents.data || [],
    forecast: resForecast?.error ? null : (resForecast?.data || null),
    providers: isAdmin ? (resProv?.data || []) : [],
    orders: isAdmin ? (resPedidos?.data || []) : [],
  };
  showStockData(_role, data);
  saveSnapshot(snapshotUser && { ...snapshotUser, role: _role }, data);
  setConnection({ failing: false, stockSavedAt: new Date().toISOString() });
  if (syncReady !== true) checkSyncReady().catch(() => {});
}

export async function rpcEntradaLote({ producto_id, ubicacion_id, cantidad, caducidad, motivo = 'entrada_manual' }) {
  const { data, error } = await withTimeout(
    _db.rpc('stock_entrada_lote', {
      p_producto_id: Number(producto_id),
      p_ubicacion_id: Number(ubicacion_id),
      p_cantidad: Number(cantidad),
      p_caducidad: caducidad,
      p_motivo: motivo,
    })
  );
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
  return data;
}

export async function rpcFijarConteo({ producto_id, ubicacion_id, cantidad_real, caducidad_defecto = null, skipReload = false }) {
  const { data, error } = await withTimeout(
    _db.rpc('stock_fijar_conteo', {
      p_producto_id: Number(producto_id),
      p_ubicacion_id: Number(ubicacion_id),
      p_cantidad_real: Number(cantidad_real),
      p_caducidad_defecto: caducidad_defecto,
    })
  );
  if (error) throw new Error(error.message);
  if (!skipReload) await loadStockData(null, null, { force: true });
  return data;
}

export async function rpcRecibirPedido({ pedido_id, ubicacion_id, lineas_recibidas, idempotency_key }) {
  const key = idempotency_key || generateIdempotencyKey();
  const { data, error } = await withTimeout(
    _db.rpc('stock_recibir_pedido', {
      p_pedido_id: Number(pedido_id),
      p_ubicacion_id: Number(ubicacion_id),
      p_lineas_recibidas: lineas_recibidas,
      p_idempotency_key: key,
    })
  );
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
  return data;
}

export async function toggleLotePrioridad(loteId, currentVal, { skipReload = false } = {}) {
  const { error } = await withTimeout(
    _db
      .from('bebidas_camara_lotes')
      .update({ prioridad_barra: !currentVal })
      .eq('id', Number(loteId))
  );
  if (error) throw new Error(error.message);
  if (!skipReload) await loadStockData(null, null, { force: true });
}

export async function addEventoSemana({ fecha, titulo, comensales_extra, notas }) {
  const { error } = await withTimeout(
    _db.from('eventos_semana').insert({
      tenant_id: TENANT_ID,
      fecha,
      titulo,
      comensales_extra: Number(comensales_extra) || 0,
      notas: notas || '',
    })
  );
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
}

export async function deleteEventoSemana(id) {
  const { error } = await withTimeout(_db.from('eventos_semana').delete().eq('id', Number(id)));
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
}

export async function createProviderOrder({ proveedor, proveedor_id, estado, notas, lineas }) {
  const { data, error } = await withTimeout(
    _db.from('bebidas_pedidos').insert({
      tenant_id: TENANT_ID,
      proveedor,
      proveedor_id: proveedor_id || null,
      estado: estado || 'Pedido',
      fecha_pedido: getLocalDateString(),
      notas: notas || '',
      lineas,
    }).select('*').single()
  );
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
  return data;
}

export async function cancelOrder(id) {
  const { error } = await withTimeout(_db.from('bebidas_pedidos').update({ estado: 'Cancelado' }).eq('id', Number(id)));
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
}

export async function saveProvider(payload) {
  if (payload.id) {
    const { id, ...rest } = payload;
    const { error } = await withTimeout(_db.from('bebidas_proveedores').update(rest).eq('id', Number(id)));
    if (error) throw new Error(error.message);
  } else {
    const { error } = await withTimeout(_db.from('bebidas_proveedores').insert({ ...payload, tenant_id: TENANT_ID }));
    if (error) throw new Error(error.message);
  }
  await loadStockData(null, null, { force: true });
}

export async function saveProduct({ id, ...fields }) {
  const { error } = await withTimeout(
    id
      ? _db.from('bebidas_productos').update(fields).eq('id', Number(id))
      : _db.from('bebidas_productos').insert({ ...fields, tenant_id: TENANT_ID, activo: true })
  );
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
}

/** Cambia el mínimo de una o varias bebidas. Si alguna falla, las demás quedan cambiadas y se ve cuáles. */
export async function saveMinimums(changes) {
  try {
    for (const { id, minimo } of changes) {
      const { error } = await withTimeout(
        _db.from('bebidas_productos').update({ stock_minimo_camara: minimo }).eq('id', id).eq('tenant_id', TENANT_ID)
      );
      if (error) throw error;
      stockStore.putProduct({ ...stockStore.getProductById(id), stock_minimo_camara: minimo });
    }
  } finally {
    await loadStockData(null, null, { force: true });
  }
}

/** Alta desde el catálogo, una o varias: entran todas o ninguna, y no recarga el stock. */
export async function addProducts(list) {
  const { data, error } = await withTimeout(
    _db.from('bebidas_productos').insert(list.map(p => ({ ...p, tenant_id: TENANT_ID, activo: true }))).select()
  );
  if (error) throw error;
  data.forEach((row, i) => stockStore.putProduct({ ...list[i], activo: true, ...row }));
}

export async function setProductActive(product, activo) {
  const { error } = await withTimeout(
    _db.from('bebidas_productos').update({ activo }).eq('id', product.id).eq('tenant_id', TENANT_ID)
  );
  if (error) throw error;
  stockStore.putProduct({ ...product, activo });
}

export async function toggleProductActive(productId, nextActive) {
  const { error } = await withTimeout(_db.from('bebidas_productos').update({ activo: nextActive }).eq('id', Number(productId)));
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
}

export async function assignFridgeGuide({ ubicacion_id, producto_id, objetivo }) {
  const { error } = await withTimeout(
    _db.from('bebidas_frigo_stock').upsert(
      {
        tenant_id: TENANT_ID,
        ubicacion_id: Number(ubicacion_id),
        producto_id: Number(producto_id),
        actual: 0,
        objetivo: Math.max(1, Number(objetivo) || 2),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenant_id,ubicacion_id,producto_id' }
    )
  );
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
}

export async function removeFridgeGuide(rowId) {
  const { error } = await withTimeout(_db.from('bebidas_frigo_stock').delete().eq('id', Number(rowId)));
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
}

export async function askStockAdvisor() {
  const { data: { session } } = await _db.auth.getSession();
  if (!session?.access_token) throw new Error('Sesión expirada');

  const items = stockStore.getActiveProducts().map(p => {
    const provider = stockStore.providers.find(pr => stockStore.isProductFromProvider(p, pr));
    const batches = stockStore.getBatchesForProduct(p.id, null, true);
    return {
      producto_id: p.id,
      nombre: p.nombre,
      familia: p.familia,
      unidad: p.unidad,
      proveedor: provider?.nombre || 'Sin proveedor',
      dias_reparto: provider?.dias_reparto || '',
      stock_camara: stockStore.getCameraTotal(p.id),
      stock_patio: stockStore.getTotalValidStock(p.id) - stockStore.getCameraTotal(p.id), // Patio y Enfermería
      en_camino: stockStore.getPendingQty(p.id),
      minimo_camara: Number(p.stock_minimo_camara || 0),
      gasto_semanal_real: stockStore.getWeeklyUse(p.id),
      necesario_por_reservas: stockStore.getDemand(p).paxNeed,
      caducan_en_30_dias: batches.filter(b => b.daysLeft <= 30).reduce((acc, b) => acc + b.cantidad, 0),
      borrador_actual: stockStore.getDraftQty(p),
      sugerido_formula: stockStore.getRecommendedBoxes(p),
      precio_caja: 0, // lo espera la versión anterior de la función; ya no se usan precios
    };
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/stock-advisor`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        fecha: getLocalDateString(),
        dias_desde_conteo: stockStore.daysSinceLastCount(),
        prevision: stockStore.forecast,
        items,
      }),
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('El Asesor IA no respondió a tiempo (25 s). Inténtalo de nuevo.');
    }
    throw new Error('Sin conexión con el Asesor IA.');
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Error consultando Asesor IA');
  return cleanAdvice(data.advice);
}

/** La IA puede inventar o repetir: solo pasan bebidas del catálogo y cantidades razonables. */
function cleanAdvice(advice) {
  const byId = new Map();
  (Array.isArray(advice?.ajustes) ? advice.ajustes : []).forEach(a => {
    const id = Number(a?.producto_id);
    const qty = Math.round(Number(a?.cajas_sugeridas));
    if (stockStore.getProductById(id)?.activo === false || !stockStore.getProductById(id)) return;
    if (!Number.isFinite(qty) || qty < 0 || qty > 999) return;
    byId.set(id, { producto_id: id, cajas_sugeridas: qty, motivo: String(a.motivo || '') });
  });
  return {
    resumen: String(advice?.resumen || ''),
    alertas: (Array.isArray(advice?.alertas) ? advice.alertas : []).map(String).slice(0, 5),
    ajustes: [...byId.values()],
  };
}