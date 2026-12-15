// src/modules/stock.js — Gestión Integral de Bebidas: Pedidos -> Cámara (FEFO) -> Frigoríficos
import { stockStore } from '../stores/StockStore.js';
import { getDB, getCurrentUserEmail } from './auth.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { getLocalDateString } from '../utils/date.js';
import { TENANT_ID } from '../config.js';

const FAMILIAS = ['Cervezas', 'Refrescos', 'Aguas', 'Vinos', 'Destilados', 'Otros'];
let isBusy = false;

export function initStock() {
  stockStore.subscribe(() => renderStockModule());
  setupEventDelegation();
  renderStockModule();
}

export async function loadStockData(client) {
  const db = client || getDB();
  const [resProd, resUbi, resLotes, resFrigos, resPedidos, resMovs] = await Promise.all([
    db.from('bebidas_productos').select('*').eq('tenant_id', TENANT_ID).order('familia').order('nombre'),
    db.from('bebidas_ubicaciones').select('*').eq('tenant_id', TENANT_ID).order('orden').order('id'),
    db.from('bebidas_camara_lotes').select('*').eq('tenant_id', TENANT_ID).gt('cantidad', 0).order('caducidad', { ascending: true }),
    db.from('bebidas_frigo_stock').select('*').eq('tenant_id', TENANT_ID),
    db.from('bebidas_pedidos').select('*').eq('tenant_id', TENANT_ID).order('created_at', { ascending: false }).limit(40),
    db.from('bebidas_movimientos').select('*').eq('tenant_id', TENANT_ID).order('created_at', { ascending: false }).limit(40),
  ]);

  const err = resProd.error || resUbi.error || resLotes.error || resFrigos.error || resPedidos.error || resMovs.error;
  if (err) {
    showToast('Error cargando stock bebidas: ' + err.message, true);
    return;
  }

  stockStore.setAllData({
    products: resProd.data || [],
    locations: resUbi.data || [],
    batches: resLotes.data || [],
    fridgeStock: resFrigos.data || [],
    orders: resPedidos.data || [],
    movements: resMovs.data || [],
  });
}

async function logMovement({ tipo, producto_nombre, cantidad, unidad = 'cajas', detalle = '' }) {
  const db = getDB();
  await db.from('bebidas_movimientos').insert({
    tenant_id: TENANT_ID,
    tipo,
    producto_nombre,
    cantidad,
    unidad,
    detalle,
    usuario: getCurrentUserEmail() || 'sala',
  });
}

// =====================================================================
// OPERACIONES DE BASE DE DATOS (FEFO, REPOSICIÓN, PEDIDOS, CATÁLOGO)
// =====================================================================

async function addDirectCameraBatch(form) {
  const producto_id = Number(form.querySelector('[name="producto_id"]').value);
  const ubicacion_id = Number(form.querySelector('[name="ubicacion_id"]').value);
  const cantidad = parseInt(form.querySelector('[name="cantidad"]').value, 10);
  const caducidad = form.querySelector('[name="caducidad"]').value;

  if (!producto_id || !ubicacion_id || !cantidad || cantidad < 1 || !caducidad) {
    showToast('Rellena producto, cámara, cantidad y caducidad', true);
    return;
  }

  const product = stockStore.getProductById(producto_id);
  const location = stockStore.getLocationById(ubicacion_id);
  const db = getDB();

  // Si ya existe mismo producto + cámara + misma caducidad, sumamos al lote
  const existing = stockStore.batches.find(
    b => b.producto_id === producto_id && b.ubicacion_id === ubicacion_id && b.caducidad === caducidad
  );

  let error;
  if (existing) {
    ({ error } = await db
      .from('bebidas_camara_lotes')
      .update({ cantidad: existing.cantidad + cantidad })
      .eq('id', existing.id));
  } else {
    ({ error } = await db.from('bebidas_camara_lotes').insert({
      tenant_id: TENANT_ID,
      producto_id,
      ubicacion_id,
      cantidad,
      caducidad,
      prioridad_barra: false,
    }));
  }

  if (error) {
    showToast('Error añadiendo lote: ' + error.message, true);
    return;
  }

  await logMovement({
    tipo: 'entrada_manual',
    producto_nombre: product?.nombre || 'Producto',
    cantidad,
    unidad: product?.unidad || 'cajas',
    detalle: `Entrada en ${location?.nombre || 'Cámara'} (cad. ${caducidad})`,
  });

  await loadStockData();
  showToast(`+${cantidad} ${product?.unidad || 'uds'} de ${product?.nombre || ''} en cámara`);
}

async function adjustBatchQty(batchId, delta, isMerma = false) {
  const batch = stockStore.batches.find(b => b.id === Number(batchId));
  if (!batch) return;
  const product = stockStore.getProductById(batch.producto_id);
  const location = stockStore.getLocationById(batch.ubicacion_id);
  const nextQty = batch.cantidad + delta;
  const db = getDB();

  const { error } = nextQty <= 0
    ? await db.from('bebidas_camara_lotes').delete().eq('id', batch.id)
    : await db.from('bebidas_camara_lotes').update({ cantidad: nextQty }).eq('id', batch.id);

  if (error) {
    showToast('Error actualizando lote: ' + error.message, true);
    return;
  }

  if (isMerma) {
    await logMovement({
      tipo: 'merma',
      producto_nombre: product?.nombre || 'Producto',
      cantidad: delta,
      unidad: product?.unidad || 'cajas',
      detalle: `Merma/rotura en ${location?.nombre || 'Cámara'} (cad. ${batch.caducidad})`,
    });
  }

  await loadStockData();
  showToast(isMerma ? 'Merma registrada' : 'Lote actualizado');
}

async function toggleBatchPriority(batchId) {
  const batch = stockStore.batches.find(b => b.id === Number(batchId));
  if (!batch) return;
  const db = getDB();
  const { error } = await db
    .from('bebidas_camara_lotes')
    .update({ prioridad_barra: !batch.prioridad_barra })
    .eq('id', batch.id);

  if (error) {
    showToast('Error actualizando prioridad: ' + error.message, true);
    return;
  }
  await loadStockData();
}

// Descuento FEFO real de Cámara (lotes con caducidad más antigua primero)
async function deductFromCameraFEFO(productId, amountNeeded) {
  const batches = stockStore.getBatchesForProduct(productId);
  const db = getDB();
  let remaining = amountNeeded;
  let actuallyDeducted = 0;

  for (const batch of batches) {
    if (remaining <= 0) break;
    const take = Math.min(batch.cantidad, remaining);
    const left = batch.cantidad - take;

    const { error } = left <= 0
      ? await db.from('bebidas_camara_lotes').delete().eq('id', batch.id)
      : await db.from('bebidas_camara_lotes').update({ cantidad: left }).eq('id', batch.id);

    if (error) throw new Error(error.message);

    remaining -= take;
    actuallyDeducted += take;
  }

  return actuallyDeducted;
}

