// src/modules/stock/viewAlmacen.js — Cámara Central + Patio (Operativa diaria sin precios)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';

const FAMILIAS = ['TODAS', 'Cervezas', 'Refrescos', 'Aguas', 'Vinos'];

function normalizeText(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function renderAlmacenShell() {
  const products = stockStore.getActiveProducts();
  const storageLocs = stockStore.getStorageLocations();
  const mainCam = stockStore.getMainCamera();

  // Botones de salida rápida (top 8 bebidas de mayor rotación)
  const quickTop = [...products]
    .sort((a, b) => Number(b.ratio_por_100_pax || 0) - Number(a.ratio_por_100_pax || 0))
    .slice(0, 8);

  return `
    <!-- 1. SALIDA RÁPIDA DE CÁMARA (PENSADA PARA MÓVIL / TABLET EN PUERTA DE CÁMARA) -->
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
      <div>
        <h3 class="font-bold text-stone-900 text-sm">⚡ Salida Rápida de Cámara (-1 caja FEFO)</h3>
        <p class="text-xs text-stone-500">Toca al sacar una caja para barra o salones; descuenta automáticamente el lote más cercano a caducar.</p>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        ${quickTop.map(p => {
          const camQty = stockStore.getCameraTotal(p.id);
          return `
            <button type="button" data-stock-action="quick-out" data-id="${Number(p.id)}" data-loc="${Number(mainCam?.id || 0)}"
              class="min-h-[54px] text-left px-3 py-2 rounded-xl border transition active:scale-[0.98] ${
                camQty <= p.stock_minimo_camara
                  ? 'bg-rose-50 border-rose-300 hover:bg-rose-100'
                  : 'bg-stone-50 border-stone-200 hover:bg-stone-100'
              }">
              <p class="font-bold text-xs text-stone-900 leading-tight truncate">${escapeHTML(p.nombre)}</p>
              <div class="flex items-center justify-between mt-1">
                <span class="text-[11px] font-semibold ${camQty === 0 ? 'text-rose-700' : 'text-stone-600'}">Cám: <strong>${camQty}</strong></span>
                <span class="text-[11px] font-black bg-stone-900 text-white px-2 py-0.5 rounded-md">-1</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    </div>

    <!-- 2. ENTRADA RÁPIDA DE LOTE CON CADUCIDAD -->
    <details class="bg-white rounded-xl border border-stone-200 shadow-sm">
      <summary class="p-3.5 font-bold text-stone-800 text-sm cursor-pointer select-none">
        + Registrar Entrada Manual de Lote (Cámara o Patio)
      </summary>
      <form data-stock-form="direct-batch" class="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end border-t border-stone-100 pt-3">
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Bebida *</label>
          <select name="producto_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2 text-xs bg-white">
            ${products.map(p => `<option value="${Number(p.id)}">${escapeHTML(p.nombre)} (${escapeHTML(p.unidad)})</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Ubicación *</label>
          <select name="ubicacion_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2 text-xs bg-white">
            ${storageLocs.map(l => `<option value="${Number(l.id)}">${escapeHTML(l.nombre)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Cantidad *</label>
          <input type="number" name="cantidad" min="1" max="9999" inputmode="numeric" value="10" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2 text-xs" />
        </div>
        <div>
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Caducidad *</label>
          <input type="date" name="caducidad" value="${getLocalDateString(180)}" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2 text-xs" />
        </div>
        <button type="submit" class="min-h-[44px] sm:min-h-0 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-lg text-xs shadow transition">
          + Meter Lote
        </button>
      </form>
    </details>

    <!-- 3. FILTROS Y LISTADO (CONTENEDOR SEPARADO PARA NO PERDER FOCO AL BUSCAR) -->
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div id="stock-almacen-families" class="flex flex-wrap gap-1.5">
          ${FAMILIAS.map(f => `
            <button type="button" data-stock-action="almacen-family" data-family="${f}"
              class="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-bold ${
                stockStore.almacenFamily === f ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }">
              ${f === 'TODAS' ? 'Todas' : f}
            </button>
          `).join('')}
        </div>

        <div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <input type="text" id="stock-almacen-search" value="${escapeHTML(stockStore.almacenSearch)}"
            placeholder="Buscar bebida (sin tildes)..."
            class="flex-1 sm:w-52 border border-stone-300 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
          <div id="stock-almacen-filters" class="flex gap-1.5">
            ${[
              ['TODOS', 'Todo', 'bg-stone-900 text-white', 'bg-stone-100 text-stone-700'],
              ['BAJO_MIN', 'Bajo mín.', 'bg-amber-600 text-white', 'bg-amber-100 text-amber-900'],
              ['ALERTA_CAD', 'Caducidad', 'bg-rose-600 text-white', 'bg-rose-100 text-rose-800'],
            ].map(([id, label, onCls, offCls]) => `
              <button type="button" data-stock-action="almacen-filter" data-filter="${id}"
                class="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg text-xs font-bold ${stockStore.almacenFilter === id ? onCls : offCls}">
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
    return '<p class="col-span-full py-8 text-center text-stone-400 text-sm">No hay bebidas con este filtro.</p>';
  }

  return products.map(p => {
    const camQty = stockStore.getCameraTotal(p.id);
    const patioQty = stockStore.getPatioTotal(p.id);
    const total = camQty + patioQty;
    const isLow = total <= p.stock_minimo_camara;
    const batches = stockStore.getBatchesForProduct(p.id, null, false);

    return `
      <div class="border rounded-xl p-3.5 space-y-3 ${isLow ? 'border-rose-300 bg-rose-50/30' : 'border-stone-200 bg-white'}">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-stone-100 text-stone-600">${escapeHTML(p.familia)}</span>
            <h4 class="font-bold text-stone-900 text-sm mt-1">${escapeHTML(p.nombre)}</h4>
            <p class="text-[11px] text-stone-500">Mínimo recomendado: <strong>${Number(p.stock_minimo_camara)}</strong> ${escapeHTML(p.unidad)}</p>
          </div>
          <span class="shrink-0 text-sm font-black px-2.5 py-1 rounded-lg ${isLow ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-900'}">
            ${total} ${escapeHTML(p.unidad)}
          </span>
        </div>

        <!-- Conteo directo Cámara y Patio + Traspaso -->
        <div class="grid grid-cols-2 gap-2 text-xs">
          ${mainCam ? `
            <div class="bg-stone-50 border border-stone-200 rounded-xl p-2.5 space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="font-bold text-stone-700">❄️ Cámara</span>
                <button type="button" data-stock-action="quick-out" data-id="${Number(p.id)}" data-loc="${Number(mainCam.id)}"
                  class="px-2.5 py-1 rounded-lg bg-stone-900 hover:bg-stone-700 text-white font-bold text-[11px]">-1</button>
              </div>
              <form data-stock-form="set-count" class="flex gap-1.5">
                <input type="hidden" name="producto_id" value="${Number(p.id)}" />
                <input type="hidden" name="ubicacion_id" value="${Number(mainCam.id)}" />
                <input type="number" name="cantidad_real" min="0" max="9999" inputmode="numeric" value="${camQty}"
                  class="w-full min-h-[40px] sm:min-h-0 border border-stone-300 rounded-lg px-2 py-1 font-bold text-center" />
                <button type="submit" class="min-h-[40px] sm:min-h-0 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]">OK</button>
              </form>
            </div>
          ` : ''}

          ${patio ? `
            <div class="bg-stone-50 border border-stone-200 rounded-xl p-2.5 space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="font-bold text-stone-700">☀️ Patio</span>
                ${patioQty > 0 ? `
                  <button type="button" data-stock-action="move-patio-cam" data-id="${Number(p.id)}"
                    class="px-2 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold text-[11px]" title="Pasar 1 caja de Patio a Cámara">
                    → Cám
                  </button>
                ` : '<span class="text-[10px] text-stone-400">Vacío</span>'}
              </div>
              <form data-stock-form="set-count" class="flex gap-1.5">
                <input type="hidden" name="producto_id" value="${Number(p.id)}" />
                <input type="hidden" name="ubicacion_id" value="${Number(patio.id)}" />
                <input type="number" name="cantidad_real" min="0" max="9999" inputmode="numeric" value="${patioQty}"
                  class="w-full min-h-[40px] sm:min-h-0 border border-stone-300 rounded-lg px-2 py-1 font-bold text-center" />
                <button type="submit" class="min-h-[40px] sm:min-h-0 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]">OK</button>
              </form>
            </div>
          ` : ''}
        </div>

        <!-- Lotes FEFO con caducidad -->
        ${batches.length > 0 ? `
          <div class="space-y-1.5 border-t border-stone-100 pt-2">
            ${batches.map((b, idx) => {
              const loc = stockStore.getLocationById(b.ubicacion_id);
              const expired = b.daysLeft < 0;
              const urgent = !expired && b.daysLeft <= 20;
              const warn = !expired && b.daysLeft > 20 && b.daysLeft <= 45;
              const badgeCls = expired
                ? 'bg-rose-600 text-white'
                : urgent
                ? 'bg-rose-200 text-rose-900'
                : warn
                ? 'bg-amber-200 text-amber-900'
                : 'bg-stone-100 text-stone-700';

              return `
                <div class="flex flex-wrap items-center justify-between gap-1.5 text-xs bg-stone-50 rounded-lg px-2.5 py-1.5 border border-stone-200">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    ${idx === 0 && !expired ? '<span class="text-[10px] font-black bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded">1º SALIR</span>' : ''}
                    <span class="font-bold text-stone-900">${Number(b.cantidad)} ${escapeHTML(p.unidad)}</span>
                    <span class="text-stone-500">${loc?.tipo === 'patio' ? '☀️ Patio' : '❄️ Cám'}</span>
                    <span class="font-mono text-[11px] px-1.5 py-0.5 rounded font-semibold ${badgeCls}">
                      ${expired ? `CADUCADO (${b.caducidad})` : `${escapeHTML(b.caducidad)} (${b.daysLeft}d)`}
                    </span>
                  </div>
                  <div class="flex items-center gap-1">
                    <button type="button" data-stock-action="lote-merma" data-id="${Number(p.id)}" data-loc="${Number(b.ubicacion_id)}"
                      class="min-h-[36px] sm:min-h-0 px-2 py-1 rounded bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold text-[11px]">Merma -1</button>
                    ${!expired ? `
                      <button type="button" data-stock-action="lote-priority" data-id="${Number(b.id)}" data-current="${b.prioridad_barra ? '1' : '0'}"
                        class="min-h-[36px] sm:min-h-0 px-2 py-1 rounded font-bold text-[11px] ${b.prioridad_barra ? 'bg-emerald-600 text-white' : 'bg-stone-200 text-stone-700'}">
                        ${b.prioridad_barra ? '★ Barra' : 'Priorizar'}
                      </button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}