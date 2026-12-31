// src/modules/stock/viewApuntar.js — Ficha de una bebida, sus botones −1 y +1, y los últimos apuntes
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { formatLocalDateTime } from '../../utils/date.js';
import { meterHTML } from '../../utils/meter.js';
import { icon } from '../../utils/icons.js';
import { drinkArt } from '../../utils/drinkArt.js';

const FAMILY_ORDER = ['Cervezas', 'Refrescos', 'Aguas', 'Vinos', 'Destilados', 'Otros'];

export const STATUS_META = {
  falta: { label: 'Falta', tone: 'bad', dot: 'bg-[var(--eg-accent)]', text: 'text-[var(--eg-accent)]' },
  justo: { label: 'Justo', tone: 'warn', dot: 'bg-[var(--eg-ochre)]', text: 'text-[var(--eg-ochre)]' },
  bien: { label: 'Bien', tone: 'ok', dot: 'bg-[var(--eg-olive)]', text: 'text-[var(--eg-olive)]' },
};

const MOVE_LABELS = {
  salida_barra: 'Sacado',
  merma: 'Tirado',
  enfriar: 'Patio a Cámara',
  cuadre_semanal: 'Conteo',
  albaran: 'Pedido recibido',
  entrada_manual: 'Ha llegado',
};

export function groupByFamily(products) {
  const groups = new Map();
  products.forEach(p => {
    const family = FAMILY_ORDER.includes(p.familia) ? p.familia : 'Otros';
    if (!groups.has(family)) groups.set(family, []);
    groups.get(family).push(p);
  });
  return FAMILY_ORDER.filter(f => groups.has(f)).map(f => [f, groups.get(f)]);
}

export function hasExpiryAlert(product) {
  return stockStore.getBatchesForProduct(product.id).some(b => b.daysLeft <= 45);
}

export function expiryNote(product) {
  const batches = stockStore.getBatchesForProduct(product.id);
  const expired = stockStore.getExpiredTotal(product.id);
  if (expired > 0) return `${expired} caducada${expired === 1 ? '' : 's'}: retirar`;
  const next = Math.min(...batches.map(b => b.daysLeft));
  if (next === 0) return 'Caduca hoy';
  return next <= 45 ? `Caduca en ${next} día${next === 1 ? '' : 's'}` : '';
}

export function renderMovements() {
  const moves = stockStore.movements;
  if (!stockStore.isSuperadmin() || moves.length === 0) return '';
  return `
    <details class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">Últimos apuntes</summary>
      <div class="divide-y divide-[var(--eg-border)] border-t border-[var(--eg-border)] max-h-96 overflow-y-auto">
        ${moves.map(m => `
          <div class="px-3.5 py-2.5 flex justify-between gap-3 text-sm">
            <div class="min-w-0">
              <p class="text-[var(--eg-ink)]">${escapeHTML(m.producto_nombre)}</p>
              <p class="text-xs text-[var(--eg-ink-soft)] break-words">${escapeHTML(MOVE_LABELS[m.motivo] || m.detalle || m.motivo || '')} · ${escapeHTML(formatLocalDateTime(m.created_at))} · ${escapeHTML(m.usuario || '')}</p>
            </div>
            <strong class="shrink-0 tabular-nums text-[var(--eg-ink)]">${Number(m.cantidad) > 0 ? '+' : ''}${Number(m.cantidad)}</strong>
          </div>
        `).join('')}
      </div>
    </details>
  `;
}

const METER_SCALE = 2.5; // la barra entera son dos veces y media el mínimo

/** Lo que hay frente al mínimo. La marca cae siempre en el mismo punto, para comparar unas bebidas con otras. */
export function stockMeterHTML(p, total, status) {
  const min = Number(p.stock_minimo_camara || 0);
  if (min <= 0) return '';
  return `
    <span class="block w-full mt-1.5">
      ${meterHTML({ value: total, limit: min, scale: min * METER_SCALE, tone: status.tone, label: `Hay ${total}, mínimo ${min}` })}
      <span class="relative block h-4 mt-1 text-xs leading-4 text-[var(--eg-ink-muted)]"><span class="absolute -translate-x-1/2 whitespace-nowrap tabular-nums" style="left:${100 / METER_SCALE}%">mín. ${min}</span></span>
    </span>`;
}