async function assignProductToFridge(form) {
  const ubicacion_id = stockStore.selectedFridgeId;
  const producto_id = Number(form.querySelector('[name="producto_id"]').value);
  const objetivo = parseInt(form.querySelector('[name="objetivo"]').value, 10);
  const actual = parseInt(form.querySelector('[name="actual"]').value, 10);

  if (!ubicacion_id || !producto_id || !objetivo || objetivo < 1 || Number.isNaN(actual) || actual < 0) {
    showToast('Revisa producto, actual y objetivo', true);
    return;
  }

  const db = getDB();
  const { error } = await db.from('bebidas_frigo_stock').upsert(
    {
      tenant_id: TENANT_ID,
      ubicacion_id,
      producto_id,
      actual,
      objetivo,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'tenant_id,ubicacion_id,producto_id' }
  );

  if (error) {
    showToast('Error guardando en frigorífico: ' + error.message, true);
    return;
  }

  await loadStockData();
  showToast('Bebida configurada en el frigorífico');
}

async function adjustFridgeActual(fridgeRowId, delta) {
  const row = stockStore.fridgeStock.find(f => f.id === Number(fridgeRowId));
  if (!row) return;
  const nextVal = Math.max(0, row.actual + delta);
  const db = getDB();
  const { error } = await db
    .from('bebidas_frigo_stock')
    .update({ actual: nextVal, updated_at: new Date().toISOString() })
    .eq('id', row.id);

  if (error) {
    showToast('Error actualizando frigorífico: ' + error.message, true);
    return;
  }
  await loadStockData();
}

async function removeFridgeRow(fridgeRowId) {
  const db = getDB();
  const { error } = await db.from('bebidas_frigo_stock').delete().eq('id', Number(fridgeRowId));
  if (error) {
    showToast('Error quitando bebida: ' + error.message, true);
    return;
  }
  await loadStockData();
  showToast('Bebida quitada de este frigorífico');
}

async function replenishSingleFridgeRow(fridgeRowId) {
  if (isBusy) return;
  const row = stockStore.fridgeStock.find(f => f.id === Number(fridgeRowId));
  if (!row) return;
  const missing = Math.max(0, row.objetivo - row.actual);
  if (missing === 0) {
    showToast('Este frigorífico ya está lleno');
    return;
  }

  const product = stockStore.getProductById(row.producto_id);
  const fridge = stockStore.getLocationById(row.ubicacion_id);
  const available = stockStore.getCameraTotalForProduct(row.producto_id);

  if (available <= 0) {
    showToast(`No queda stock en Cámara de ${product?.nombre || 'este producto'}. Añádelo a Pedidos.`, true);
    return;
  }

  isBusy = true;
  try {
    const moved = await deductFromCameraFEFO(row.producto_id, missing);
    const db = getDB();
    const { error } = await db
      .from('bebidas_frigo_stock')
      .update({ actual: row.actual + moved, updated_at: new Date().toISOString() })
      .eq('id', row.id);

    if (error) throw new Error(error.message);

    await logMovement({
      tipo: 'reposicion',
      producto_nombre: product?.nombre || 'Producto',
      cantidad: moved,
      unidad: product?.unidad || 'cajas',
      detalle: `Cámara (FEFO) → ${fridge?.nombre || 'Frigo'}`,
    });

    await loadStockData();
    const partialNote = moved < missing ? ` (solo quedaban ${moved} en cámara)` : '';
    showToast(`Repuestas ${moved} ${product?.unidad || 'uds'} de ${product?.nombre} en ${fridge?.nombre}${partialNote}`);
  } catch (err) {
    showToast('Error en reposición: ' + err.message, true);
  } finally {
    isBusy = false;
  }
}

async function replenishWholeFridge(fridgeId) {
  if (isBusy) return;
  const items = stockStore.getFridgeItems(fridgeId).filter(i => i.missing > 0);
  if (items.length === 0) {
    showToast('Este frigorífico ya está completo');
    return;
  }

  const fridge = stockStore.getLocationById(fridgeId);
  isBusy = true;
  let totalMoved = 0;
  let skipped = 0;

  try {
    const db = getDB();
    for (const item of items) {
      const available = stockStore.getCameraTotalForProduct(item.producto_id);
      if (available <= 0) {
        skipped++;
        continue;
      }
      const moved = await deductFromCameraFEFO(item.producto_id, item.missing);
      if (moved > 0) {
        await db
          .from('bebidas_frigo_stock')
          .update({ actual: item.actual + moved, updated_at: new Date().toISOString() })
          .eq('id', item.id);

        await logMovement({
          tipo: 'reposicion',
          producto_nombre: item.product.nombre,
          cantidad: moved,
          unidad: item.product.unidad,
          detalle: `Reposición completa → ${fridge?.nombre || 'Frigo'}`,
        });
        totalMoved += moved;
      }
    }
    await loadStockData();
    if (totalMoved === 0) {
      showToast('Sin stock disponible en Cámara para reponer este frigo', true);
    } else {
      showToast(`${fridge?.nombre}: repuestas ${totalMoved} uds desde Cámara${skipped ? ` (${skipped} sin stock en cámara)` : ''}`);
    }
  } catch (err) {
    showToast('Error reponiendo frigorífico: ' + err.message, true);
  } finally {
    isBusy = false;
  }
}

async function autoGenerateOrders() {
  if (isBusy) return;
  const pendingOrders = stockStore.orders.filter(o => o.estado === 'Borrador' || o.estado === 'Pedido');
  const alreadyOrderedIds = new Set();
  pendingOrders.forEach(o => {
    (o.lineas || []).forEach(l => alreadyOrderedIds.add(Number(l.producto_id)));
  });

  const byProvider = new Map();
  for (const p of stockStore.products) {
    if (!p.activo || alreadyOrderedIds.has(p.id)) continue;
    const inCam = stockStore.getCameraTotalForProduct(p.id);
    const missingFrigos = stockStore.getMissingForProductAcrossFridges(p.id);
    const projectedAfterReplenish = inCam - missingFrigos;

    if (inCam <= p.stock_minimo_camara || projectedAfterReplenish < p.stock_minimo_camara) {
      const target = Math.max(p.stock_minimo_camara * 2, p.stock_minimo_camara + missingFrigos);
      const qtyToOrder = Math.max(1, target - inCam);
      const prov = p.proveedor || 'Distribuidor General';
      if (!byProvider.has(prov)) byProvider.set(prov, []);
      byProvider.get(prov).push({
        producto_id: p.id,
        nombre: p.nombre,
        unidad: p.unidad,
        cantidad_pedida: qtyToOrder,
      });
    }
  }

  if (byProvider.size === 0) {
    showToast('Todo el stock está por encima del mínimo (o ya tiene pedido en curso)');
    return;
  }

  isBusy = true;
  try {
    const db = getDB();
    const today = getLocalDateString();
    for (const [proveedor, lineas] of byProvider.entries()) {
      const { error } = await db.from('bebidas_pedidos').insert({
        tenant_id: TENANT_ID,
        proveedor,
        estado: 'Borrador',
        fecha_pedido: today,
        notas: 'Auto-generado según mínimos de cámara y falta en frigos',
        lineas,
      });
      if (error) throw new Error(error.message);
    }
    await loadStockData();
    showToast(`Generado(s) ${byProvider.size} borrador(es) de pedido por proveedor`);
  } catch (err) {
    showToast('Error generando pedidos: ' + err.message, true);
  } finally {
    isBusy = false;
  }
}

