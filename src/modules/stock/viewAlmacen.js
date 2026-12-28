// src/modules/stock/viewAlmacen.js — Cámara Central + Patio (Operativa diaria sin precios)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { emptyStateHTML } from '../../utils/emptyState.js';
import { normalizeText } from '../../utils/text.js';
import { icon } from '../../utils/icons.js';

const FAMILIAS = ['TODAS', 'Cervezas', 'Refrescos', 'Aguas', 'Vinos'];

export function renderAlmacenShell() {
  const products = stockStore.getActiveProducts();
  const storageLocs = stockStore.getStorageLocations();
  const mainCam = stockStore.getMainCamera();

  const quickTop = [...products]
    .sort((a, b) => Number(b.ratio_por_100_pax || 0) - Number(a.ratio_por_100_pax || 0))
    .slice(0, 8);

  return `
    <!-- 1. SALIDA RÁPIDA DE CÁMARA -->
    <div class="eg-card p-4 space-y-3">
      <div>
        <h3 class="font-display font-semibold text-[var(--eg-ink)] text-base flex items-center gap-1.5">
          ${icon('zap', 'w-4 h-4 text-[var(--eg-accent)]')} Salida rápida de cámara (−1 caja FEFO)
        </h3>
        <p class="text-xs text-[var(--eg-ink-muted)] mt-0.5">Pulsa al sacar una caja para barra o salones; descuenta primero el lote más cercano a caducar.</p>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        ${quickTop.map(p => {
          const camQty = stockStore.getCameraTotal(p.id);
          const isLow = camQty <= p.stock_minimo_camara;
          return `
            <button type="button" data-stock-action="quick-out" data-id="${Number(p.id)}" data-loc="${Number(mainCam?.id || 0)}"
              class="min-h-[56px] text-left px-3 py-2 rounded-xl border transition active:scale-[0.98] ${
                isLow
                  ? 'bg-[var(--eg-accent-soft)] border-[var(--eg-accent)]/40 hover:border-[var(--eg-accent)]'
                  : 'bg-[var(--eg-surface-muted)] border-[var(--eg-border)] hover:bg-[var(--eg-surface-hover)]'
              }">
              <p class="font-semibold text-xs text-[var(--eg-ink)] leading-tight truncate">${escapeHTML(p.nombre)}</p>
              <div class="flex items-center justify-between mt-1.5 tabular-nums">
                <span class="text-[11px] ${camQty === 0 ? 'text-rose-700 font-bold' : 'text-[var(--eg-ink-muted)]'}">Cám <strong class="text-[var(--eg-ink)]">${camQty}</strong></span>
                <span class="text-[11px] font-bold bg-[var(--eg-accent)] text-white px-2 py-0.5 rounded-md">−1</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    </div>

    <!-- 2. ENTRADA MANUAL DE LOTE -->
    <details id="stock-new-batch" class="eg-card">
      <summary class="p-3.5 font-semibold text-[var(--eg-ink)] text-sm cursor-pointer select-none">
        + Registrar entrada manual de lote (Cámara o Patio)
      </summary>
      <form data-stock-form="direct-batch" class="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end border-t border-[var(--eg-border)] pt-3">
        <div>
          <label class="eg-label block mb-1">Bebida *</label>
          <select name="producto_id" required class="eg-input w-full px-2.5 py-2 text-xs">
            ${products.map(p => `<option value="${Number(p.id)}">${escapeHTML(p.nombre)} (${escapeHTML(p.unidad)})</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="eg-label block mb-1">Ubicación *</label>
          <select name="ubicacion_id" required class="eg-input w-full px-2.5 py-2 text-xs">
            ${storageLocs.map(l => `<option value="${Number(l.id)}">${escapeHTML(l.nombre)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="eg-label block mb-1">Cantidad *</label>
          <input type="number" name="cantidad" min="1" max="9999" inputmode="numeric" value="10" required class="eg-input w-full px-2.5 py-2 text-xs" />
        </div>
        <div>
          <label class="eg-label block mb-1">Caducidad *</label>
          <input type="date" name="caducidad" value="${getLocalDateString(180)}" required class="eg-input w-full px-2.5 py-2 text-xs" />
        </div>
        <button type="submit" class="min-h-[44px] sm:min-h-0 eg-btn-primary w-full py-2 px-3 text-xs">
          + Meter lote
        </button>
      </form>
    </details>

    <!-- 3. FILTROS Y LISTADO -->
    <div class="eg-card p-4 space-y-3.5">
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div id="stock-almacen-families" class="flex flex-wrap gap-1.5">
          ${FAMILIAS.map(f => `
            <button type="button" data-stock-action="almacen-family" data-family="${f}"
              class="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                stockStore.almacenFamily === f
                  ? 'bg-[var(--eg-accent)] text-white'
                  : 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)] hover:bg-[var(--eg-surface-hover)] border border-[var(--eg-border)]'
              }">
              ${f === 'TODAS' ? 'Todas' : f}
            </button>
          `).join('')}
        </div>

        <div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <input type="text" id="stock-almacen-search" value="${escapeHTML(stockStore.almacenSearch)}"
            placeholder="Buscar bebida..."
            class="eg-input flex-1 sm:w-52 px-3 py-2 text-xs" />
          <div id="stock-almacen-filters" class="flex gap-1.5">
            ${[
              ['TODOS', 'Todo'],
              ['BAJO_MIN', 'Bajo mín.'],
              ['ALERTA_CAD', 'Caducidad'],
            ].map(([id, label]) => `
              <button type="button" data-stock-action="almacen-filter" data-filter="${id}"
                class="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                  stockStore.almacenFilter === id
                    ? 'bg-[var(--eg-ink)] text-[var(--eg-canvas)]'
                    : 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)] border border-[var(--eg-border)] hover:bg-[var(--eg-surface-hover)]'
                }">
                ${label}
              </button>
            `).join('')}
          </div>
        </div>
      </div>

      <div id="stock-almacen-list" class="grid grid-cols-1 md:grid-cols-2 gap-3">
        ${renderAlmacenListHTML()}
      </div>
    </div>
  `;
}

export function renderAlmacenListHTML() {
  const mainCam = stockStore.getMainCamera();
  const patio = stockStore.getPatio();
  const family = stockStore.almacenFamily;
  const filter = stockStore.almacenFilter;
  const search = normalizeText(stockStore.almacenSearch.trim());

  const products = stockStore.getActiveProducts().filter(p => {
    if (family !== 'TODAS' && p.familia !== family) return false;
    if (search && !normalizeText(p.nombre).includes(search) && !normalizeText(p.familia).includes(search)) return false;
    const total = stockStore.getTotalValidStock(p.id);
    const allBatches = stockStore.getBatchesForProduct(p.id, null, false);
    if (filter === 'BAJO_MIN') return total <= p.stock_minimo_camara;
    if (filter === 'ALERTA_CAD') return allBatches.some(b => b.daysLeft <= 45);
    return true;
  });

  if (products.length === 0) {
    const isFiltered = Boolean(search) || family !== 'TODAS' || filter !== 'TODOS';
    const isAdmin = stockStore.isSuperadmin();
    const empty = isFiltered
      ? emptyStateHTML({ text: 'Ninguna bebida coincide con los filtros.', action: 'clear-stock-filters', label: 'Quitar filtros' })
      : emptyStateHTML({
          text: isAdmin ? 'Todavía no hay bebidas en el catálogo.' : 'Todavía no hay bebidas. Pide a Dirección que las dé de alta.',
          action: isAdmin ? 'go-catalog' : '',
          label: 'Añadir bebida',
          iconName: 'wine',
        });
    return `<div class="col-span-full">${empty}</div>`;
  }

  return products.map(p => {
    const camQty = stockStore.getCameraTotal(p.id);
    const patioQty = stockStore.getPatioTotal(p.id);
    const total = camQty + patioQty;
    const isLow = total <= p.stock_minimo_camara;
    const batches = stockStore.getBatchesForProduct(p.id, null, false);
    const firstValidId = batches.find(b => b.daysLeft >= 0)?.id;
    const expiredQty = stockStore.getExpiredTotal(p.id);
    const patioExpired = patio ? stockStore.getExpiredTotal(p.id, patio.id) : 0;

    return `
      <div class="rounded-xl border p-4 space-y-3 transition ${
        isLow ? 'border-[var(--eg-accent)]/45 bg-[var(--eg-accent-soft)]/35' : 'border-[var(--eg-border)] bg-[var(--eg-surface)]'
      }">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="eg-label inline-block px-1.5 py-0.5 rounded bg-[var(--eg-surface-muted)]">${escapeHTML(p.familia)}</span>
            <h4 class="font-display font-semibold text-[var(--eg-ink)] text-base mt-1">${escapeHTML(p.nombre)}</h4>
            <p class="text-[11px] text-[var(--eg-ink-muted)] tabular-nums">Mínimo recomendado: <strong class="text-[var(--eg-ink-soft)]">${Number(p.stock_minimo_camara)}</strong> ${escapeHTML(p.unidad)}</p>
          </div>
          <span class="shrink-0 text-sm font-bold px-2.5 py-1 rounded-lg tabular-nums ${
            isLow ? 'bg-[var(--eg-accent)] text-white' : 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]'
          }">
            ${total} ${escapeHTML(p.unidad)}
          </span>
        </div>

        <!-- Conteo directo Cámara y Patio -->
        <div class="grid grid-cols-2 gap-2 text-xs">
          ${mainCam ? `
            <div class="eg-card-muted p-2.5 space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-[var(--eg-ink-soft)] inline-flex items-center gap-1">${icon('snowflake', 'w-3.5 h-3.5 text-sky-700')} Cámara</span>
                <button type="button" data-stock-action="quick-out" data-id="${Number(p.id)}" data-loc="${Number(mainCam.id)}"
                  class="px-2.5 py-1 rounded-md bg-[var(--eg-accent)] hover:bg-[var(--eg-accent-hover)] text-white font-bold text-[11px] transition">−1</button>
              </div>
              <form data-stock-form="set-count" class="flex gap-1.5">
                <input type="hidden" name="producto_id" value="${Number(p.id)}" />
                <input type="hidden" name="ubicacion_id" value="${Number(mainCam.id)}" />
                <input type="number" name="cantidad_real" min="0" max="9999" inputmode="numeric" value="${camQty}"
                  class="eg-input w-full min-h-[40px] sm:min-h-0 px-2 py-1 font-bold text-center" />
                <button type="submit" class="min-h-[40px] sm:min-h-0 px-2.5 rounded-lg bg-[var(--eg-olive)] hover:opacity-90 text-white font-bold text-[11px]">OK</button>
              </form>
            </div>
          ` : ''}

          ${patio ? `
            <div class="eg-card-muted p-2.5 space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-[var(--eg-ink-soft)] inline-flex items-center gap-1">${icon('sun', 'w-3.5 h-3.5 text-[var(--eg-ochre)]')} Patio</span>
                ${patioQty > 0 ? `
                  <button type="button" data-stock-action="move-patio-cam" data-id="${Number(p.id)}"
                    class="px-2 py-1 rounded-md bg-[var(--eg-surface)] border border-[var(--eg-border-strong)] hover:border-[var(--eg-accent)] text-[var(--eg-ink)] font-semibold text-[11px] inline-flex items-center gap-1" title="Pasar 1 caja de Patio a Cámara">
                    ${icon('arrowRight', 'w-3 h-3 text-[var(--eg-accent)]')} Cám
                  </button>
                ` : `<span class="text-[10px] text-[var(--eg-ink-muted)]">${patioExpired > 0 ? 'Caducado' : 'Vacío'}</span>`}
              </div>
              <form data-stock-form="set-count" class="flex gap-1.5">
                <input type="hidden" name="producto_id" value="${Number(p.id)}" />
                <input type="hidden" name="ubicacion_id" value="${Number(patio.id)}" />
                <input type="number" name="cantidad_real" min="0" max="9999" inputmode="numeric" value="${patioQty}"
                  class="eg-input w-full min-h-[40px] sm:min-h-0 px-2 py-1 font-bold text-center" />
                <button type="submit" class="min-h-[40px] sm:min-h-0 px-2.5 rounded-lg bg-[var(--eg-olive)] hover:opacity-90 text-white font-bold text-[11px]">OK</button>
              </form>
            </div>
          ` : ''}
        </div>

        ${expiredQty > 0 ? `
          <p class="text-[11px] font-semibold text-rose-700 flex items-start gap-1.5">
            ${icon('alert', 'w-3.5 h-3.5 shrink-0 mt-px')}
            <span>${expiredQty} ${escapeHTML(p.unidad)} en lotes caducados: no suman en el stock. Retíralas con Merma −1.</span>
          </p>
        ` : ''}

        <!-- Lotes FEFO -->
        ${batches.length > 0 ? `
          <div class="space-y-1.5 border-t border-[var(--eg-border)] pt-2.5">
            ${batches.map(b => {
              const loc = stockStore.getLocationById(b.ubicacion_id);
              const expired = b.daysLeft < 0;
              const urgent = !expired && b.daysLeft <= 20;
              const warn = !expired && b.daysLeft > 20 && b.daysLeft <= 45;
              const badgeCls = expired
                ? 'bg-rose-700 text-white'
                : urgent
                ? 'bg-rose-100 text-rose-900'
                : warn
                ? 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]'
                : 'bg-[var(--eg-surface)] border border-[var(--eg-border)] text-[var(--eg-ink-soft)]';

              return `
                <div class="flex flex-wrap items-center justify-between gap-1.5 text-xs bg-[var(--eg-surface-muted)] rounded-lg px-2.5 py-1.5 border border-[var(--eg-border)] tabular-nums">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${b.id === firstValidId ? '<span class="text-[9px] font-bold uppercase tracking-wider bg-[var(--eg-accent-soft)] text-[var(--eg-accent)] px-1.5 py-0.5 rounded">1º salir</span>' : ''}
                    <span class="font-bold text-[var(--eg-ink)]">${Number(b.cantidad)} ${escapeHTML(p.unidad)}</span>
                    <span class="text-[var(--eg-ink-muted)]">${loc?.tipo === 'patio' ? 'Patio' : 'Cámara'}</span>
                    <span class="font-mono text-[11px] px-1.5 py-0.5 rounded font-semibold ${badgeCls}">
                      ${expired ? `CADUCADO (${escapeHTML(b.caducidad)})` : `${escapeHTML(b.caducidad)} (${b.daysLeft}d)`}
                    </span>
                  </div>
                  <div class="flex items-center gap-1">
                    <button type="button" data-stock-action="lote-merma" data-id="${Number(p.id)}" data-loc="${Number(b.ubicacion_id)}"
                      class="min-h-[36px] sm:min-h-0 px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px]">Merma −1</button>
                    ${!expired ? `
                      <button type="button" data-stock-action="lote-priority" data-id="${Number(b.id)}" data-current="${b.prioridad_barra ? '1' : '0'}"
                        class="min-h-[36px] sm:min-h-0 px-2 py-1 rounded font-semibold text-[11px] transition ${
                          b.prioridad_barra
                            ? 'bg-[var(--eg-olive)] text-white'
                            : 'bg-[var(--eg-surface)] border border-[var(--eg-border)] text-[var(--eg-ink-soft)]'
                        }">
                        ${b.prioridad_barra ? 'Prioridad barra' : 'Priorizar'}
                      </button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="border-t border-[var(--eg-border)] pt-2.5 flex items-center justify-between gap-2">
            <span class="text-[11px] text-[var(--eg-ink-muted)]">Sin lotes registrados.</span>
            <button type="button" data-stock-action="new-batch" data-id="${Number(p.id)}" class="eg-btn-secondary min-h-[40px] sm:min-h-0 text-[11px] px-3 py-1.5">+ Meter lote</button>
          </div>
        `}
      </div>
    `;
  }).join('');
}