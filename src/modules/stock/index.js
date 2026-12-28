// src/modules/stock/index.js — Orquestador del Módulo Stock & Bodega (Bistró Granada + Optimismo + Idempotencia)
import { stockStore } from '../../stores/StockStore.js';
import {
  generateIdempotencyKey,
  beginOptimisticOp,
  endOptimisticOp,
  getPendingOptimisticCount,
  rpcEntradaLote,
  rpcSalidaRapida,
  rpcMoverPatioCamara,
  rpcFijarConteo,
  rpcRecibirPedido,
  toggleLotePrioridad,
  addEventoSemana,
  deleteEventoSemana,
  createProviderOrder,
  cancelOrder,
  saveProvider,
  saveProductAndCost,
  toggleProductActive,
  assignFridgeGuide,
  removeFridgeGuide,
  askStockAdvisor,
} from './stockApi.js';
import { renderCuadranteView } from './viewCuadrante.js';
import { renderAlmacenShell, renderAlmacenListHTML } from './viewAlmacen.js';
import { renderFrigosView } from './viewFrigos.js';
import { renderFinanzasView } from './viewFinanzas.js';
import { showToast, showError, escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { debounce } from '../../utils/text.js';
import { icon } from '../../utils/icons.js';

const applyAlmacenSearch = debounce((value) => stockStore.setAlmacenSearch(value));

let isBusy = false;
let lastRenderedTab = null;

const eur = (n) => `${Number(n || 0).toFixed(2)} €`;

export function initStock() {
  stockStore.subscribe(() => renderStockModule());
  setupDelegation();
  renderStockModule();
}

function renderSkeletons(kpiWrap, tabsWrap, contentWrap) {
  kpiWrap.innerHTML = Array.from({ length: 4 }).map(() => `
    <div class="eg-card p-4 min-h-[92px] animate-pulse space-y-2.5">
      <div class="h-3 w-24 bg-[var(--eg-surface-hover)] rounded"></div>
      <div class="h-7 w-20 bg-[var(--eg-surface-hover)] rounded"></div>
      <div class="h-2.5 w-28 bg-[var(--eg-surface-muted)] rounded"></div>
    </div>
  `).join('');

  tabsWrap.innerHTML = Array.from({ length: 3 }).map(() => `
    <div class="h-9 w-36 bg-[var(--eg-surface-hover)] rounded-xl animate-pulse"></div>
  `).join('');

  contentWrap.innerHTML = `
    <div class="eg-card p-5 min-h-[340px] animate-pulse space-y-4">
      <div class="h-4 w-56 bg-[var(--eg-surface-hover)] rounded"></div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        ${Array.from({ length: 8 }).map(() => '<div class="h-14 bg-[var(--eg-surface-muted)] rounded-xl border border-[var(--eg-border)]"></div>').join('')}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
        ${Array.from({ length: 4 }).map(() => '<div class="h-28 bg-[var(--eg-surface-muted)] rounded-xl border border-[var(--eg-border)]"></div>').join('')}
      </div>
    </div>
  `;
}

function renderStockModule(forceFull = false) {
  const alertsCount = stockStore.getAlertsCount();
  const expiredCount = stockStore.getExpiredBatchesCount();
  const badge = document.getElementById('badge-caducidad');
  const mobBadge = document.getElementById('mobile-badge-caducidad');
  if (badge) badge.textContent = alertsCount;
  if (mobBadge) {
    mobBadge.textContent = alertsCount;
    mobBadge.classList.toggle('hidden', alertsCount === 0);
  }

  const kpiWrap = document.getElementById('stock-kpi-bar');
  const tabsWrap = document.getElementById('stock-subtabs');
  const contentWrap = document.getElementById('stock-dynamic-content');
  if (!kpiWrap || !tabsWrap || !contentWrap) return;

  if (stockStore.loading) {
    lastRenderedTab = null;
    renderSkeletons(kpiWrap, tabsWrap, contentWrap);
    return;
  }

  const isAdmin = stockStore.isSuperadmin();
  const mainCam = stockStore.getMainCamera();
  const patio = stockStore.getPatio();
  const totalCam = mainCam
    ? stockStore.getActiveProducts().reduce((acc, p) => acc + stockStore.getLocationValidTotal(p.id, mainCam.id), 0)
    : 0;
  const totalPatio = patio
    ? stockStore.getActiveProducts().reduce((acc, p) => acc + stockStore.getLocationValidTotal(p.id, patio.id), 0)
    : 0;
  const lowCount = stockStore.getLowStockProducts().length;
  const pendingOrders = stockStore.getPendingOrdersCount();
  const weeklyPax = stockStore.getWeeklyPax();

  // KPIs editoriales con min-h anti-CLS y separación estricta por rol
  kpiWrap.innerHTML = `
    <div class="eg-card p-4 min-h-[92px]">
      <p class="eg-label flex items-center gap-1.5">${icon('snowflake', 'w-3.5 h-3.5 text-[var(--eg-accent)]')} Cámara / Patio</p>
      <p class="font-display text-2xl font-semibold text-[var(--eg-ink)] mt-1 tabular-nums">${totalCam} <span class="font-sans text-xs font-medium text-[var(--eg-ink-muted)]">/ ${totalPatio}</span></p>
      <p class="text-[11px] mt-1 flex items-center gap-1 ${lowCount > 0 ? 'text-[var(--eg-accent)] font-semibold' : 'text-[var(--eg-olive)] font-medium'}">
        ${lowCount > 0 ? `${icon('alert', 'w-3 h-3')} ${lowCount} bajo mínimo` : `${icon('check', 'w-3 h-3')} Mínimos cubiertos`}
      </p>
    </div>
    <div class="eg-card p-4 min-h-[92px] ${alertsCount > 0 ? 'border-rose-300 bg-rose-50/40' : ''}">
      <p class="eg-label flex items-center gap-1.5">${icon('alert', 'w-3.5 h-3.5 text-[var(--eg-ochre)]')} Caducidades ≤45d</p>
      <p class="font-display text-2xl font-semibold mt-1 tabular-nums ${alertsCount > 0 ? 'text-rose-700' : 'text-[var(--eg-ink)]'}">${alertsCount} <span class="font-sans text-xs font-medium text-[var(--eg-ink-muted)]">lotes</span></p>
      ${expiredCount > 0
        ? `<p class="text-[11px] text-rose-700 font-semibold mt-1">${expiredCount} ya caducado${expiredCount === 1 ? '' : 's'}</p>`
        : '<p class="text-[11px] text-[var(--eg-ink-muted)] mt-1">Rotación FEFO activa</p>'}
    </div>
    <div class="eg-card p-4 min-h-[92px]">
      <p class="eg-label flex items-center gap-1.5">${icon('calendar', 'w-3.5 h-3.5 text-[var(--eg-olive)]')} Previsión 7 días</p>
      <p class="font-display text-2xl font-semibold text-[var(--eg-ink)] mt-1 tabular-nums">${weeklyPax} <span class="font-sans text-xs font-medium text-[var(--eg-ink-muted)]">pax</span></p>
      <p class="text-[11px] text-[var(--eg-ink-muted)] mt-1">Reservas + Eventos</p>
    </div>
    ${isAdmin ? `
      <div class="eg-card p-4 min-h-[92px]">
        <p class="eg-label flex items-center gap-1.5">${icon('truck', 'w-3.5 h-3.5 text-[var(--eg-accent)]')} En tránsito</p>
        <p class="font-display text-2xl font-semibold text-[var(--eg-ink)] mt-1 tabular-nums">${pendingOrders}</p>
        <p class="text-[11px] text-[var(--eg-ink-muted)] mt-1">Camiones por descargar</p>
      </div>
    ` : `
      <div class="eg-card p-4 min-h-[92px]">
        <p class="eg-label flex items-center gap-1.5">${icon('fridge', 'w-3.5 h-3.5 text-[var(--eg-olive)]')} Frigoríficos guía</p>
        <p class="font-display text-2xl font-semibold text-[var(--eg-ink)] mt-1 tabular-nums">${stockStore.getFridges().length}</p>
        <p class="text-[11px] text-[var(--eg-ink-muted)] mt-1">Barras y salones</p>
      </div>
    `}
  `;

  const tab = stockStore.activeTab;
  const tabBtn = (id, iconName, label, count = 0) => {
    const active = tab === id;
    return `
      <button type="button" data-stock-action="subtab" data-tab="${id}"
        class="min-h-[42px] sm:min-h-0 px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 ${
          active
            ? 'bg-[var(--eg-accent)] text-white shadow-xs'
            : 'bg-[var(--eg-surface)] text-[var(--eg-ink-soft)] hover:bg-[var(--eg-surface-hover)] border border-[var(--eg-border)]'
        }">
        ${icon(iconName, 'w-3.5 h-3.5')}
        <span>${label}</span>
        ${count > 0 ? `<span class="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${active ? 'bg-black/25 text-white' : 'bg-[var(--eg-accent-soft)] text-[var(--eg-accent)]'}">${count}</span>` : ''}
      </button>
    `;
  };

  tabsWrap.innerHTML = `
    ${isAdmin ? tabBtn('cuadrante', 'calendar', 'Cuadrante Semanal & IA', pendingOrders) : ''}
    ${tabBtn('almacen', 'box', 'Cámara y Patio', lowCount + alertsCount)}
    ${tabBtn('frigos', 'fridge', 'Guía 15 Frigos')}
    ${isAdmin ? tabBtn('finanzas', 'euro', 'Proveedores y Precios') : ''}
  `;

  const activeEl = document.activeElement;
  if (!forceFull && tab === 'almacen' && lastRenderedTab === 'almacen' && activeEl?.id === 'stock-almacen-search') {
    const listEl = document.getElementById('stock-almacen-list');
    if (listEl) listEl.innerHTML = renderAlmacenListHTML();
    return;
  }

  if (!forceFull && tab === lastRenderedTab && activeEl && contentWrap.contains(activeEl) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeEl.tagName)) {
    return;
  }

  lastRenderedTab = tab;
  if (tab === 'cuadrante' && isAdmin) contentWrap.innerHTML = renderCuadranteView();
  else if (tab === 'frigos') contentWrap.innerHTML = renderFrigosView();
  else if (tab === 'finanzas' && isAdmin) contentWrap.innerHTML = renderFinanzasView();
  else contentWrap.innerHTML = renderAlmacenShell();
}