async function createManualOrder(form) {
  const producto_id = Number(form.querySelector('[name="producto_id"]').value);
  const cantidad = parseInt(form.querySelector('[name="cantidad"]').value, 10);
  const notas = form.querySelector('[name="notas"]').value.trim();

  const product = stockStore.getProductById(producto_id);
  if (!product || !cantidad || cantidad < 1) {
    showToast('Selecciona producto y cantidad válida', true);
    return;
  }

  const db = getDB();
  const proveedor = product.proveedor || 'Distribuidor General';

  // Si ya hay un Borrador para ese proveedor, añadimos o sumamos la línea ahí
  const existingDraft = stockStore.orders.find(o => o.estado === 'Borrador' && o.proveedor === proveedor);
  if (existingDraft) {
    const lineas = [...(existingDraft.lineas || [])];
    const lineIdx = lineas.findIndex(l => Number(l.producto_id) === product.id);
    if (lineIdx >= 0) {
      lineas[lineIdx] = { ...lineas[lineIdx], cantidad_pedida: Number(lineas[lineIdx].cantidad_pedida) + cantidad };
    } else {
      lineas.push({ producto_id: product.id, nombre: product.nombre, unidad: product.unidad, cantidad_pedida: cantidad });
    }
    const { error } = await db.from('bebidas_pedidos').update({ lineas }).eq('id', existingDraft.id);
    if (error) {
      showToast('Error añadiendo al borrador: ' + error.message, true);
      return;
    }
  } else {
    const { error } = await db.from('bebidas_pedidos').insert({
      tenant_id: TENANT_ID,
      proveedor,
      estado: 'Borrador',
      fecha_pedido: getLocalDateString(),
      notas,
      lineas: [{ producto_id: product.id, nombre: product.nombre, unidad: product.unidad, cantidad_pedida: cantidad }],
    });
    if (error) {
      showToast('Error creando pedido: ' + error.message, true);
      return;
    }
  }

  await loadStockData();
  showToast(`Añadido ${cantidad} ${product.unidad} de ${product.nombre} al pedido de ${proveedor}`);
}

async function sendOrderWhatsApp(orderId) {
  const order = stockStore.orders.find(o => o.id === Number(orderId));
  if (!order) return;

  const linesText = (order.lineas || [])
    .map(l => `- ${l.cantidad_pedida} ${l.unidad} · ${l.nombre}`)
    .join('\n');

  const msg = `Hola ${order.proveedor}, te paso pedido para Restaurante El Guerra (Granada):\n\n${linesText}${order.notas ? `\n\nNotas: ${order.notas}` : ''}\n\n¡Muchas gracias!`;

  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');

  if (order.estado === 'Borrador') {
    const db = getDB();
    await db.from('bebidas_pedidos').update({ estado: 'Pedido', fecha_pedido: getLocalDateString() }).eq('id', order.id);
    await loadStockData();
  }
  showToast('WhatsApp preparado y pedido marcado como Enviado');
}

async function deleteOrder(orderId) {
  const db = getDB();
  const { error } = await db.from('bebidas_pedidos').delete().eq('id', Number(orderId));
  if (error) {
    showToast('Error borrando pedido: ' + error.message, true);
    return;
  }
  if (stockStore.expandedReceiveOrderId === Number(orderId)) {
    stockStore.setExpandedReceiveOrderId(null);
  }
  await loadStockData();
  showToast('Pedido eliminado');
}

async function confirmReceiveOrder(form) {
  if (isBusy) return;
  const orderId = Number(form.dataset.orderId);
  const order = stockStore.orders.find(o => o.id === orderId);
  if (!order) return;

  const ubicacion_id = Number(form.querySelector('[name="receive_camara"]').value);
  const cameraLoc = stockStore.getLocationById(ubicacion_id);
  const rows = [...form.querySelectorAll('[data-receive-line]')];

  isBusy = true;
  try {
    const db = getDB();
    const updatedLineas = [];
    let totalReceived = 0;

    for (const rowEl of rows) {
      const idx = Number(rowEl.dataset.receiveLine);
      const origLine = (order.lineas || [])[idx];
      if (!origLine) continue;

      const qtyRec = parseInt(rowEl.querySelector('[name="qty_rec"]').value, 10) || 0;
      const caducidad = rowEl.querySelector('[name="cad_rec"]').value || getLocalDateString(180);

      updatedLineas.push({ ...origLine, cantidad_recibida: qtyRec, caducidad });

      if (qtyRec > 0) {
        const existing = stockStore.batches.find(
          b => b.producto_id === Number(origLine.producto_id) && b.ubicacion_id === ubicacion_id && b.caducidad === caducidad
        );
        if (existing) {
          await db.from('bebidas_camara_lotes').update({ cantidad: existing.cantidad + qtyRec }).eq('id', existing.id);
        } else {
          await db.from('bebidas_camara_lotes').insert({
            tenant_id: TENANT_ID,
            producto_id: Number(origLine.producto_id),
            ubicacion_id,
            cantidad: qtyRec,
            caducidad,
            prioridad_barra: false,
          });
        }

        await logMovement({
          tipo: 'entrada_pedido',
          producto_nombre: origLine.nombre,
          cantidad: qtyRec,
          unidad: origLine.unidad || 'cajas',
          detalle: `Albarán #${order.id} (${order.proveedor}) → ${cameraLoc?.nombre || 'Cámara'} (cad. ${caducidad})`,
        });
        totalReceived += qtyRec;
      }
    }

    const { error } = await db
      .from('bebidas_pedidos')
      .update({
        estado: 'Recibido',
        fecha_recepcion: getLocalDateString(),
        lineas: updatedLineas,
      })
      .eq('id', order.id);

    if (error) throw new Error(error.message);

    stockStore.setExpandedReceiveOrderId(null);
    await loadStockData();
    showToast(`Pedido #${order.id} recibido: +${totalReceived} uds entraron en ${cameraLoc?.nombre || 'Cámara'}`);
  } catch (err) {
    showToast('Error recibiendo pedido: ' + err.message, true);
  } finally {
    isBusy = false;
  }
}

async function createProduct(form) {
  const nombre = form.querySelector('[name="nombre"]').value.trim();
  const familia = form.querySelector('[name="familia"]').value;
  const proveedor = form.querySelector('[name="proveedor"]').value.trim() || 'Distribuidor General';
  const unidad = form.querySelector('[name="unidad"]').value;
  const stock_minimo_camara = parseInt(form.querySelector('[name="stock_minimo_camara"]').value, 10) || 4;

  if (!nombre) {
    showToast('Escribe el nombre de la bebida', true);
    return;
  }

  const db = getDB();
  const { error } = await db.from('bebidas_productos').insert({
    tenant_id: TENANT_ID,
    nombre,
    familia,
    proveedor,
    unidad,
    stock_minimo_camara,
    activo: true,
  });

  if (error) {
    showToast('Error creando bebida: ' + error.message, true);
    return;
  }

  await loadStockData();
  showToast(`Bebida añadida al catálogo: ${nombre}`);
}

