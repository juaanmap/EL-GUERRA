// src/modules/stock/stockApi.js
import { stockStore } from '../../stores/StockStore.js';
import { showToast, showError } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, TENANT_ID } from '../../config.js';

/** Respuesta esperable del almacén (sin stock, caducado...): se avisa, pero no es un fallo técnico */
function businessError(msg) {
  return Object.assign(new Error(msg), { isBusiness: true });
}

const RPC_TIMEOUT_MS = 10_000;
const AI_TIMEOUT_MS = 14_000;

let _db = null;
let _role = 'sala';
let loadSeq = 0;
let pendingOptimisticOps = 0;
let deferredReload = false;

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 para pruebas en red local HTTP
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function withTimeout(promise, ms = RPC_TIMEOUT_MS, msg = 'Tiempo de espera agotado. Revisa la cobertura en cámara.') {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(msg)), ms);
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

export async function loadStockData(client, role, { force = false } = {}) {
  if (client) _db = client;
  if (role) _role = role;
  if (!_db) return;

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
  ];

  const adminPromises = isAdmin
    ? [
        _db.from('bebidas_proveedores').select('*').eq('tenant_id', TENANT_ID).order('nombre'),
        _db.from('bebidas_costes').select('*').eq('tenant_id', TENANT_ID),
        // Últimos 90 días y, además, todo lo que siga abierto
        _db.from('bebidas_pedidos').select('*').eq('tenant_id', TENANT_ID)
          .or(`fecha_pedido.gte.${ordersSince},fecha_recepcion.gte.${ordersSince},estado.in.(Borrador,Pedido,Parcial)`)
          .order('created_at', { ascending: false }),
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
      showError('No se pudo cargar el stock', err, 'stock');
    }
    return;
  }

  // Descartar respuestas antiguas si llegó una más reciente o empezó un toque optimista
  if (reqId !== loadSeq) return;
  if (!force && pendingOptimisticOps > 0) {
    deferredReload = true;
    return;
  }

  const [resProd, resUbi, resLotes, resFrigos, resMovs, resEvents, resForecast, resProv, resCostes, resPedidos] = results;
  const firstErr = [resProd, resUbi, resLotes, resFrigos, resMovs, resEvents, resProv, resCostes, resPedidos]
    .find(r => r && r.error)?.error;

  if (firstErr) {
    stockStore.setLoading(false);
    showError('Error cargando stock', firstErr, 'stock');
    return;
  }

  stockStore.setAllData({
    role: _role,
    products: resProd.data || [],
    locations: resUbi.data || [],
    batches: resLotes.data || [],
    fridgeStock: resFrigos.data || [],
    movements: resMovs.data || [],
    events: resEvents.data || [],
    forecast: resForecast?.error ? null : (resForecast?.data || null),
    providers: isAdmin ? (resProv?.data || []) : [],
    costs: isAdmin ? (resCostes?.data || []) : [],
    orders: isAdmin ? (resPedidos?.data || []) : [],
  });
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

export async function rpcSalidaRapida({
  producto_id, ubicacion_id, cantidad = 1, motivo = 'salida_barra',
  idempotency_key = generateIdempotencyKey(), skipReload = false
}) {
  const { data, error } = await withTimeout(
    _db.rpc('stock_salida_rapida', {
      p_producto_id: Number(producto_id),
      p_ubicacion_id: Number(ubicacion_id),
      p_cantidad: Number(cantidad),
      p_motivo: motivo,
      p_idempotency_key: idempotency_key,
    })
  );
  if (error) throw new Error(error.message);
  if (data && data.ok === false) throw businessError(data.mensaje || 'Sin stock válido');
  if (!skipReload) await loadStockData(null, null, { force: true });
  return data;
}

export async function rpcMoverPatioCamara({
  producto_id, cantidad = 1,
  idempotency_key = generateIdempotencyKey(), skipReload = false
}) {
  const { data, error } = await withTimeout(
    _db.rpc('stock_mover_patio_camara', {
      p_producto_id: Number(producto_id),
      p_cantidad: Number(cantidad),
      p_idempotency_key: idempotency_key,
    })
  );
  if (error) throw new Error(error.message);
  if (data && data.ok === false) throw businessError(data.mensaje || 'Sin stock en Patio');
  if (!skipReload) await loadStockData(null, null, { force: true });
  return data;
}

export async function rpcFijarConteo({ producto_id, ubicacion_id, cantidad_real, caducidad_defecto = null }) {
  const { data, error } = await withTimeout(
    _db.rpc('stock_fijar_conteo', {
      p_producto_id: Number(producto_id),
      p_ubicacion_id: Number(ubicacion_id),
      p_cantidad_real: Number(cantidad_real),
      p_caducidad_defecto: caducidad_defecto,
    })
  );
  if (error) throw new Error(error.message);
  await loadStockData(null, null, { force: true });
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

export async function createProviderOrder({ proveedor, proveedor_id, estado, notas, lineas, subtotal_eur, iva_eur, total_eur }) {
  const { data, error } = await withTimeout(
    _db.from('bebidas_pedidos').insert({
      tenant_id: TENANT_ID,
      proveedor,
      proveedor_id: proveedor_id || null,
      estado: estado || 'Pedido',
      fecha_pedido: getLocalDateString(),
      notas: notas || '',
      lineas,
      subtotal_eur,
      iva_eur,
      total_eur,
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

export async function saveProductAndCost(productPayload, costPayload) {
  let productId = productPayload.id ? Number(productPayload.id) : null;
  if (productId) {
    const { id, ...rest } = productPayload;
    const { error } = await withTimeout(_db.from('bebidas_productos').update(rest).eq('id', productId));
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await withTimeout(
      _db
        .from('bebidas_productos')
        .insert({ ...productPayload, tenant_id: TENANT_ID, activo: true })
        .select('id')
        .single()
    );
    if (error) throw new Error(error.message);
    productId = data.id;
  }

  if (_role === 'superadmin' && costPayload && productId) {
    const { error: cErr } = await withTimeout(
      _db.from('bebidas_costes').upsert(
        {
          producto_id: productId,
          tenant_id: TENANT_ID,
          precio_caja: Number(costPayload.precio_caja) || 0,
          iva_pct: Number(costPayload.iva_pct ?? 10),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'producto_id' }
      )
    );
    if (cErr) throw new Error(cErr.message);
  }

  await loadStockData(null, null, { force: true });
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

  const items = stockStore.getActiveProducts().map(p => ({
    producto_id: p.id,
    nombre: p.nombre,
    familia: p.familia,
    proveedor: p.proveedor,
    stock_camara: stockStore.getCameraTotal(p.id),
    stock_patio: stockStore.getPatioTotal(p.id),
    minimo_camara: p.stock_minimo_camara,
    borrador_actual: stockStore.getDraftQty(p),
    sugerido_formula: stockStore.getRecommendedBoxes(p),
    precio_caja: stockStore.getProductCost(p.id).precio_caja,
  }));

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
        prevision: stockStore.forecast,
        items,
      }),
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('El Asesor IA no respondió a tiempo (>14s). Inténtalo de nuevo.');
    }
    throw new Error('Sin conexión con el Asesor IA.');
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Error consultando Asesor IA');
  return data.advice;
}