function openInvoiceModal(orderObj) {
  const modal = document.getElementById('stock-invoice-modal');
  const body = document.getElementById('stock-invoice-body');
  if (!modal || !body || !orderObj) return;

  const lines = orderObj.lineas || [];
  body.innerHTML = `
    <div class="space-y-4 text-xs">
      <div class="flex flex-wrap justify-between gap-2 border-b border-[var(--eg-border)] pb-3">
        <div>
          <p class="font-display font-semibold text-base text-[var(--eg-ink)]">Restaurante El Guerra · Granada</p>
          <p class="text-[var(--eg-ink-muted)]">Pedido valorado orientativo para comprobación de albarán</p>
        </div>
        <div class="text-right">
          <p class="font-bold text-[var(--eg-ink)]">${escapeHTML(orderObj.proveedor || '')}</p>
          <p class="text-[var(--eg-ink-muted)] tabular-nums">Fecha: ${escapeHTML(orderObj.fecha_pedido || getLocalDateString())}</p>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-[var(--eg-surface-muted)] border-b border-[var(--eg-border)] text-[10px] font-bold uppercase tracking-wider text-[var(--eg-ink-muted)]">
              <th class="py-2 px-2">Bebida</th>
              <th class="py-2 px-2 text-center">Cant.</th>
              <th class="py-2 px-2 text-right">Precio/u</th>
              <th class="py-2 px-2 text-right">IVA</th>
              <th class="py-2 px-2 text-right">Base</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-[var(--eg-border)] tabular-nums">
            ${lines.map(l => `
              <tr>
                <td class="py-2 px-2 font-semibold text-[var(--eg-ink)]">${escapeHTML(String(l.nombre || ''))}</td>
                <td class="py-2 px-2 text-center font-bold">${Number(l.cantidad_pedida || 0)} ${escapeHTML(String(l.unidad || ''))}</td>
                <td class="py-2 px-2 text-right font-mono">${eur(l.precio_caja)}</td>
                <td class="py-2 px-2 text-right font-mono">${Number(l.iva_pct ?? 10)}%</td>
                <td class="py-2 px-2 text-right font-mono font-bold">${eur(l.subtotal_eur ?? (Number(l.cantidad_pedida || 0) * Number(l.precio_caja || 0)))}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="eg-card-muted p-3.5 space-y-1 text-right tabular-nums">
        <p class="text-[var(--eg-ink-soft)]">Base imponible: <strong class="font-mono">${eur(orderObj.subtotal_eur)}</strong></p>
        <p class="text-[var(--eg-ink-soft)]">IVA estimado: <strong class="font-mono">${eur(orderObj.iva_eur)}</strong></p>
        <p class="font-display text-lg font-semibold text-[var(--eg-ink)] pt-1.5 border-t border-[var(--eg-border)]">Total estimado: <span class="font-mono text-[var(--eg-olive)]">${eur(orderObj.total_eur)}</span></p>
      </div>
    </div>
  `;

  modal.classList.remove('hidden');
}

function buildWhatsAppLink(provider, lines, totalEur) {
  const cleanPhone = String(provider.telefono_wa || '').replace(/\D/g, '');
  const listText = lines.map(l => `- ${l.cantidad_pedida} ${l.unidad} · ${l.nombre}`).join('\n');
  const msg = `Hola ${provider.nombre}, te paso el pedido semanal para Restaurante El Guerra (Granada):\n\n${listText}\n\nImporte estimado: ${eur(totalEur)}\n¡Muchas gracias!`;
  const base = cleanPhone ? `https://wa.me/${cleanPhone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(msg)}`;
}

