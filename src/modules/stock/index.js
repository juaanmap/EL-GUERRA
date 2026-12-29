// src/modules/stock/index.js — Stock: apuntar, lista semanal, proveedores y guía de frigos
import { pageHTML } from '../print.js';
import { stockStore } from '../../stores/StockStore.js';
import {
  generateIdempotencyKey,
  beginOptimisticOp,
  endOptimisticOp,
  getPendingOptimisticCount,
  loadStockData,
  rpcEntradaLote,
  recordOp,
  canQueueCounts,
  rpcFijarConteo,
  rpcRecibirPedido,
  toggleLotePrioridad,
  addEventoSemana,
  deleteEventoSemana,
  createProviderOrder,
  cancelOrder,
  saveProvider,
  saveProduct,
  saveMinimums,
  toggleProductActive,
  addProducts,
  setProductActive,
  assignFridgeGuide,
  removeFridgeGuide,
  askStockAdvisor,
} from './stockApi.js';
import { renderApuntarView, renderApuntarListHTML, renderSheetHTML, countSaveLabel } from './viewApuntar.js';
import { renderAlmacenView, renderAlmacenListHTML } from './viewAlmacen.js';
import { renderConteoView, getCountProducts, countKey } from './viewConteo.js';
import { drinkArt } from '../../utils/drinkArt.js';
import { renderResumenView, getCountSummary, getMinimumChanges } from './viewResumen.js';
import { renderListaView, buildListText, buildPrintHTML } from './viewLista.js';
import { renderProveedoresView, productFormHTML } from './viewProveedores.js';
import { renderCatalogoView, renderCatalogListHTML, findOwn, getMissing } from './viewCatalogo.js';
import { renderFrigosView } from './viewFrigos.js';
import { closeModal } from '../ui.js';
import { isDisconnected } from '../connection.js';
import { isNetworkError } from '../../utils/offlineStorage.js';
import { showToast, showError } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { debounce, normalizeText } from '../../utils/text.js';

const COUNT_KEY = 'elguerra_conteo_a_medias';
const applyAlmacenSearch = debounce((value) => stockStore.setAlmacenSearch(value));

let isBusy = false;
let lastRenderedTab = null;
let sheetProductId = null;
let countStep = null; // { locId, index }: por dónde va el conteo; null = eligiendo sitio
let summary = null; // { day } mientras se mira el resumen del conteo; sin day, el último
let catalog = null; // { query, provider, busy } mientras se añaden y quitan bebidas
let classic = localStorageFlag(); // la pantalla de antes, mientras se prueba la nueva
const countDraft = loadCountDraft(); // "producto:ubicación" -> cantidad escrita

function localStorageFlag() {
  try { return localStorage.getItem('elguerra_stock_clasico') === '1'; } catch { return false; }
}

function goToCount(step) {
  countStep = step;
  renderStockModule(true);
  window.scrollTo({ top: 0 });
  if (step) document.getElementById('count-value')?.focus({ preventScroll: true });
}

/** La siguiente bebida del sitio; al acabar, otra vez a elegir sitio. */
function nextCount() {
  const last = getCountProducts(countStep.locId).length - 1;
  goToCount(countStep.index < last ? { ...countStep, index: countStep.index + 1 } : null);
}

/** Un conteo a medias se conserva si se cierra la app, pero solo durante el mismo día. */
function loadCountDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(COUNT_KEY) || 'null');
    if (saved?.fecha === getLocalDateString() && Array.isArray(saved.datos)) return new Map(saved.datos);
  } catch {
    // Guardado ilegible: se empieza de cero
  }
  return new Map();
}

function persistCountDraft() {
  try {
    if (countDraft.size === 0) localStorage.removeItem(COUNT_KEY);
    else localStorage.setItem(COUNT_KEY, JSON.stringify({ fecha: getLocalDateString(), datos: [...countDraft] }));
  } catch {
    // Sin almacenamiento: el conteo sigue en memoria
  }
}

export function initStock() {
  stockStore.subscribe(() => renderStockModule());
  document.addEventListener('modal:closed', (e) => {
    if (e.detail?.modal === 'stock-sheet') sheetProductId = null;
  });
  setupDelegation();
  renderStockModule();
}

function renderSkeleton(tabsWrap, contentWrap) {
  tabsWrap.innerHTML = '<div class="h-12 bg-[var(--eg-surface-hover)] rounded-xl animate-pulse"></div>';
  contentWrap.innerHTML = Array.from({ length: 6 })
    .map(() => '<div class="h-16 bg-[var(--eg-surface-muted)] border border-[var(--eg-border)] rounded-xl animate-pulse"></div>')
    .join('');
}