/** −1 o +1 de una bebida en un sitio. */
export function stepButton(p, locId, delta) {
  const out = delta < 0;
  const none = out && stockStore.getLocationValidTotal(p.id, locId) === 0;
  return `<button type="button" data-stock-action="${out ? 'quick-out' : 'quick-in'}" data-id="${Number(p.id)}" data-loc="${Number(locId)}" ${none ? 'disabled' : ''}
    aria-label="${out ? 'Quitar' : 'Añadir'} 1 de ${escapeHTML(p.nombre)} en ${escapeHTML(stockStore.getPlaceName(locId))}"
    class="eg-step flex-1 min-w-[44px] min-h-[48px] rounded-xl border text-lg font-bold tabular-nums select-none disabled:opacity-35 ${out
      ? 'bg-[var(--eg-accent-soft)] text-[var(--eg-accent)] border-[var(--eg-accent)]'
      : 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)] border-[var(--eg-olive)]'}">${out ? '−1' : '+1'}</button>`;
}

/** Ficha de una bebida: todo lo que no es un simple −1. */
export function renderSheetHTML(p) {
  const patioQty = stockStore.getPatioTotal(p.id);
  const expires = p.familia !== 'Destilados';
  const status = STATUS_META[stockStore.getStatus(p)];
  const total = stockStore.getTotalValidStock(p.id);
  const batches = stockStore.getBatchesForProduct(p.id);
  const locQty = stockStore.getProductStores(p)
    .map(l => [l, escapeHTML(stockStore.getPlaceName(l.id)), stockStore.getLocationValidTotal(p.id, l.id)]);
  const canChill = Boolean(stockStore.getMainCamera()) && locQty.some(([l]) => l.id === stockStore.getPatio()?.id);
  const cols = locQty.length === 1 ? 'grid-cols-1' : 'grid-cols-2';

  return `
    <div class="flex items-start justify-between gap-3 text-[var(--eg-ink)]">
      ${drinkArt(p, 'h-16 w-auto shrink-0')}
      <div class="flex-1 min-w-0">
        <h3 id="stock-sheet-title" class="font-display text-xl font-semibold text-[var(--eg-ink)]">${escapeHTML(p.nombre)}</h3>
        <p class="text-sm font-semibold ${status.text}">${status.label}: ${total} ${escapeHTML(p.unidad)}</p>
        <div class="max-w-[14rem]">${stockMeterHTML(p, total, status)}</div>
      </div>
      <button type="button" data-close-modal="stock-sheet" aria-label="Cerrar" class="eg-icon-btn w-11 h-11 text-xl">&times;</button>
    </div>

    <div class="grid ${cols} gap-2">
      ${locQty.map(([loc, label, qty]) => `
        <div class="eg-card-muted p-3 text-center">
          <p class="text-sm text-[var(--eg-ink-soft)]">${label}</p>
          <p class="text-3xl font-bold tabular-nums text-[var(--eg-ink)]"><span data-qty="${Number(p.id)}:${Number(loc.id)}">${qty}</span></p>
          <div class="flex gap-2 mt-2">${stepButton(p, loc.id, -1)}${stepButton(p, loc.id, 1)}</div>
        </div>
      `).join('')}
    </div>
    ${canChill ? `
      <button type="button" data-stock-action="move-patio-cam" data-id="${Number(p.id)}" ${patioQty === 0 ? 'disabled' : ''}
        class="eg-btn-secondary w-full min-h-[48px] text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40">
        Pasar 1 de Patio a Cámara ${icon('arrowRight', 'w-4 h-4')}
      </button>
    ` : ''}

    <details class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">Ha llegado bebida</summary>
      <form data-stock-form="direct-batch" class="p-3.5 pt-0 space-y-3">
        <input type="hidden" name="producto_id" value="${Number(p.id)}" />
        <div class="grid grid-cols-2 gap-2">
          <label class="text-xs text-[var(--eg-ink-soft)]">Cuántas
            <input type="number" name="cantidad" min="1" max="9999" inputmode="numeric" required class="eg-input w-full h-12 px-3 mt-1 text-lg font-bold" />
          </label>
          <label class="text-xs text-[var(--eg-ink-soft)]">Dónde
            <select name="ubicacion_id" class="eg-input w-full h-12 px-2 mt-1">
              ${locQty.map(([loc, label]) => `<option value="${Number(loc.id)}">${label}</option>`).join('')}
            </select>
          </label>
        </div>
        ${expires ? `<label class="block text-xs text-[var(--eg-ink-soft)]">Caduca (si lo dejas vacío, en 6 meses)
          <input type="date" name="caducidad" class="eg-input w-full h-12 px-3 mt-1" />
        </label>` : ''}
        <button type="submit" class="eg-btn-primary w-full min-h-[48px] text-sm">Guardar entrada</button>
      </form>
    </details>

    <details class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">Corregir la cantidad</summary>
      <form data-stock-form="fix-count" data-id="${Number(p.id)}" class="p-3.5 pt-0 space-y-3">
        <div class="grid ${cols} gap-2">
          ${locQty.map(([loc, label, qty]) => `
            <label class="text-xs text-[var(--eg-ink-soft)]">${label}
              <input type="number" data-loc="${Number(loc.id)}" data-current="${qty}" value="${qty}" min="0" max="9999" inputmode="numeric" required
                class="eg-input w-full h-12 px-3 mt-1 text-lg font-bold" />
            </label>
          `).join('')}
        </div>
        <button type="submit" class="eg-btn-primary w-full min-h-[48px] text-sm">Guardar cantidad</button>
      </form>
    </details>

    <details class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">${expires ? 'Rota o caducada' : 'Rota'}</summary>
      <div class="p-3.5 pt-0 space-y-2">
        <p class="text-xs text-[var(--eg-ink-soft)]">${expires ? 'Se retira primero lo caducado y no cuenta como gasto.' : 'No cuenta como gasto.'}</p>
        <div class="grid ${cols} gap-2">
          ${locQty.map(([loc, label, qty]) => `
            <button type="button" data-stock-action="lote-merma" data-id="${Number(p.id)}" data-loc="${Number(loc.id)}"
              ${qty + stockStore.getExpiredTotal(p.id, loc.id) === 0 ? 'disabled' : ''}
              class="eg-btn-secondary min-h-[48px] text-sm disabled:opacity-40">Tirar 1 de ${label}</button>
          `).join('')}
        </div>
      </div>
    </details>

    ${expires && batches.length > 0 ? `
      <div>
        <p class="text-sm font-semibold text-[var(--eg-ink-soft)] mb-1.5">Caducidades</p>
        <ul class="eg-card divide-y divide-[var(--eg-border)] text-sm">
          ${batches.map(b => `
            <li class="flex items-center justify-between gap-2 px-3.5 py-2">
              <span class="tabular-nums ${b.daysLeft < 0 ? 'text-[var(--eg-danger)] font-semibold' : 'text-[var(--eg-ink)]'}">
                ${Number(b.cantidad)} en ${escapeHTML(stockStore.getPlaceName(b.ubicacion_id))} · ${b.daysLeft < 0 ? 'caducó' : 'caduca'} ${escapeHTML(String(b.caducidad).split('-').reverse().join('/'))}
              </span>
              ${b.daysLeft >= 0 ? `
                <button type="button" data-stock-action="lote-priority" data-id="${Number(b.id)}" data-current="${b.prioridad_barra ? '1' : '0'}"
                  aria-pressed="${Boolean(b.prioridad_barra)}"
                  class="shrink-0 min-h-[40px] px-3 rounded-lg text-xs font-semibold ${b.prioridad_barra ? 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]' : 'text-[var(--eg-ink-soft)] border border-[var(--eg-border)]'}">
                  ${b.prioridad_barra ? 'Sale primero' : 'Sacar antes'}
                </button>
              ` : ''}
            </li>
          `).join('')}
        </ul>
      </div>
    ` : ''}
  `;
}
