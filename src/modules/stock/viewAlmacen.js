// src/modules/stock/viewAlmacen.js — El almacén con dibujos: cuánto hay en total, en Cámara, en Patio y en Enfermería
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { emptyStateHTML } from '../../utils/emptyState.js';
import { matchesSearch } from '../../utils/text.js';
import { drinkArt } from '../../utils/drinkArt.js';
import { STATUS_META, groupByFamily, hasExpiryAlert, expiryNote, renderMovements, stepButton } from './viewApuntar.js';
import { renderGroups } from './viewGrupo.js';
import { countDue } from './viewConteo.js';

export const unitText = (n, unidad) => `${n} ${Number(n) === 1 ? String(unidad || '').replace(/les$/, 'l').replace(/s$/, '') : unidad}`;

function placeTabs() {
  const tabs = [[null, 'Todo'], ...stockStore.getStorageLocations().map(l => [l.id, stockStore.getPlaceName(l.id)])];
  return `
    <div class="grid gap-1.5 ${tabs.length > 3 ? 'grid-cols-2 min-[380px]:grid-cols-4' : 'grid-cols-3'}">
      ${tabs.map(([id, label]) => {
        const active = stockStore.place === id;
        return `<button type="button" data-stock-action="place" data-loc="${id ?? ''}" aria-pressed="${active}"
          class="min-h-[48px] px-1 rounded-xl text-sm font-semibold border ${active
            ? 'bg-[var(--eg-ink)] text-[var(--eg-canvas)] border-transparent'
            : 'bg-[var(--eg-surface)] text-[var(--eg-ink)] border-[var(--eg-border)]'}">${escapeHTML(label)}</button>`;
      }).join('')}
    </div>`;
}

export function renderAlmacenView() {
  const products = stockStore.getActiveProducts();
  const chip = (id, label, count) => {
    if (count === 0 && stockStore.stockFilter !== id) return '';
    const active = stockStore.stockFilter === id;
    return `<button type="button" data-stock-action="filter" data-filter="${active ? 'TODOS' : id}" aria-pressed="${active}"
      class="shrink-0 min-h-[44px] px-3 rounded-xl text-sm font-semibold border tabular-nums ${active
        ? 'bg-[var(--eg-accent)] text-white border-transparent'
        : 'bg-[var(--eg-surface)] text-[var(--eg-ink)] border-[var(--eg-border)]'}">${label} ${count}</button>`;
  };
  const due = countDue();

  return `
    <div class="rounded-xl p-3.5 flex items-center justify-between gap-3 ${due.today ? 'bg-[var(--eg-ochre-soft)]' : 'bg-[var(--eg-surface-muted)]'}">
      <div class="text-sm text-[var(--eg-ink)]">
        <p class="font-semibold">${escapeHTML(due.title)}</p>
        <p>${escapeHTML(due.text)}</p>
      </div>
      <button type="button" data-stock-action="start-counting" class="${due.today ? 'eg-btn-primary' : 'eg-btn-secondary'} shrink-0 min-h-[48px] px-5 text-sm">Contar</button>
    </div>

    ${placeTabs()}

    <div class="flex flex-wrap gap-2">
      <input type="search" id="stock-almacen-search" value="${escapeHTML(stockStore.almacenSearch)}"
        placeholder="Buscar bebida" aria-label="Buscar bebida" class="eg-input flex-1 min-w-[9rem] min-h-[44px] px-3.5 text-sm" />
      ${chip('FALTAN', 'Faltan', stockStore.getLowStockProducts().length)}
      ${chip('CADUCAN', 'Caducan', products.filter(hasExpiryAlert).length)}
    </div>

    ${stockStore.isSuperadmin() ? '<button type="button" data-stock-action="open-catalog" class="eg-btn-secondary w-full min-h-[48px] text-sm">Añadir o quitar bebidas</button>' : ''}

    <div id="stock-almacen-list" class="space-y-3">${renderAlmacenListHTML()}</div>
    ${renderMovements()}
    <button type="button" data-stock-action="toggle-classic" class="block mx-auto min-h-[44px] px-3 text-sm underline text-[var(--eg-ink-soft)]">Usar la pantalla de antes</button>
  `;
}