async function createLocation(form) {
  const nombre = form.querySelector('[name="nombre"]').value.trim();
  const tipo = form.querySelector('[name="tipo"]').value;
  if (!nombre) return;

  const db = getDB();
  const { error } = await db.from('bebidas_ubicaciones').insert({
    tenant_id: TENANT_ID,
    nombre,
    tipo,
    orden: tipo === 'camara' ? 5 : 50,
    activa: true,
  });

  if (error) {
    showToast('Error creando ubicación: ' + error.message, true);
    return;
  }

  await loadStockData();
  showToast(`Ubicación añadida: ${nombre}`);
}

async function deleteProduct(productId) {
  if (!confirm('¿Eliminar esta bebida del catálogo (y sus lotes/frigos asociados)?')) return;
  const db = getDB();
  const { error } = await db.from('bebidas_productos').delete().eq('id', Number(productId));
  if (error) {
    showToast('Error eliminando bebida: ' + error.message, true);
    return;
  }
  await loadStockData();
  showToast('Bebida eliminada');
}

// =====================================================================
// DELEGACIÓN DE EVENTOS (CERO ONCLICK INLINE)
// =====================================================================

function setupEventDelegation() {
  const root = document.getElementById('view-stock');
  if (!root) return;

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stock-action]');
    if (!btn) return;
    const action = btn.dataset.stockAction;

    if (action === 'subtab') stockStore.setActiveTab(btn.dataset.tab);
    else if (action === 'camara-family') stockStore.setCamaraFamily(btn.dataset.family);
    else if (action === 'camara-filter') stockStore.setCamaraFilter(btn.dataset.filter);
    else if (action === 'batch-minus') adjustBatchQty(btn.dataset.id, -1, false);
    else if (action === 'batch-plus') adjustBatchQty(btn.dataset.id, 1, false);
    else if (action === 'batch-merma') adjustBatchQty(btn.dataset.id, -1, true);
    else if (action === 'batch-priority') toggleBatchPriority(btn.dataset.id);
    else if (action === 'select-fridge') stockStore.setSelectedFridgeId(Number(btn.dataset.id));
    else if (action === 'toggle-replenish-sheet') stockStore.setShowReplenishSheet(!stockStore.showReplenishSheet);
    else if (action === 'fridge-minus') adjustFridgeActual(btn.dataset.id, -1);
    else if (action === 'fridge-plus') adjustFridgeActual(btn.dataset.id, 1);
    else if (action === 'fridge-replenish-one') replenishSingleFridgeRow(btn.dataset.id);
    else if (action === 'fridge-replenish-all') replenishWholeFridge(btn.dataset.id);
    else if (action === 'fridge-remove') removeFridgeRow(btn.dataset.id);
    else if (action === 'auto-orders') autoGenerateOrders();
    else if (action === 'order-wa') sendOrderWhatsApp(btn.dataset.id);
    else if (action === 'order-delete') deleteOrder(btn.dataset.id);
    else if (action === 'order-toggle-receive') {
      const id = Number(btn.dataset.id);
      stockStore.setExpandedReceiveOrderId(stockStore.expandedReceiveOrderId === id ? null : id);
    }
    else if (action === 'delete-product') deleteProduct(btn.dataset.id);
  });

  root.addEventListener('input', (e) => {
    if (e.target.id === 'stock-camara-search') {
      stockStore.setCamaraSearch(e.target.value);
    }
  });

  root.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-stock-form]');
    if (!form) return;
    e.preventDefault();
    const kind = form.dataset.stockForm;
    if (kind === 'direct-batch') addDirectCameraBatch(form);
    else if (kind === 'assign-fridge') assignProductToFridge(form);
    else if (kind === 'manual-order') createManualOrder(form);
    else if (kind === 'receive-order') confirmReceiveOrder(form);
    else if (kind === 'new-product') createProduct(form);
    else if (kind === 'new-location') createLocation(form);
  });
}

// =====================================================================
// RENDERIZADO PRINCIPAL Y SUB-VISTAS
// =====================================================================

function renderStockModule() {
  const alertsCount = stockStore.getAlertsCount();
  const badge = document.getElementById('badge-caducidad');
  if (badge) badge.textContent = alertsCount;

  const kpiWrap = document.getElementById('stock-kpi-bar');
  const tabsWrap = document.getElementById('stock-subtabs');
  const contentWrap = document.getElementById('stock-dynamic-content');
  if (!kpiWrap || !tabsWrap || !contentWrap) return;

  const totalCamara = stockStore.batches.reduce((acc, b) => acc + b.cantidad, 0);
  const lowCount = stockStore.getLowStockProducts().length;
  const totalMissingFrigos = stockStore.getTotalMissingAcrossFridges();
  const pendingOrders = stockStore.getPendingOrdersCount();

  kpiWrap.innerHTML = `
    <div class="bg-white rounded-xl border border-stone-200 p-3.5 shadow-sm">
      <p class="text-[11px] font-bold uppercase text-stone-400">Stock en Cámara</p>
      <p class="text-xl font-black text-stone-900 mt-0.5">${totalCamara} <span class="text-xs font-semibold text-stone-500">cajas/uds</span></p>
      <p class="text-[11px] mt-0.5 ${lowCount > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700'}">
        ${lowCount > 0 ? `⚠️ ${lowCount} producto(s) bajo mínimo` : '✓ Mínimos cubiertos'}
      </p>
    </div>
    <div class="bg-white rounded-xl border ${alertsCount > 0 ? 'border-rose-300 bg-rose-50/40' : 'border-stone-200'} p-3.5 shadow-sm">
      <p class="text-[11px] font-bold uppercase text-stone-400">Caducidad Próxima (≤45d)</p>
      <p class="text-xl font-black ${alertsCount > 0 ? 'text-rose-700' : 'text-stone-900'} mt-0.5">${alertsCount} <span class="text-xs font-semibold text-stone-500">lotes</span></p>
      <p class="text-[11px] text-stone-500 mt-0.5">FEFO saca primero lo más viejo</p>
    </div>
    <div class="bg-white rounded-xl border ${totalMissingFrigos > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-stone-200'} p-3.5 shadow-sm">
      <p class="text-[11px] font-bold uppercase text-stone-400">Falta en Frigoríficos</p>
      <p class="text-xl font-black ${totalMissingFrigos > 0 ? 'text-amber-700' : 'text-emerald-700'} mt-0.5">${totalMissingFrigos} <span class="text-xs font-semibold text-stone-500">uds a reponer</span></p>
      <p class="text-[11px] text-stone-500 mt-0.5">${stockStore.getFridges().length} neveras activas</p>
    </div>
    <div class="bg-white rounded-xl border border-stone-200 p-3.5 shadow-sm">
      <p class="text-[11px] font-bold uppercase text-stone-400">Pedidos en Curso</p>
      <p class="text-xl font-black text-stone-900 mt-0.5">${pendingOrders} <span class="text-xs font-semibold text-stone-500">pendientes</span></p>
      <p class="text-[11px] text-stone-500 mt-0.5">Borradores o por recibir</p>
    </div>
  `;

  const tab = stockStore.activeTab;
  const tabBtn = (id, label, count = null) => {
    const active = tab === id;
    return `
      <button type="button" data-stock-action="subtab" data-tab="${id}"
        class="px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
          active ? 'bg-stone-900 text-white shadow' : 'bg-white text-stone-700 hover:bg-stone-200 border border-stone-200'
        }">
        ${label}
        ${count !== null && count > 0 ? `<span class="px-1.5 py-0.5 rounded-full text-[10px] ${active ? 'bg-amber-400 text-stone-950' : 'bg-rose-100 text-rose-800'}">${count}</span>` : ''}
      </button>
    `;
  };

  tabsWrap.innerHTML = `
    ${tabBtn('camara', '📦 Cámara y Caducidades', lowCount + alertsCount)}
    ${tabBtn('frigos', '🧊 Frigoríficos (Barras y Salones)', totalMissingFrigos)}
    ${tabBtn('pedidos', '🚚 Pedidos y Albaranes', pendingOrders)}
    ${tabBtn('catalogo', '⚙️ Catálogo y Movimientos')}
  `;

  if (tab === 'camara') contentWrap.innerHTML = renderCamaraView();
  else if (tab === 'frigos') contentWrap.innerHTML = renderFrigosView();
  else if (tab === 'pedidos') contentWrap.innerHTML = renderPedidosView();
  else contentWrap.innerHTML = renderCatalogoView();
}