function renderTabs() {
  const isAdmin = stockStore.isSuperadmin();
  const tabs = [
    ['apuntar', 'Almacén'],
    ...(isAdmin ? [['lista', 'Lista'], ['proveedores', 'Proveedores']] : []),
    ['frigos', 'Frigos'],
  ];
  return `
    <div class="flex gap-1 p-1 rounded-xl bg-[var(--eg-surface-muted)] border border-[var(--eg-border)]">
      ${tabs.map(([id, label]) => {
        const active = stockStore.activeTab === id;
        return `
          <button type="button" data-stock-action="subtab" data-tab="${id}" aria-pressed="${active}"
            class="flex-auto min-h-[44px] px-2 rounded-lg text-sm font-semibold ${
              active ? 'bg-[var(--eg-accent)] text-white' : 'text-[var(--eg-ink-soft)] hover:bg-[var(--eg-surface-hover)]'
            }">${label}</button>
        `;
      }).join('')}
    </div>
  `;
}

function isTyping(container) {
  const el = document.activeElement;
  return Boolean(el && container.contains(el) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName));
}

function renderSheet(force = false) {
  const modal = document.getElementById('stock-sheet-modal');
  const body = document.getElementById('stock-sheet-body');
  if (!modal || !body) return;
  const product = sheetProductId === null ? null : stockStore.getProductById(sheetProductId);
  if (!product) {
    modal.classList.add('hidden');
    return;
  }
  if (!force && isTyping(body)) return;

  const openIndexes = [...body.querySelectorAll('details')].map(d => d.open);
  body.innerHTML = renderSheetHTML(product) + (stockStore.isSuperadmin() ? `
    <details class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">Cambiar o quitar esta bebida</summary>
      ${productFormHTML(product)}
    </details>` : '');
  if (!modal.classList.contains('hidden')) {
    body.querySelectorAll('details').forEach((d, i) => { d.open = Boolean(openIndexes[i]); });
  }
  modal.classList.remove('hidden');
}

function renderStockModule(force = false) {
  const alertsCount = stockStore.getAlertsCount();
  const badge = document.getElementById('badge-caducidad');
  const mobBadge = document.getElementById('mobile-badge-caducidad');
  if (badge) badge.textContent = alertsCount;
  if (mobBadge) {
    mobBadge.textContent = alertsCount;
    mobBadge.classList.toggle('hidden', alertsCount === 0);
  }

  const tabsWrap = document.getElementById('stock-subtabs');
  const contentWrap = document.getElementById('stock-dynamic-content');
  if (!tabsWrap || !contentWrap) return;

  if (stockStore.loading) {
    lastRenderedTab = null;
    renderSkeleton(tabsWrap, contentWrap);
    renderSheet(true);
    return;
  }

  tabsWrap.innerHTML = renderTabs();
  renderSheet(force);

  const tab = stockStore.activeTab;
  if (tab !== 'apuntar' || !stockStore.isSuperadmin()) catalog = null;
  if (catalog && document.getElementById('stock-catalog-list')) {
    // Solo la lista: así no se pierde lo escrito ni el proveedor elegido
    document.getElementById('stock-catalog-list').innerHTML = renderCatalogListHTML(catalog.query, catalog.busy);
    return;
  }
  if (!force && tab === lastRenderedTab && document.activeElement?.id === 'stock-almacen-search') {
    document.getElementById('stock-almacen-list').innerHTML = classic ? renderApuntarListHTML(countDraft) : renderAlmacenListHTML();
    return;
  }
  if (!force && tab === lastRenderedTab && isTyping(contentWrap)) return;

  const openDetails = tab === lastRenderedTab
    ? [...contentWrap.querySelectorAll('details')].map(d => d.open)
    : [];
  lastRenderedTab = tab;
  if (tab !== 'lista') summary = null;
  if (summary) contentWrap.innerHTML = renderResumenView(summary.day);
  else if (tab === 'lista') contentWrap.innerHTML = renderListaView();
  else if (tab === 'proveedores') contentWrap.innerHTML = renderProveedoresView();
  else if (tab === 'frigos') contentWrap.innerHTML = renderFrigosView();
  else if (catalog) contentWrap.innerHTML = renderCatalogoView(catalog.query, catalog.busy);
  else if (classic) contentWrap.innerHTML = renderApuntarView(countDraft);
  else if (stockStore.counting) {
    if (countStep && !getCountProducts(countStep.locId)[countStep.index]) countStep = null;
    contentWrap.innerHTML = renderConteoView(countDraft, countStep);
  } else contentWrap.innerHTML = renderAlmacenView();

  // Los desplegables abiertos siguen abiertos si la vista conserva su estructura
  const details = contentWrap.querySelectorAll('details');
  if (details.length === openDetails.length) details.forEach((d, i) => { d.open = openDetails[i]; });
}