export function renderAlmacenListHTML() {
  const { stockFilter: filter, place } = stockStore;
  const all = stockStore.getActiveProducts();
  if (all.length === 0) {
    const isAdmin = stockStore.isSuperadmin();
    return emptyStateHTML({
      text: isAdmin ? 'Todavía no hay bebidas.' : 'Todavía no hay bebidas. Pide a Dirección que las dé de alta.',
      action: isAdmin ? 'go-catalog' : '', label: 'Añadir bebida', iconName: 'wine',
    });
  }
  const products = all.filter(p =>
    matchesSearch(stockStore.almacenSearch, [p.nombre, p.familia])
    && (place === null || stockStore.getProductStores(p).some(l => l.id === place))
    && (filter !== 'FALTAN' || stockStore.getStatus(p) === 'falta')
    && (filter !== 'CADUCAN' || hasExpiryAlert(p)));
  if (products.length === 0) {
    const nothingHere = place !== null && !stockStore.almacenSearch && filter === 'TODOS';
    return emptyStateHTML({
      text: nothingHere ? `No hay nada apuntado en ${stockStore.getPlaceName(place)}.` : 'Ninguna bebida coincide.',
      action: 'clear-stock-filters', label: 'Ver todas',
    });
  }
  return renderGroups(groupByFamily(products), {
    showAll: Boolean(stockStore.almacenSearch.trim()) || filter !== 'TODOS',
    note: (_, list) => {
      const low = list.filter(p => stockStore.getStatus(p) === 'falta').length;
      return `${list.length} ${list.length === 1 ? 'bebida' : 'bebidas'}${low > 0 ? ` · <strong class="${STATUS_META.falta.text}">${low} en falta</strong>` : ''}`;
    },
    body: (_, list) => `<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">${list.map(renderTile).join('')}</div>`,
  });
}

function renderTile(p) {
  const { place } = stockStore;
  const total = stockStore.getTotalValidStock(p.id);
  const status = STATUS_META[stockStore.getStatus(p)];
  const expiry = expiryNote(p);
  const stores = stockStore.getProductStores(p).filter(l => place === null || l.id === place);
  return `
    <article class="eg-card overflow-hidden flex flex-col">
      <button type="button" data-stock-action="open-sheet" data-id="${Number(p.id)}" class="flex-1 w-full px-2 pt-3 pb-1.5 flex flex-col items-center text-center text-[var(--eg-ink)] hover:bg-[var(--eg-surface-hover)]">
        ${drinkArt(p, 'h-24 w-auto shrink-0')}
        <span class="mt-2 text-[15px] font-semibold leading-snug break-words max-w-full">${escapeHTML(p.nombre)}</span>
        <span class="mt-auto pt-1 text-sm tabular-nums">Total <strong class="text-lg">${escapeHTML(unitText(total, p.unidad))}</strong></span>
        <span class="inline-flex items-center gap-1.5 text-sm font-semibold ${status.text}"><span class="w-2.5 h-2.5 rounded-full ${status.dot}"></span>${status.label}</span>
        ${expiry ? `<span class="text-xs font-semibold text-rose-700">${escapeHTML(expiry)}</span>` : ''}
      </button>
      <div class="px-2 pb-2 space-y-2">
        ${stores.map(l => `
          <div class="flex items-center gap-1 border-t border-[var(--eg-border)] pt-2">
            ${stepButton(p, l.id, -1)}
            <span class="flex-1 min-w-[3.6rem] text-center text-[var(--eg-ink)]">
              <strong class="block text-2xl leading-none tabular-nums">${stockStore.getLocationValidTotal(p.id, l.id)}</strong>
              <span class="block text-xs mt-1 text-[var(--eg-ink-soft)]">${escapeHTML(stockStore.getPlaceName(l.id))}</span>
            </span>
            ${stepButton(p, l.id, 1)}
          </div>`).join('')}
      </div>
    </article>`;
}