function renderCamaraView() {
  const products = stockStore.products.filter(p => p.activo);
  const cameras = stockStore.getCameras();
  const family = stockStore.camaraFamily;
  const filter = stockStore.camaraFilter;
  const search = stockStore.camaraSearch.trim().toLowerCase();

  const filteredProducts = products.filter(p => {
    if (family !== 'TODAS' && p.familia !== family) return false;
    if (search && !p.nombre.toLowerCase().includes(search) && !p.proveedor.toLowerCase().includes(search)) return false;
    const batches = stockStore.getBatchesForProduct(p.id);
    const total = batches.reduce((acc, b) => acc + b.cantidad, 0);
    if (filter === 'BAJO_MIN') return total <= p.stock_minimo_camara;
    if (filter === 'ALERTA_CAD') return batches.some(b => b.daysLeft <= 45);
    return true;
  });

  const productOptions = products
    .map(p => `<option value="${p.id}">${escapeHTML(p.nombre)} (${escapeHTML(p.unidad)})</option>`)
    .join('');
  const cameraOptions = cameras
    .map(c => `<option value="${c.id}">${escapeHTML(c.nombre)}</option>`)
    .join('');

  return `
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm">
      <h3 class="font-bold text-stone-800 text-sm mb-3">+ Entrada Rápida a Cámara (Inventario inicial o compra suelta)</h3>
      <form data-stock-form="direct-batch" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Bebida *</label>
          <select name="producto_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white">${productOptions}</select>
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Cámara *</label>
          <select name="ubicacion_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white">${cameraOptions}</select>
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Cantidad *</label>
          <input type="number" name="cantidad" min="1" max="9999" value="10" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs" />
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Caducidad *</label>
          <input type="date" name="caducidad" value="${getLocalDateString(180)}" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs" />
        </div>
        <button type="submit" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-lg text-xs shadow transition">
          + Meter en Cámara
        </button>
      </form>
    </div>

    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap gap-1.5">
          ${['TODAS', ...FAMILIAS].map(f => `
            <button type="button" data-stock-action="camara-family" data-family="${f}"
              class="px-2.5 py-1 rounded-md text-xs font-semibold ${family === f ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'}">
              ${f === 'TODAS' ? 'Todas' : f}
            </button>
          `).join('')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <input type="text" id="stock-camara-search" value="${escapeHTML(stockStore.camaraSearch)}" placeholder="Buscar bebida o proveedor..."
            class="border border-stone-300 rounded-lg px-3 py-1.5 text-xs w-48 focus:outline-none focus:ring-2 focus:ring-brand-500" />
          <button type="button" data-stock-action="camara-filter" data-filter="TODOS"
            class="px-2.5 py-1.5 rounded-lg text-xs font-semibold ${filter === 'TODOS' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700'}">Todo</button>
          <button type="button" data-stock-action="camara-filter" data-filter="BAJO_MIN"
            class="px-2.5 py-1.5 rounded-lg text-xs font-semibold ${filter === 'BAJO_MIN' ? 'bg-amber-600 text-white' : 'bg-amber-100 text-amber-900'}">Bajo mínimo</button>
          <button type="button" data-stock-action="camara-filter" data-filter="ALERTA_CAD"
            class="px-2.5 py-1.5 rounded-lg text-xs font-semibold ${filter === 'ALERTA_CAD' ? 'bg-rose-600 text-white' : 'bg-rose-100 text-rose-800'}">Caducan pronto</button>
        </div>
      </div>

      ${filteredProducts.length === 0 ? `
        <p class="py-8 text-center text-stone-400 text-sm">No hay productos que coincidan con este filtro.</p>
      ` : `
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${filteredProducts.map(p => {
            const batches = stockStore.getBatchesForProduct(p.id);
            const total = batches.reduce((acc, b) => acc + b.cantidad, 0);
            const isLow = total <= p.stock_minimo_camara;
            const missingFrigos = stockStore.getMissingForProductAcrossFridges(p.id);

            return `
              <div class="border rounded-xl p-3.5 space-y-2.5 ${isLow ? 'border-rose-300 bg-rose-50/30' : 'border-stone-200 bg-white'}">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-stone-100 text-stone-600">${escapeHTML(p.familia)}</span>
                      <h4 class="font-bold text-stone-900 text-sm">${escapeHTML(p.nombre)}</h4>
                    </div>
                    <p class="text-[11px] text-stone-500 mt-0.5">
                      Proveedor: <strong>${escapeHTML(p.proveedor)}</strong> · Mínimo cámara: <strong>${p.stock_minimo_camara}</strong> ${escapeHTML(p.unidad)}
                      ${missingFrigos > 0 ? ` · <span class="text-amber-700 font-semibold">Frigos piden ${missingFrigos}</span>` : ''}
                    </p>
                  </div>
                  <div class="text-right shrink-0">
                    <span class="inline-block text-sm font-black px-2.5 py-1 rounded-lg ${isLow ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-900'}">
                      ${total} ${escapeHTML(p.unidad)}
                    </span>
                  </div>
                </div>

                ${batches.length === 0 ? `
                  <p class="text-xs text-rose-700 bg-rose-100/70 rounded-lg px-2.5 py-1.5 font-semibold">
                    Sin existencias en cámara. Añade un lote arriba o genera un pedido.
                  </p>
                ` : `
                  <div class="space-y-1.5 border-t border-stone-100 pt-2">
                    ${batches.map((b, idx) => {
                      const loc = stockStore.getLocationById(b.ubicacion_id);
                      const urgent = b.daysLeft <= 20;
                      const warn = b.daysLeft > 20 && b.daysLeft <= 45;
                      const badgeCls = urgent
                        ? 'bg-rose-200 text-rose-900'
                        : warn
                        ? 'bg-amber-200 text-amber-900'
                        : 'bg-stone-100 text-stone-700';

                      return `
                        <div class="flex flex-wrap items-center justify-between gap-2 text-xs bg-stone-50 rounded-lg px-2.5 py-1.5 border border-stone-200">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            ${idx === 0 ? `<span class="text-[10px] font-black bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded" title="Primero en salir">FEFO 1º</span>` : ''}
                            <span class="font-bold text-stone-900">${b.cantidad} ${escapeHTML(p.unidad)}</span>
                            <span class="text-stone-500">en ${escapeHTML(loc?.nombre || 'Cámara')}</span>
                            <span class="font-mono text-[11px] px-1.5 py-0.5 rounded font-semibold ${badgeCls}">
                              Cad: ${escapeHTML(b.caducidad)} (${b.daysLeft}d)
                            </span>
                          </div>
                          <div class="flex items-center gap-1">
                            <button type="button" data-stock-action="batch-minus" data-id="${b.id}" class="px-2 py-0.5 rounded bg-white border border-stone-300 hover:bg-stone-200 font-bold">-1</button>
                            <button type="button" data-stock-action="batch-plus" data-id="${b.id}" class="px-2 py-0.5 rounded bg-white border border-stone-300 hover:bg-stone-200 font-bold">+1</button>
                            <button type="button" data-stock-action="batch-merma" data-id="${b.id}" title="Registrar rotura o caducidad" class="px-2 py-0.5 rounded bg-rose-100 hover:bg-rose-200 text-rose-800 font-semibold">Merma</button>
                            <button type="button" data-stock-action="batch-priority" data-id="${b.id}" class="px-2 py-0.5 rounded font-semibold ${b.prioridad_barra ? 'bg-emerald-600 text-white' : 'bg-stone-200 text-stone-700 hover:bg-stone-300'}">
                              ${b.prioridad_barra ? '★ Barra' : 'Priorizar'}
                            </button>
                          </div>
                        </div>
                      `;
                    }).join('')}
                  </div>
                `}
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

function renderFrigosView() {
  const fridges = stockStore.getFridges();
  const selectedId = stockStore.selectedFridgeId;
  const selectedFridge = stockStore.getLocationById(selectedId);
  const fridgeItems = selectedId ? stockStore.getFridgeItems(selectedId) : [];
  const fridgeMissing = fridgeItems.reduce((acc, i) => acc + i.missing, 0);
  const products = stockStore.products.filter(p => p.activo);

  // Hoja de reposición consolidada de TODAS las neveras
  const replenishByFridge = fridges
    .map(f => ({
      fridge: f,
      missingItems: stockStore.getFridgeItems(f.id).filter(i => i.missing > 0),
    }))
    .filter(x => x.missingItems.length > 0);

  return `
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-bold text-stone-800 text-sm">Mapa de Frigoríficos (Barras y Salones)</h3>
          <p class="text-xs text-stone-500">Elige una nevera, ajusta lo que ves con -/+ y pulsa Reponer para descontar automáticamente de Cámara.</p>
        </div>
        <button type="button" data-stock-action="toggle-replenish-sheet"
          class="px-3 py-2 rounded-lg text-xs font-bold transition ${
            stockStore.showReplenishSheet
              ? 'bg-stone-900 text-white'
              : 'bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300'
          }">
          🛒 ${stockStore.showReplenishSheet ? 'Ocultar Hoja de Reposición' : 'Hoja de Reposición (Todas)'}
        </button>
      </div>

      <div class="flex flex-wrap gap-2">
        ${fridges.map(f => {
          const st = stockStore.getFridgeStatus(f.id);
          const isSelected = f.id === selectedId;
          const dot = st.level === 'critical'
            ? 'bg-rose-500'
            : st.level === 'warn'
            ? 'bg-amber-400'
            : st.level === 'ok'
            ? 'bg-emerald-500'
            : 'bg-stone-400';

          return `
            <button type="button" data-stock-action="select-fridge" data-id="${f.id}"
              class="px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition border ${
                isSelected
                  ? 'bg-stone-900 text-white border-stone-900 shadow'
                  : 'bg-stone-50 hover:bg-stone-100 text-stone-800 border-stone-200'
              }">
              <span class="w-2.5 h-2.5 rounded-full ${dot}"></span>
              <span>${escapeHTML(f.nombre)}</span>
              ${st.totalMissing > 0 ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full ${isSelected ? 'bg-amber-400 text-stone-950' : 'bg-amber-100 text-amber-900'}">-${st.totalMissing}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      ${stockStore.showReplenishSheet ? `
        <div class="mt-2 p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2.5">
          <h4 class="font-bold text-amber-950 text-xs uppercase tracking-wide">Carro de Reposición (Qué subir de Cámara a Neveras)</h4>
          ${replenishByFridge.length === 0 ? `
            <p class="text-xs text-emerald-800 font-semibold">✓ Todas las neveras configuradas están llenas.</p>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              ${replenishByFridge.map(({ fridge, missingItems }) => `
                <div class="bg-white rounded-lg border border-amber-200 p-3 space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-xs text-stone-900">${escapeHTML(fridge.nombre)}</span>
                    <button type="button" data-stock-action="fridge-replenish-all" data-id="${fridge.id}"
                      class="text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-md">
                      ⚡ Marcar todo repuesto
                    </button>
                  </div>
                  <ul class="text-xs text-stone-700 space-y-0.5">
                    ${missingItems.map(m => `
                      <li class="flex justify-between">
                        <span>• ${escapeHTML(m.product.nombre)}</span>
                        <strong class="${m.cameraAvailable < m.missing ? 'text-rose-600' : 'text-stone-900'}">
                          +${m.missing} ${escapeHTML(m.product.unidad)} ${m.cameraAvailable < m.missing ? `(Cám: ${m.cameraAvailable})` : ''}
                        </strong>
                      </li>
                    `).join('')}
                  </ul>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      ` : ''}
    </div>

    ${selectedFridge ? `
      <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3">
          <div>
            <h3 class="font-bold text-stone-900 text-base">${escapeHTML(selectedFridge.nombre)}</h3>
            <p class="text-xs text-stone-500">
              ${fridgeItems.length} bebidas asignadas · ${fridgeMissing > 0 ? `Faltan <strong>${fridgeMissing}</strong> uds para llenar` : 'Nevera al 100%'}
            </p>
          </div>
          ${fridgeMissing > 0 ? `
            <button type="button" data-stock-action="fridge-replenish-all" data-id="${selectedFridge.id}"
              class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg shadow transition">
              ⚡ Reponer todo desde Cámara (${fridgeMissing})
            </button>
          ` : ''}
        </div>

        ${fridgeItems.length === 0 ? `
          <p class="py-6 text-center text-stone-400 text-xs">Aún no has asignado bebidas a ${escapeHTML(selectedFridge.nombre)}. Añade las habituales abajo (solo se configura una vez).</p>
        ` : `
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            ${fridgeItems.map(row => {
              const pct = Math.min(100, Math.round((row.actual / row.objetivo) * 100));
              const barColor = row.actual === 0 ? 'bg-rose-500' : row.missing > 0 ? 'bg-amber-500' : 'bg-emerald-500';
              return `
                <div class="border rounded-xl p-3.5 space-y-2.5 ${row.actual === 0 ? 'border-rose-300 bg-rose-50/30' : 'border-stone-200'}">
                  <div class="flex items-start justify-between gap-2">
                    <div>
                      <p class="font-bold text-sm text-stone-900 leading-tight">${escapeHTML(row.product.nombre)}</p>
                      <p class="text-[11px] text-stone-500 mt-0.5">En Cámara: <strong>${row.cameraAvailable}</strong> ${escapeHTML(row.product.unidad)}</p>
                    </div>
                    <button type="button" data-stock-action="fridge-remove" data-id="${row.id}" title="Quitar de este frigo" class="text-stone-400 hover:text-rose-600 text-xs font-bold px-1">&times;</button>
                  </div>

                  <div>
                    <div class="flex justify-between text-xs font-bold mb-1">
                      <span class="text-stone-700">${row.actual} / ${row.objetivo} ${escapeHTML(row.product.unidad)}</span>
                      <span class="${row.missing > 0 ? 'text-amber-700' : 'text-emerald-700'}">${pct}%</span>
                    </div>
                    <div class="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                      <div class="h-full ${barColor} transition-all" style="width:${pct}%"></div>
                    </div>
                  </div>

                  <div class="flex items-center gap-1.5 pt-1">
                    <button type="button" data-stock-action="fridge-minus" data-id="${row.id}"
                      class="flex-1 py-2 rounded-lg bg-stone-100 hover:bg-stone-200 border border-stone-300 font-black text-sm text-stone-800">-1</button>
                    <button type="button" data-stock-action="fridge-plus" data-id="${row.id}"
                      class="flex-1 py-2 rounded-lg bg-stone-100 hover:bg-stone-200 border border-stone-300 font-black text-sm text-stone-800">+1</button>
                    ${row.missing > 0 ? `
                      <button type="button" data-stock-action="fridge-replenish-one" data-id="${row.id}"
                        class="flex-[2] py-2 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow transition">
                        ⚡ Reponer (+${row.missing})
                      </button>
                    ` : `
                      <span class="flex-[2] text-center py-2 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-xs border border-emerald-200">✓ Lleno</span>
                    `}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}

        <form data-stock-form="assign-fridge" class="pt-3 border-t border-stone-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
          <div class="sm:col-span-2">
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Añadir o actualizar bebida en ${escapeHTML(selectedFridge.nombre)}</label>
            <select name="producto_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white">
              ${products.map(p => `<option value="${p.id}">${escapeHTML(p.nombre)} (${escapeHTML(p.unidad)})</option>`).join('')}
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Actual</label>
              <input type="number" name="actual" min="0" value="2" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Objetivo</label>
              <input type="number" name="objetivo" min="1" value="4" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs" />
            </div>
          </div>
          <button type="submit" class="w-full bg-stone-900 hover:bg-stone-700 text-white font-bold py-2 px-3 rounded-lg text-xs transition">
            + Asignar a Frigo
          </button>
        </form>
      </div>
    ` : ''}
  `;
}

function renderPedidosView() {
  const products = stockStore.products.filter(p => p.activo);
  const cameras = stockStore.getCameras();
  const pending = stockStore.orders.filter(o => o.estado === 'Borrador' || o.estado === 'Pedido');
  const received = stockStore.orders.filter(o => o.estado === 'Recibido').slice(0, 10);

  return `
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="font-bold text-stone-800 text-sm">Pedidos a Proveedores y Recepción de Albaranes</h3>
          <p class="text-xs text-stone-500">Genera pedidos automáticos según tus mínimos, envíalos por WhatsApp y mete la mercancía en Cámara en 1 clic.</p>
        </div>
        <button type="button" data-stock-action="auto-orders"
          class="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-4 py-2.5 rounded-lg shadow transition">
          ✨ Auto-generar pedido según mínimos
        </button>
      </div>

      <form data-stock-form="manual-order" class="pt-3 border-t border-stone-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
        <div class="sm:col-span-2">
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Añadir producto a pedido manual</label>
          <select name="producto_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white">
            ${products.map(p => `<option value="${p.id}">${escapeHTML(p.nombre)} — ${escapeHTML(p.proveedor)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Cantidad *</label>
          <input type="number" name="cantidad" min="1" value="6" required class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs" />
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Notas (opcional)</label>
          <div class="flex gap-1.5">
            <input type="text" name="notas" placeholder="Ej: Traer antes de 12h" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs" />
            <button type="submit" class="shrink-0 bg-stone-900 hover:bg-stone-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs">+ Añadir</button>
          </div>
        </div>
      </form>
    </div>

    <div class="space-y-3">
      <h4 class="font-bold text-stone-700 text-xs uppercase tracking-wider px-1">Pedidos Pendientes de Recibir (${pending.length})</h4>
      ${pending.length === 0 ? `
        <div class="bg-white rounded-xl border border-stone-200 p-6 text-center text-stone-400 text-xs">
          No hay pedidos en curso. Pulsa "Auto-generar pedido" o añade productos manualmente arriba.
        </div>
      ` : pending.map(o => {
        const isReceiving = stockStore.expandedReceiveOrderId === o.id;
        const badgeCls = o.estado === 'Pedido' ? 'bg-sky-100 text-sky-900' : 'bg-amber-100 text-amber-900';

        return `
          <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-sm text-stone-900">#${o.id} · ${escapeHTML(o.proveedor)}</span>
                  <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${badgeCls}">${escapeHTML(o.estado)}</span>
                </div>
                <p class="text-[11px] text-stone-500">Fecha: ${escapeHTML(o.fecha_pedido)}${o.notas ? ` · ${escapeHTML(o.notas)}` : ''}</p>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button type="button" data-stock-action="order-wa" data-id="${o.id}"
                  class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition">
                  📲 Enviar WhatsApp
                </button>
                <button type="button" data-stock-action="order-toggle-receive" data-id="${o.id}"
                  class="bg-stone-900 hover:bg-stone-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition">
                  ✅ ${isReceiving ? 'Cerrar Recepción' : 'Recibir Camión'}
                </button>
                <button type="button" data-stock-action="order-delete" data-id="${o.id}"
                  class="bg-stone-100 hover:bg-rose-100 text-stone-600 hover:text-rose-700 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition">
                  Eliminar
                </button>
              </div>
            </div>

            ${!isReceiving ? `
              <ul class="text-xs text-stone-700 grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-stone-50 p-3 rounded-lg border border-stone-200">
                ${(o.lineas || []).map(l => `
                  <li class="flex justify-between">
                    <span>• ${escapeHTML(l.nombre)}</span>
                    <strong>${l.cantidad_pedida} ${escapeHTML(l.unidad || 'cajas')}</strong>
                  </li>
                `).join('')}
              </ul>
            ` : `
              <form data-stock-form="receive-order" data-order-id="${o.id}" class="bg-emerald-50/70 border border-emerald-300 rounded-xl p-3.5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-xs font-bold text-emerald-950">Verifica lo que ha descargado el repartidor y su caducidad:</p>
                  <div class="flex items-center gap-1.5 text-xs">
                    <span class="font-semibold text-stone-700">Meter en:</span>
                    <select name="receive_camara" class="border border-stone-300 rounded-lg px-2 py-1 text-xs bg-white">
                      ${cameras.map(c => `<option value="${c.id}">${escapeHTML(c.nombre)}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <div class="space-y-2">
                  ${(o.lineas || []).map((l, idx) => `
                    <div data-receive-line="${idx}" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-emerald-200 text-xs">
                      <div class="sm:col-span-5 font-semibold text-stone-900">
                        ${escapeHTML(l.nombre)} <span class="text-stone-400">(pedido: ${l.cantidad_pedida})</span>
                      </div>
                      <div class="sm:col-span-3 flex items-center gap-1">
                        <label class="text-[11px] text-stone-500">Recibido:</label>
                        <input type="number" name="qty_rec" min="0" value="${l.cantidad_pedida}" class="w-20 border border-stone-300 rounded px-2 py-1 text-xs font-bold" />
                      </div>
                      <div class="sm:col-span-4 flex items-center gap-1">
                        <label class="text-[11px] text-stone-500">Cad.:</label>
                        <input type="date" name="cad_rec" value="${getLocalDateString(180)}" class="flex-1 border border-stone-300 rounded px-2 py-1 text-xs" />
                      </div>
                    </div>
                  `).join('')}
                </div>
                <div class="flex justify-end">
                  <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2 rounded-lg shadow transition">
                    Confirmar Entrada a Cámara
                  </button>
                </div>
              </form>
            `}
          </div>
        `;
      }).join('')}
    </div>

    ${received.length > 0 ? `
      <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-2">
        <h4 class="font-bold text-stone-700 text-xs uppercase tracking-wider">Últimos Albaranes Recibidos</h4>
        <div class="divide-y divide-stone-100 text-xs">
          ${received.map(o => `
            <div class="py-2 flex flex-wrap justify-between gap-2">
              <div>
                <span class="font-bold text-stone-800">#${o.id} · ${escapeHTML(o.proveedor)}</span>
                <span class="text-stone-500"> — ${(o.lineas || []).map(l => `${l.cantidad_recibida ?? l.cantidad_pedida} ${l.nombre}`).join(', ')}</span>
              </div>
              <span class="font-mono text-emerald-700 font-semibold">Recibido ${escapeHTML(o.fecha_recepcion || o.fecha_pedido)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

function renderCatalogoView() {
  const products = stockStore.products;
  const locations = stockStore.locations;
  const movements = stockStore.movements;

  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
        <h3 class="font-bold text-stone-800 text-sm">Añadir Bebida al Catálogo</h3>
        <form data-stock-form="new-product" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div class="sm:col-span-2">
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Nombre *</label>
            <input type="text" name="nombre" required placeholder="Ej: Tónica Schweppes" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Familia</label>
            <select name="familia" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 bg-white">
              ${FAMILIAS.map(f => `<option value="${f}">${f}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Proveedor</label>
            <input type="text" name="proveedor" placeholder="Ej: Mahou / Coca-Cola" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Unidad</label>
            <select name="unidad" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 bg-white">
              <option value="cajas">cajas</option>
              <option value="barriles">barriles</option>
              <option value="botellas">botellas</option>
              <option value="packs">packs</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Stock Mínimo en Cámara</label>
            <input type="number" name="stock_minimo_camara" min="0" value="5" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5" />
          </div>
          <div class="sm:col-span-2">
            <button type="submit" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 rounded-lg">+ Guardar en Catálogo</button>
          </div>
        </form>
      </div>

      <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
        <h3 class="font-bold text-stone-800 text-sm">Añadir Cámara o Frigorífico</h3>
        <form data-stock-form="new-location" class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end text-xs">
          <div class="sm:col-span-2">
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Nombre *</label>
            <input type="text" name="nombre" required placeholder="Ej: Frigo Barra Interior 2" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Tipo</label>
            <select name="tipo" class="w-full border border-stone-300 rounded-lg px-2.5 py-1.5 bg-white">
              <option value="frigo">Frigorífico</option>
              <option value="camara">Cámara / Almacén</option>
            </select>
          </div>
          <div class="sm:col-span-3">
            <button type="submit" class="w-full bg-stone-900 hover:bg-stone-700 text-white font-bold py-2 rounded-lg">+ Crear Ubicación</button>
          </div>
        </form>
        <div class="pt-2 border-t border-stone-100 flex flex-wrap gap-1.5">
          ${locations.map(l => `
            <span class="text-[11px] px-2 py-0.5 rounded-full border ${l.tipo === 'camara' ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-stone-100 border-stone-200 text-stone-700'}">
              ${l.tipo === 'camara' ? '📦' : '🧊'} ${escapeHTML(l.nombre)}
            </span>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="bg-white rounded-xl border border-stone-200 overflow-hidden shadow-sm">
      <div class="p-3.5 border-b border-stone-200">
        <h3 class="font-bold text-stone-800 text-sm">Catálogo Activo (${products.length} referencias)</h3>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-stone-50 border-b border-stone-200 text-[11px] font-bold uppercase text-stone-500">
              <th class="py-2 px-3">Bebida</th>
              <th class="py-2 px-3">Familia</th>
              <th class="py-2 px-3">Proveedor</th>
              <th class="py-2 px-3 text-center">Mín. Cámara</th>
              <th class="py-2 px-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            ${products.map(p => `
              <tr>
                <td class="py-2 px-3 font-semibold text-stone-900">${escapeHTML(p.nombre)}</td>
                <td class="py-2 px-3 text-stone-600">${escapeHTML(p.familia)}</td>
                <td class="py-2 px-3 text-stone-600">${escapeHTML(p.proveedor)}</td>
                <td class="py-2 px-3 text-center font-bold">${p.stock_minimo_camara} ${escapeHTML(p.unidad)}</td>
                <td class="py-2 px-3 text-right">
                  <button type="button" data-stock-action="delete-product" data-id="${p.id}" class="text-rose-600 hover:underline font-semibold">Borrar</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="bg-white rounded-xl border border-stone-200 overflow-hidden shadow-sm">
      <div class="p-3.5 border-b border-stone-200">
        <h3 class="font-bold text-stone-800 text-sm">Últimos Movimientos (Recepciones, Reposiciones y Mermas)</h3>
      </div>
      <div class="divide-y divide-stone-100 text-xs">
        ${movements.length === 0 ? `
          <p class="p-4 text-center text-stone-400">Aún no hay movimientos registrados.</p>
        ` : movements.map(m => `
          <div class="px-4 py-2 flex flex-wrap justify-between gap-2">
            <div>
              <span class="font-bold text-stone-900">${escapeHTML(m.producto_nombre)}</span>
              <span class="font-mono font-bold mx-1 ${m.cantidad < 0 ? 'text-rose-600' : 'text-emerald-700'}">${m.cantidad > 0 ? '+' : ''}${m.cantidad} ${escapeHTML(m.unidad)}</span>
              <span class="text-stone-600">· ${escapeHTML(m.detalle)}</span>
            </div>
            <span class="text-[11px] text-stone-400 font-mono">${escapeHTML(String(m.created_at || '').slice(0, 16).replace('T', ' '))} · ${escapeHTML(m.usuario || '')}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}