function buildWhatsAppLink(provider, lines) {
  const phone = String(provider.telefono_wa || '').replace(/\D/g, '');
  const list = lines.map(l => `- ${l.cantidad_pedida} ${l.unidad} · ${l.nombre}`).join('\n');
  const msg = `Hola ${provider.nombre}, te paso el pedido para Restaurante El Guerra (Granada):\n\n${list}\n\n¡Muchas gracias!`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

const readArt = (form) => ['shape', 'color', 'label'].map(n => form.querySelector(`[name="art-${n}"]`).value).join(':');

/** Un 0 escrito es un 0; el valor por defecto solo se usa si el campo está vacío. */
function readNumber(input, fallback) {
  const n = parseFloat(input?.value);
  return Number.isFinite(n) ? n : fallback;
}

function reportStockError(err) {
  if (err?.isBusiness) showToast(err.message, true);
  else if (isNetworkError(err) && !err.isTimeout) showToast('Sin cobertura: esto no se ha guardado. Prueba cuando vuelva la red', true);
  else showError('No se pudo guardar', err, 'stock');
}

async function runSafe(fn, okMsg = '') {
  if (isBusy) {
    showToast('Espera un momento, se está guardando lo anterior', true);
    return;
  }
  isBusy = true;
  try {
    await fn();
    if (okMsg) showToast(okMsg);
  } catch (err) {
    reportStockError(err);
  } finally {
    isBusy = false;
  }
}

async function runOptimistic({ applyLocal, remoteCall, okMsg }) {
  const local = applyLocal();
  if (!local.ok) {
    showToast(local.mensaje || 'Operación no disponible', true);
    return;
  }

  if (okMsg) showToast(okMsg);
  const wasOnlyPending = getPendingOptimisticCount() === 0;
  beginOptimisticOp();

  try {
    await remoteCall();
    endOptimisticOp({ forceReload: true });
  } catch (err) {
    if (wasOnlyPending && local.prevBatches) {
      stockStore.restoreBatches(local.prevBatches);
    }
    reportStockError(err);
    endOptimisticOp({ forceReload: true });
  }
}

/** Apunta en la cola y avisa. Sin red se queda en el móvil y se envía solo. */
function record(ops, okMsg) {
  let saved = true;
  for (const op of ops) {
    const res = recordOp(op);
    if (!res.ok) {
      showToast(res.mensaje || 'Operación no disponible', true);
      return false;
    }
    saved = saved && res.saved;
  }
  if (!saved) showToast('Este móvil no tiene sitio para guardar. No cierres la app hasta que vuelva la red', true);
  else showToast(isDisconnected() ? `${okMsg}. Guardado en el móvil` : okMsg);
  return true;
}

let recentOuts = []; // los últimos −1, para que un +1 devuelva la bebida con la caducidad que tenía

/** +1 en un sitio. */
function addOne(id, loc) {
  const product = stockStore.getProductById(id);
  if (!product) return;
  recentOuts = recentOuts.filter(o => Date.now() - o.at < 10 * 60 * 1000);
  const back = recentOuts.findLastIndex(o => o.id === id);
  const caducidad = product.familia === 'Destilados' ? '2099-12-31' : recentOuts[back]?.caducidad || getLocalDateString(180);
  const datos = { producto_id: id, ubicacion_id: loc, cantidad: 1, caducidad };
  const text = `+1 de ${product.nombre} (${stockStore.getPlaceName(loc)})`;
  if (canQueueCounts()) {
    if (record([{ tipo: 'entrada', texto: text, datos }], text) && back >= 0) recentOuts.splice(back, 1);
  } else if (isDisconnected()) showToast(NEEDS_NETWORK, true);
  else runSafe(() => rpcEntradaLote(datos), text);
}

const NEEDS_NETWORK = 'Sin cobertura: guárdalo cuando vuelva la red';

function countOp(productId, locId, cantidad) {
  const locName = stockStore.getPlaceName(locId);
  return {
    tipo: 'conteo',
    texto: `Conteo de ${stockStore.getProductById(productId)?.nombre || 'bebida'} (${locName}): ${cantidad}`,
    datos: { producto_id: Number(productId), ubicacion_id: Number(locId), cantidad: Number(cantidad) },
  };
}

/** Tras contar, Dirección ve el resumen y de ahí pasa al pedido, que ya sale con lo que hay de verdad. */
function finishCount(rows) {
  countStep = null;
  stockStore.setCounting(false);
  if (!classic && stockStore.isSuperadmin()) {
    stockStore.addCounts(rows); // hasta que el servidor devuelva los suyos
    stockStore.setActiveTab('lista');
    summary = { day: getLocalDateString() };
  }
  window.scrollTo({ top: 0 });
}

/** Guarda las cantidades una a una; lo que falle se queda escrito para reintentarlo. */
async function saveCount() {
  const entries = [...countDraft];
  const hecho_en = new Date().toISOString();
  const rows = entries.map(([key, actual]) => {
    const [producto_id, ubicacion_id] = key.split(':').map(Number);
    return { producto_id, ubicacion_id, actual, diferencia: actual - stockStore.getLocationValidTotal(producto_id, ubicacion_id), hecho_en };
  });
  if (canQueueCounts()) {
    if (!record(entries.map(([key, value]) => countOp(...key.split(':'), value)), 'Conteo guardado')) return;
    countDraft.clear();
    persistCountDraft();
    finishCount(rows);
    renderStockModule(true);
    return;
  }
  if (isDisconnected()) {
    renderStockModule(true);
    showToast('Sin cobertura: lo escrito no se pierde. Guárdalo cuando vuelva la red', true);
    return;
  }
  try {
    for (const [key, value] of entries) {
      const [producto_id, ubicacion_id] = key.split(':');
      await rpcFijarConteo({ producto_id, ubicacion_id, cantidad_real: value, skipReload: true });
      countDraft.delete(key);
      persistCountDraft();
    }
    finishCount(rows);
    showToast('Conteo guardado');
  } finally {
    await loadStockData(null, null, { force: true });
    renderStockModule(true);
  }
}

function openCatalog() {
  catalog = { query: '', busy: new Set() };
  stockStore.setCounting(false);
  stockStore.setActiveTab('apuntar');
  renderStockModule(true);
  window.scrollTo({ top: 0 });
}

/** Quitar no borra: si se vuelve a añadir, sale con lo que tenía. */
function confirmRemove(product) {
  const left = stockStore.getTotalValidStock(product.id);
  return window.confirm(`¿Quitar ${product.nombre}?${left > 0 ? ` Hay ${left} ${product.unidad} apuntadas.` : ''} No se borra: puedes volver a añadirla.`);
}

async function toggleFromCatalog(nombre, familia) {
  const own = findOwn(nombre);
  const removing = Boolean(own && own.activo !== false);
  if (isDisconnected()) { showToast(NEEDS_NETWORK, true); return; }
  if (removing && !confirmRemove(own)) return;
  const { busy } = catalog;
  const key = normalizeText(nombre);
  if (busy.has(key)) return;
  busy.add(key);
  renderStockModule(true);
  try {
    if (own) await setProductActive(own, !removing);
    else await addProducts([newProduct(nombre, familia)]);
    showToast(removing ? `${nombre}, quitada` : `${nombre}, añadida`);
  } catch (err) {
    if (err?.code === '23505') showToast('Ya hay una bebida con ese nombre', true);
    else reportStockError(err);
  } finally {
    busy.delete(key);
    renderStockModule(true);
  }
}

/** Todas las de un grupo que aún no están dadas de alta, con el proveedor elegido arriba. */
async function addFamily(familia) {
  const missing = getMissing(familia);
  if (isDisconnected()) { showToast(NEEDS_NETWORK, true); return; }
  if (missing.length === 0) return;
  const products = missing.map(c => newProduct(c.nombre, c.familia));
  if (!window.confirm(`¿Añadir ${products.length} de ${familia}? Las trae: ${products[0].proveedor}.`)) return;
  const { busy } = catalog;
  const keys = missing.map(c => normalizeText(c.nombre));
  if (keys.some(k => busy.has(k))) return;
  keys.forEach(k => busy.add(k));
  renderStockModule(true);
  try {
    await addProducts(products);
    showToast(`${products.length} añadidas`);
  } catch (err) {
    reportStockError(err);
  } finally {
    keys.forEach(k => busy.delete(k));
    renderStockModule(true);
  }
}

function newProduct(nombre, familia) {
  const provId = Number(document.getElementById('stock-catalog-provider')?.value) || null;
  return {
    nombre, familia,
    unidad: unitFor(nombre, familia),
    proveedor_id: provId,
    proveedor: stockStore.providers.find(pr => pr.id === provId)?.nombre || 'Sin proveedor',
    stock_minimo_camara: 1,
    ratio_por_100_pax: 0, // sin inventar gasto: saldrá de lo que se saque y se cuente
  };
}

function unitFor(nombre, familia) {
  if (['Vinos', 'Destilados'].includes(familia)) return 'botellas';
  return /barril/i.test(nombre) ? 'barriles' : 'cajas';
}

function printList() {
  document.getElementById('stock-print-sheet').innerHTML = pageHTML(buildPrintHTML());
  document.body.classList.add('print-stock');
  window.addEventListener('afterprint', () => document.body.classList.remove('print-stock'), { once: true });
  window.print();
}

function setupDelegation() {
  const root = document.getElementById('view-stock');
  if (!root) return;

  root.addEventListener('click', (e) => {
    if (e.target.id === 'stock-sheet-modal' || e.target.closest('[data-close-modal="stock-sheet"]')) {
      closeModal('stock-sheet');
      return;
    }

    const emptyAction = e.target.closest('[data-empty-action]')?.dataset.emptyAction;
    if (emptyAction === 'clear-stock-filters') {
      applyAlmacenSearch.cancel();
      stockStore.clearAlmacenFilters();
      renderStockModule(true);
      return;
    }
    if (emptyAction === 'go-catalog') {
      openCatalog();
      return;
    }

    const btn = e.target.closest('[data-stock-action]');
    if (!btn) return;
    const action = btn.dataset.stockAction;
    applyAlmacenSearch.flush(); // no perder lo escrito si se repinta la vista

    if (action === 'open-catalog') { openCatalog(); return; }
    if (action === 'close-catalog') {
      catalog = null;
      renderStockModule(true);
      window.scrollTo({ top: 0 });
      return;
    }
    if (action === 'catalog-toggle') { toggleFromCatalog(btn.dataset.name, btn.dataset.family); return; }
    if (action === 'catalog-family') { addFamily(btn.dataset.family); return; }
    if (action === 'remove-product') {
      const product = stockStore.getProductById(btn.dataset.id);
      if (!product || !confirmRemove(product)) return;
      runSafe(async () => {
        await setProductActive(product, false);
        closeModal('stock-sheet');
        renderStockModule(true);
      }, `${product.nombre}, quitada`);
      return;
    }

    if (action === 'subtab') {
      catalog = null;
      summary = null;
      lastRenderedTab = null;
      stockStore.setActiveTab(btn.dataset.tab);
      return;
    }

    if (action === 'filter') {
      stockStore.setStockFilter(btn.dataset.filter);
      renderStockModule(true);
      return;
    }

    if (action === 'place') {
      stockStore.setPlace(Number(btn.dataset.loc) || null);
      renderStockModule(true);
      return;
    }

    if (action === 'toggle-classic') {
      classic = !classic;
      try { localStorage.setItem('elguerra_stock_clasico', classic ? '1' : '0'); } catch { /* solo hasta cerrar la app */ }
      stockStore.clearAlmacenFilters();
      renderStockModule(true);
      window.scrollTo({ top: 0 });
      return;
    }

    if (action === 'count-place') {
      const locId = Number(btn.dataset.loc);
      const index = getCountProducts(locId).findIndex(p => !countDraft.has(countKey(p.id, locId)));
      goToCount({ locId, index: Math.max(0, index) });
      return;
    }
    if (action === 'count-home') { goToCount(null); return; }
    if (action === 'count-back') { goToCount({ ...countStep, index: Math.max(0, countStep.index - 1) }); return; }
    if (action === 'count-same' || action === 'count-add') {
      const input = document.getElementById('count-value');
      const current = Number(input.dataset.current);
      const typed = parseInt(input.value, 10);
      const value = action === 'count-same' ? current : Math.max(0, (Number.isFinite(typed) ? typed : current) + Number(btn.dataset.delta));
      input.value = String(value);
      countDraft.set(input.dataset.key, value);
      persistCountDraft();
      if (action === 'count-same') nextCount();
      return;
    }

    if (action === 'toggle-counting') {
      countStep = null;
      stockStore.setCounting(!stockStore.counting);
      renderStockModule(true);
      return;
    }

    if (action === 'open-summary' || action === 'close-summary') {
      summary = action === 'open-summary' ? {} : null;
      renderStockModule(true);
      window.scrollTo({ top: 0 });
      return;
    }
    if (action === 'apply-minimum') {
      const only = Number(btn.dataset.id) || null;
      const changes = getMinimumChanges(getCountSummary(summary?.day)).filter(c => !only || c.product.id === only);
      if (changes.length === 0) return;
      if (isDisconnected()) { showToast(NEEDS_NETWORK, true); return; }
      runSafe(async () => {
        try {
          await saveMinimums(changes.map(c => ({ id: c.product.id, minimo: c.next })));
        } finally {
          renderStockModule(true);
        }
      }, changes.length === 1 ? 'Mínimo cambiado' : `${changes.length} mínimos cambiados`);
      return;
    }

    if (action === 'start-counting') {
      countStep = null;
      stockStore.clearAlmacenFilters();
      stockStore.setCounting(true);
      stockStore.setActiveTab('apuntar');
      renderStockModule(true);
      window.scrollTo({ top: 0 });
      return;
    }

    if (action === 'save-count') {
      btn.disabled = true;
      btn.textContent = 'Guardando...';
      runSafe(saveCount);
      return;
    }

    if (action === 'open-sheet') {
      sheetProductId = Number(btn.dataset.id);
      document.getElementById('stock-sheet-body').innerHTML = '';
      renderSheet(true);
      document.getElementById('stock-sheet-body').scrollTop = 0;
      return;
    }

    if (action === 'toggle-family') {
      const { family } = btn.dataset;
      stockStore.toggleFamily(family);
      renderStockModule(true);
      // Al cerrarse el que estaba abierto, la página se mueve: el grupo tocado queda arriba
      const header = [...document.querySelectorAll('[data-stock-action="toggle-family"]')].find(b => b.dataset.family === family);
      header?.scrollIntoView({ block: 'start' });
      header?.focus({ preventScroll: true });
      return;
    }

    if (action === 'quick-in') { addOne(Number(btn.dataset.id), Number(btn.dataset.loc)); return; }

    if (action === 'quick-out') {
      const id = Number(btn.dataset.id);
      const prod = stockStore.getProductById(id);
      // Sin decir de dónde, sale de Cámara y, si está a cero, del siguiente sitio que tenga
      const loc = Number(btn.dataset.loc) || stockStore.getProductStores(prod).find(l => stockStore.getLocationValidTotal(id, l.id) > 0)?.id;
      const locName = stockStore.getPlaceName(loc);
      const batch = stockStore.getBatchesForProduct(id, loc, true)[0];
      const saved = record([{
        tipo: 'salida',
        texto: `−1 de ${prod?.nombre || ''} (${locName})`,
        datos: { producto_id: id, ubicacion_id: loc, cantidad: 1, motivo: 'salida_barra' },
      }], `−1 de ${prod?.nombre || ''} (${locName})`);
      if (saved && batch) recentOuts.push({ id, caducidad: batch.caducidad, at: Date.now() });
      return;
    }

    if (action === 'move-patio-cam') {
      const prod = stockStore.getProductById(btn.dataset.id);
      record([{
        tipo: 'mover',
        texto: `Pasar 1 de ${prod?.nombre || ''} a Cámara`,
        datos: { producto_id: Number(btn.dataset.id), cantidad: 1 },
      }], `1 de ${prod?.nombre || ''} pasada a Cámara`);
      return;
    }

    if (action === 'lote-merma') {
      const prod = stockStore.getProductById(btn.dataset.id);
      record([{
        tipo: 'salida',
        texto: `Tirar 1 de ${prod?.nombre || ''}`,
        datos: { producto_id: Number(btn.dataset.id), ubicacion_id: Number(btn.dataset.loc), cantidad: 1, motivo: 'merma' },
      }], 'Tirada 1. No cuenta como gasto');
      return;
    }

    if (action === 'lote-priority') {
      const currentVal = btn.dataset.current === '1';
      runOptimistic({
        applyLocal: () => stockStore.optimisticTogglePriority(btn.dataset.id),
        remoteCall: () => toggleLotePrioridad(btn.dataset.id, currentVal, { skipReload: true }),
        okMsg: 'Hecho',
      });
      return;
    }

    if (action === 'draft-step') {
      const p = stockStore.getProductById(btn.dataset.id);
      if (!p) return;
      stockStore.setDraftQty(p.id, Math.max(0, stockStore.getDraftQty(p) + Number(btn.dataset.delta || 0)));
      renderStockModule(true);
      return;
    }

    if (action === 'ask-ai') {
      stockStore.setAiLoading(true);
      renderStockModule(true);
      askStockAdvisor()
        .then(advice => {
          stockStore.setAiAdvice(advice);
          renderStockModule(true);
        })
        .catch(err => {
          stockStore.setAiLoading(false);
          renderStockModule(true);
          showError('Asesor', err, 'asesor_ia');
        });
      return;
    }

    if (action === 'apply-ai') {
      const only = Number(btn.dataset.id) || null;
      const changes = (stockStore.aiAdvice?.ajustes || []).filter(a => !only || a.producto_id === only);
      stockStore.applyDraftBulk(Object.fromEntries(changes.map(a => [a.producto_id, a.cajas_sugeridas])));
      renderStockModule(true);
      showToast('Lista cambiada');
      return;
    }

    if (action === 'copy-list') {
      navigator.clipboard.writeText(buildListText())
        .then(() => showToast('Lista copiada'))
        .catch(() => showToast('Este navegador no deja copiar. Prueba con Imprimir', true));
      return;
    }

    if (action === 'print-list') {
      printList();
      return;
    }

    if (action === 'send-provider-order') {
      const prov = stockStore.providers.find(p => p.id === Number(btn.dataset.id));
      const lineas = prov ? stockStore.getOrderLines(prov) : [];
      if (lineas.length === 0 || isBusy) return;

      window.open(buildWhatsAppLink(prov, lineas), '_blank', 'noopener,noreferrer');
      runSafe(async () => {
        await createProviderOrder({
          proveedor: prov.nombre,
          proveedor_id: prov.id,
          estado: 'Pedido',
          notas: `Previsión ${stockStore.getWeeklyPax()} pax`,
          lineas,
        });
        stockStore.resetDraftForProducts(lineas.map(l => l.producto_id));
      }, `Pedido a ${prov.nombre} guardado`);
      return;
    }

    if (action === 'toggle-receive') {
      const id = Number(btn.dataset.id);
      stockStore.setExpandedReceiveOrderId(stockStore.expandedReceiveOrderId === id ? null : id);
      renderStockModule(true);
      return;
    }

    if (action === 'cancel-order') {
      if (!window.confirm('¿Anular este pedido? Avisa tú al proveedor si ya se lo mandaste.')) return;
      runSafe(() => cancelOrder(btn.dataset.id), 'Pedido anulado');
      return;
    }

    if (action === 'delete-event') {
      runSafe(() => deleteEventoSemana(btn.dataset.id), 'Evento quitado');
      return;
    }

    if (action === 'remove-fridge-guide') {
      runSafe(() => removeFridgeGuide(btn.dataset.id), 'Quitado de la guía');
      return;
    }

    if (action === 'toggle-product-active') {
      const next = btn.dataset.next === '1';
      runSafe(() => toggleProductActive(btn.dataset.id, next), next ? 'Bebida visible otra vez' : 'Bebida oculta');
    }
  });

  root.addEventListener('input', (e) => {
    const receiveForm = e.target.closest('form[data-stock-form="receive-order"]');
    if (receiveForm) delete receiveForm.dataset.idemKey;

    if (e.target.id === 'stock-catalog-search') {
      catalog.query = e.target.value;
      renderStockModule(true);
      return;
    }
    if (e.target.id === 'stock-almacen-search') {
      applyAlmacenSearch(e.target.value);
      return;
    }
    if (e.target.dataset?.stockInput === 'draft-qty') {
      stockStore.setDraftQty(Number(e.target.dataset.id), e.target.value);
      return;
    }
    if (e.target.dataset?.stockInput === 'count') {
      const n = parseInt(e.target.value, 10);
      if (n >= 0) countDraft.set(e.target.dataset.key, n);
      else countDraft.delete(e.target.dataset.key);
      persistCountDraft();
      const saveBtn = document.getElementById('stock-count-save');
      if (!saveBtn) return; // bebida por bebida: se guarda al final
      saveBtn.disabled = countDraft.size === 0;
      saveBtn.textContent = countSaveLabel(countDraft.size);
    }
  });

  root.addEventListener('change', (e) => {
    const receiveForm = e.target.closest('form[data-stock-form="receive-order"]');
    if (receiveForm) delete receiveForm.dataset.idemKey;
    if (e.target.dataset?.stockInput === 'draft-qty') renderStockModule(true);
    const artForm = e.target.name?.startsWith('art-') && e.target.closest('form');
    if (artForm) artForm.querySelector('[data-art-preview]').innerHTML = drinkArt({ nombre: artForm.querySelector('[name="nombre"]').value, dibujo: readArt(artForm) }, 'h-16 w-auto');
  });

  root.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-stock-form]');
    if (!form) return;
    e.preventDefault();
    const kind = form.dataset.stockForm;
    const field = (name) => form.querySelector(`[name="${name}"]`);

    if (kind === 'catalog-new') {
      toggleFromCatalog(form.dataset.name, field('familia').value);
    } else if (kind === 'count-step') {
      nextCount();
    } else if (kind === 'direct-batch') {
      const spirit = stockStore.getProductById(field('producto_id').value)?.familia === 'Destilados';
      const caducidad = spirit ? '2099-12-31' : field('caducidad').value || getLocalDateString(180);
      if (canQueueCounts()) {
        const id = Number(field('producto_id').value);
        const cantidad = Number(field('cantidad').value);
        if (record([{
          tipo: 'entrada',
          texto: `Llegada de ${cantidad} de ${stockStore.getProductById(id)?.nombre || ''}`,
          datos: { producto_id: id, ubicacion_id: Number(field('ubicacion_id').value), cantidad, caducidad },
        }], 'Entrada guardada')) closeModal('stock-sheet');
        return;
      }
      if (isDisconnected()) {
        showToast(NEEDS_NETWORK, true);
        return;
      }
      runSafe(async () => {
        await rpcEntradaLote({
          producto_id: field('producto_id').value,
          ubicacion_id: field('ubicacion_id').value,
          cantidad: field('cantidad').value,
          caducidad,
        });
        closeModal('stock-sheet');
      }, 'Entrada guardada');
    } else if (kind === 'fix-count') {
      const changed = [...form.querySelectorAll('[data-loc]')].filter(i => Number(i.value) !== Number(i.dataset.current));
      if (canQueueCounts()) {
        if (changed.length === 0 || record(changed.map(i => countOp(form.dataset.id, i.dataset.loc, i.value)), 'Cantidad guardada')) {
          closeModal('stock-sheet');
        }
        return;
      }
      if (isDisconnected()) {
        showToast(NEEDS_NETWORK, true);
        return;
      }
      runSafe(async () => {
        for (const input of changed) {
          await rpcFijarConteo({
            producto_id: form.dataset.id,
            ubicacion_id: input.dataset.loc,
            cantidad_real: input.value,
          });
        }
        closeModal('stock-sheet');
      }, 'Cantidad guardada');
    } else if (kind === 'add-event') {
      runSafe(async () => {
        await addEventoSemana({
          fecha: field('fecha').value,
          titulo: field('titulo').value.trim(),
          comensales_extra: field('comensales_extra').value,
        });
        renderStockModule(true);
      }, 'Evento añadido');
    } else if (kind === 'receive-order') {
      const orderId = Number(form.dataset.orderId);
      const ubicacion_id = Number(form.querySelector('[name="ubicacion_id"]').value);
      const lineas_recibidas = [...form.querySelectorAll('[data-receive-row]')].map(row => ({
        producto_id: Number(row.dataset.productId),
        cantidad_recibida: parseInt(row.querySelector('[name="qty_rec"]').value, 10) || 0,
        caducidad: row.querySelector('[name="cad_rec"]').value,
      }));

      if (!form.dataset.idemKey) form.dataset.idemKey = generateIdempotencyKey();
      const idemKey = form.dataset.idemKey;
      const submitBtn = form.querySelector('button[type="submit"]');
      const origLabel = submitBtn?.textContent;

      runSafe(async () => {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Confirmando...';
        }
        try {
          const res = await rpcRecibirPedido({
            pedido_id: orderId,
            ubicacion_id,
            lineas_recibidas,
            idempotency_key: idemKey,
          });
          delete form.dataset.idemKey;
          stockStore.setExpandedReceiveOrderId(null);
          const dupNote = res?.reintento_idempotente ? ' (ya registrada, sin duplicar)' : '';
          showToast(`Llegada apuntada: +${res?.total_recibido || 0}${res?.estado === 'Parcial' ? '. Falta parte del pedido' : ''}${dupNote}`);
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = origLabel || 'Confirmar llegada';
          }
        }
      });
    } else if (kind === 'assign-fridge-guide') {
      runSafe(
        () => assignFridgeGuide({
          ubicacion_id: form.querySelector('[name="ubicacion_id"]').value,
          producto_id: form.querySelector('[name="producto_id"]').value,
          objetivo: form.querySelector('[name="objetivo"]').value,
        }),
        'Añadido a la guía del frigorífico'
      );
    } else if (kind === 'new-provider' || kind === 'edit-provider') {
      const payload = {
        nombre: field('nombre').value.trim(),
        telefono_wa: field('telefono_wa').value.trim(),
        dias_reparto: field('dias_reparto').value.trim(),
        notas: field('notas').value.trim(),
      };
      if (field('id')) payload.id = Number(field('id').value);
      runSafe(async () => {
        await saveProvider(payload);
        renderStockModule(true);
      }, 'Proveedor guardado');
    } else if (kind === 'new-product' || kind === 'edit-product') {
      const provId = Number(field('proveedor_id').value) || null;
      const payload = {
        proveedor_id: provId,
        proveedor: stockStore.providers.find(pr => pr.id === provId)?.nombre || 'Sin proveedor',
        stock_minimo_camara: Math.max(0, Math.round(readNumber(field('stock_minimo_camara'), 0))),
      };
      if (kind === 'edit-product') {
        payload.id = Number(form.dataset.id);
        payload.unidad = field('unidad').value;
        payload.nombre = field('nombre').value.trim();
        if (field('familia')) payload.familia = field('familia').value;
        if (field('art-shape')) payload.dibujo = readArt(form);
        payload.ratio_por_100_pax = Math.max(0, readNumber(field('ratio_por_100_pax'), 0));
      } else {
        payload.nombre = field('nombre').value.trim();
        payload.familia = field('familia').value;
        payload.unidad = unitFor(payload.nombre, payload.familia);
      }
      const twin = payload.nombre && findOwn(payload.nombre);
      if (twin && twin.id !== payload.id) { showToast('Ya hay una bebida con ese nombre', true); return; }
      runSafe(async () => {
        await saveProduct(payload);
        renderStockModule(true);
      }, 'Bebida guardada');
    }
  });
}