/** Un 0 escrito es un 0; el valor por defecto solo se usa si el campo está vacío. */
function readNumber(input, fallback) {
  const n = parseFloat(input?.value);
  return Number.isFinite(n) ? n : fallback;
}

function reportStockError(err) {
  if (err?.isBusiness) showToast(err.message, true);
  else showError('No se pudo guardar', err, 'stock');
}

async function runSafe(fn, okMsg = '') {
  if (isBusy) return;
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

function setupDelegation() {
  const root = document.getElementById('view-stock');
  if (!root) return;

  root.addEventListener('click', (e) => {
    const emptyAction = e.target.closest('[data-empty-action]')?.dataset.emptyAction;
    if (emptyAction === 'clear-stock-filters') {
      applyAlmacenSearch.cancel();
      stockStore.clearAlmacenFilters();
      renderStockModule(true);
      return;
    }
    if (emptyAction === 'go-catalog') {
      stockStore.setActiveTab('finanzas');
      root.querySelector('form[data-stock-form="new-product"] [name="nombre"]')?.focus();
      return;
    }

    const btn = e.target.closest('[data-stock-action]');
    if (!btn) return;
    const action = btn.dataset.stockAction;
    applyAlmacenSearch.flush(); // no perder lo escrito si se repinta la vista

    if (action === 'subtab') {
      lastRenderedTab = null;
      stockStore.setActiveTab(btn.dataset.tab);
      return;
    }

    if (action === 'almacen-family') {
      stockStore.setAlmacenFamily(btn.dataset.family);
      renderStockModule(true);
      return;
    }

    if (action === 'almacen-filter') {
      stockStore.setAlmacenFilter(btn.dataset.filter);
      renderStockModule(true);
      return;
    }

    if (action === 'new-batch') {
      const panel = document.getElementById('stock-new-batch');
      if (!panel) return;
      panel.open = true;
      panel.querySelector('[name="producto_id"]').value = btn.dataset.id;
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      panel.querySelector('[name="cantidad"]').focus({ preventScroll: true });
      return;
    }

    if (action === 'quick-out') {
      const prod = stockStore.getProductById(btn.dataset.id);
      const idemKey = generateIdempotencyKey();
      runOptimistic({
        applyLocal: () => stockStore.optimisticQuickOut(btn.dataset.id, btn.dataset.loc, 1, false),
        remoteCall: () => rpcSalidaRapida({
          producto_id: btn.dataset.id,
          ubicacion_id: btn.dataset.loc,
          cantidad: 1,
          motivo: 'salida_barra',
          idempotency_key: idemKey,
          skipReload: true,
        }),
        okMsg: `-1 ${prod?.unidad || 'caja'} de ${prod?.nombre || ''} (FEFO)`,
      });
      return;
    }

    if (action === 'move-patio-cam') {
      const prod = stockStore.getProductById(btn.dataset.id);
      const idemKey = generateIdempotencyKey();
      runOptimistic({
        applyLocal: () => stockStore.optimisticMovePatioToCamara(btn.dataset.id, 1),
        remoteCall: () => rpcMoverPatioCamara({
          producto_id: btn.dataset.id,
          cantidad: 1,
          idempotency_key: idemKey,
          skipReload: true,
        }),
        okMsg: `1 ${prod?.unidad || 'caja'} de ${prod?.nombre || ''} → Cámara`,
      });
      return;
    }

    if (action === 'lote-merma') {
      const idemKey = generateIdempotencyKey();
      runOptimistic({
        applyLocal: () => stockStore.optimisticQuickOut(btn.dataset.id, btn.dataset.loc, 1, true),
        remoteCall: () => rpcSalidaRapida({
          producto_id: btn.dataset.id,
          ubicacion_id: btn.dataset.loc,
          cantidad: 1,
          motivo: 'merma',
          idempotency_key: idemKey,
          skipReload: true,
        }),
        okMsg: 'Merma registrada (-1)',
      });
      return;
    }

    if (action === 'lote-priority') {
      const currentVal = btn.dataset.current === '1';
      runOptimistic({
        applyLocal: () => stockStore.optimisticTogglePriority(btn.dataset.id),
        remoteCall: () => toggleLotePrioridad(btn.dataset.id, currentVal, { skipReload: true }),
        okMsg: 'Prioridad de barra actualizada',
      });
      return;
    }

    if (action === 'draft-step') {
      const p = stockStore.getProductById(btn.dataset.id);
      if (!p) return;
      const next = Math.max(0, stockStore.getDraftQty(p) + Number(btn.dataset.delta || 0));
      stockStore.setDraftQty(p.id, next);
      renderStockModule(true);
      return;
    }

    if (action === 'apply-formula-all') {
      const bulk = {};
      stockStore.getActiveProducts().forEach(p => { bulk[p.id] = stockStore.getRecommendedBoxes(p); });
      stockStore.applyDraftBulk(bulk);
      renderStockModule(true);
      showToast('Cuadrante recalculado según reservas y eventos');
      return;
    }

    if (action === 'ask-ai') {
      stockStore.setAiLoading(true);
      renderStockModule(true);
      askStockAdvisor()
        .then(advice => {
          stockStore.setAiAdvice(advice);
          renderStockModule(true);
          showToast('Diagnóstico IA listo');
        })
        .catch(err => {
          stockStore.setAiLoading(false);
          renderStockModule(true);
          showError('Asesor IA', err, 'asesor_ia');
        });
      return;
    }

    if (action === 'apply-ai-adjustments') {
      const ajustes = stockStore.aiAdvice?.ajustes || [];
      const bulk = {};
      ajustes.forEach(a => {
        if (a.producto_id && Number.isFinite(Number(a.cajas_sugeridas))) {
          bulk[Number(a.producto_id)] = Math.max(0, Math.round(Number(a.cajas_sugeridas)));
        }
      });
      stockStore.applyDraftBulk(bulk);
      renderStockModule(true);
      showToast('Recomendaciones IA aplicadas al cuadrante');
      return;
    }

    if (action === 'open-invoice-draft') {
      const prov = stockStore.providers.find(p => p.id === Number(btn.dataset.id));
      if (!prov) return;
      const calc = stockStore.calcProviderDraft(prov);
      openInvoiceModal({
        proveedor: prov.nombre,
        fecha_pedido: getLocalDateString(),
        lineas: calc.lines,
        subtotal_eur: calc.subtotal,
        iva_eur: calc.iva,
        total_eur: calc.total,
      });
      return;
    }

    if (action === 'open-invoice-saved') {
      const order = stockStore.orders.find(o => o.id === Number(btn.dataset.id));
      if (order) openInvoiceModal(order);
      return;
    }

    if (action === 'send-provider-order') {
      const prov = stockStore.providers.find(p => p.id === Number(btn.dataset.id));
      if (!prov) return;
      const calc = stockStore.calcProviderDraft(prov);
      if (calc.lines.length === 0) return;

      const waUrl = buildWhatsAppLink(prov, calc.lines, calc.total);
      window.open(waUrl, '_blank', 'noopener,noreferrer');

      runSafe(async () => {
        await createProviderOrder({
          proveedor: prov.nombre,
          proveedor_id: prov.id,
          estado: 'Pedido',
          notas: `Previsión ${stockStore.getWeeklyPax()} pax`,
          lineas: calc.lines,
          subtotal_eur: calc.subtotal,
          iva_eur: calc.iva,
          total_eur: calc.total,
        });
        stockStore.resetDraftForProducts(calc.lines.map(l => l.producto_id));
      }, `Pedido a ${prov.nombre} guardado y WhatsApp abierto`);
      return;
    }

    if (action === 'toggle-receive') {
      const id = Number(btn.dataset.id);
      stockStore.setExpandedReceiveOrderId(stockStore.expandedReceiveOrderId === id ? null : id);
      renderStockModule(true);
      return;
    }

    if (action === 'cancel-order') {
      runSafe(() => cancelOrder(btn.dataset.id), 'Pedido anulado');
      return;
    }

    if (action === 'delete-event') {
      runSafe(() => deleteEventoSemana(btn.dataset.id), 'Evento eliminado y previsión actualizada');
      return;
    }

    if (action === 'remove-fridge-guide') {
      runSafe(() => removeFridgeGuide(btn.dataset.id), 'Quitado de la guía');
      return;
    }

    if (action === 'save-product-row') {
      const id = Number(btn.dataset.id);
      const tr = btn.closest('tr');
      if (!tr) return;
      const provId = Number(tr.querySelector('[data-prod-field="proveedor_id"]')?.value) || null;
      const provObj = stockStore.providers.find(pr => pr.id === provId);
      const prodPayload = {
        id,
        proveedor_id: provId,
        proveedor: provObj?.nombre || 'Sin proveedor',
        stock_minimo_camara: parseInt(tr.querySelector('[data-prod-field="stock_minimo_camara"]')?.value, 10) || 0,
        ratio_por_100_pax: parseFloat(tr.querySelector('[data-prod-field="ratio_por_100_pax"]')?.value) || 0,
      };
      const costPayload = {
        precio_caja: parseFloat(tr.querySelector('[data-prod-field="precio_caja"]')?.value) || 0,
        iva_pct: readNumber(tr.querySelector('[data-prod-field="iva_pct"]'), 10),
      };
      runSafe(() => saveProductAndCost(prodPayload, costPayload), 'Producto y precio actualizados');
      return;
    }

    if (action === 'toggle-product-active') {
      const next = btn.dataset.next === '1';
      runSafe(() => toggleProductActive(btn.dataset.id, next), next ? 'Bebida reactivada' : 'Bebida ocultada (baja lógica)');
    }
  });

  root.addEventListener('input', (e) => {
    const receiveForm = e.target.closest('form[data-stock-form="receive-order"]');
    if (receiveForm) delete receiveForm.dataset.idemKey;

    if (e.target.id === 'stock-almacen-search') {
      applyAlmacenSearch(e.target.value);
      return;
    }
    if (e.target.dataset?.stockInput === 'draft-qty') {
      stockStore.setDraftQty(Number(e.target.dataset.id), e.target.value);
    }
  });

  root.addEventListener('change', (e) => {
    const receiveForm = e.target.closest('form[data-stock-form="receive-order"]');
    if (receiveForm) delete receiveForm.dataset.idemKey;

    if (e.target.dataset?.stockInput === 'draft-qty') {
      renderStockModule(true);
    }
  });

  root.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-stock-form]');
    if (!form) return;
    e.preventDefault();
    const kind = form.dataset.stockForm;

    if (kind === 'direct-batch') {
      runSafe(
        () => rpcEntradaLote({
          producto_id: form.querySelector('[name="producto_id"]').value,
          ubicacion_id: form.querySelector('[name="ubicacion_id"]').value,
          cantidad: form.querySelector('[name="cantidad"]').value,
          caducidad: form.querySelector('[name="caducidad"]').value,
        }),
        'Lote añadido correctamente'
      );
    } else if (kind === 'set-count') {
      runSafe(
        () => rpcFijarConteo({
          producto_id: form.querySelector('[name="producto_id"]').value,
          ubicacion_id: form.querySelector('[name="ubicacion_id"]').value,
          cantidad_real: form.querySelector('[name="cantidad_real"]').value,
        }),
        'Conteo cuadrado y guardado'
      );
    } else if (kind === 'add-event') {
      runSafe(async () => {
        await addEventoSemana({
          fecha: form.querySelector('[name="fecha"]').value,
          titulo: form.querySelector('[name="titulo"]').value.trim(),
          comensales_extra: form.querySelector('[name="comensales_extra"]').value,
        });
        form.reset();
      }, 'Evento añadido a la previsión semanal');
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
          showToast(`Descarga confirmada (${res?.estado || 'OK'}): +${res?.total_recibido || 0} uds${dupNote}`);
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = origLabel || 'Confirmar entrada atómica';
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
        nombre: form.querySelector('[name="nombre"]').value.trim(),
        telefono_wa: form.querySelector('[name="telefono_wa"]')?.value.trim() || '',
        dias_reparto: form.querySelector('[name="dias_reparto"]')?.value.trim() || '',
        pedido_minimo_eur: parseFloat(form.querySelector('[name="pedido_minimo_eur"]')?.value) || 0,
        notas: form.querySelector('[name="notas"]')?.value.trim() || '',
      };
      const idEl = form.querySelector('[name="id"]');
      if (idEl) payload.id = Number(idEl.value);
      runSafe(async () => {
        await saveProvider(payload);
        if (kind === 'new-provider') form.reset();
      }, 'Proveedor guardado');
    } else if (kind === 'new-product') {
      const provId = Number(form.querySelector('[name="proveedor_id"]')?.value) || null;
      const provObj = stockStore.providers.find(pr => pr.id === provId);
      const fam = form.querySelector('[name="familia"]').value;
      runSafe(async () => {
        await saveProductAndCost(
          {
            nombre: form.querySelector('[name="nombre"]').value.trim(),
            familia: fam,
            proveedor_id: provId,
            proveedor: provObj?.nombre || 'Sin proveedor',
            unidad: fam === 'Vinos' ? 'botellas' : 'cajas',
            stock_minimo_camara: Math.round(readNumber(form.querySelector('[name="stock_minimo_camara"]'), 5)),
            ratio_por_100_pax: readNumber(form.querySelector('[name="ratio_por_100_pax"]'), 2),
          },
          {
            precio_caja: parseFloat(form.querySelector('[name="precio_caja"]').value) || 0,
            iva_pct: fam === 'Vinos' ? 21 : 10,
          }
        );
        form.reset();
      }, 'Nueva bebida añadida');
    }
  });
}