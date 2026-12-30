// src/modules/stock/viewCatalogo.js — Añadir y quitar bebidas de un toque (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { matchesSearch, normalizeText } from '../../utils/text.js';
import { drinkArt } from '../../utils/drinkArt.js';
import { icon } from '../../utils/icons.js';
import { CATALOG, drinkKey } from '../../utils/drinkCatalog.js';
import { renderGroups } from './viewGrupo.js';
import { providerOptions, FAMILIAS } from './viewProveedores.js';

/** La bebida que ya está dada de alta con ese nombre, aunque esté quitada. */
export const findOwn = (nombre) => stockStore.products.find(p => normalizeText(p.nombre) === normalizeText(nombre));

/** Las vuestras que no están en el catálogo y las marcas; si ya tenéis una con otro nombre parecido, sale la vuestra en su sitio. */
export function getCatalogItems(query) {
  const mine = new Map();
  // Si hay dos parecidas, manda la que está en uso
  for (const p of stockStore.products) {
    const key = drinkKey(p.nombre);
    if (!mine.has(key) || (mine.get(key).activo === false && p.activo !== false)) mine.set(key, p);
  }
  const brands = CATALOG.map(c => mine.get(drinkKey(c.nombre)) || c);
  const own = stockStore.products.filter(p => !brands.includes(p));
  return [...own, ...brands].filter(i => matchesSearch(query, [i.nombre, i.familia]));
}

/** Lo que falta por dar de alta de un grupo. Las quitadas a propósito no vuelven solas; el alcohol va de una en una. */
export function getMissing(family) {
  if (family === 'Destilados') return [];
  const mine = new Set(stockStore.products.map(p => drinkKey(p.nombre)));
  return CATALOG.filter(c => c.familia === family && !mine.has(drinkKey(c.nombre)));
}

export function renderCatalogoView({ query, busy: busyNames, family }) {
  return `
    <div class="flex items-start justify-between gap-3">
      <div>
        <h2 class="font-display text-xl font-semibold text-[var(--eg-ink)]">Añadir o quitar bebidas</h2>
        <p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">Toca una para añadirla. Si ya la tienes, tócala para quitarla.</p>
      </div>
      <button type="button" data-stock-action="close-catalog" class="eg-btn-primary shrink-0 min-h-[44px] px-5 text-sm">Hecho</button>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:items-end">
      <input type="search" id="stock-catalog-search" value="${escapeHTML(query)}" maxlength="60" placeholder="Busca o escribe una nueva" aria-label="Buscar o escribir una bebida nueva" class="eg-input w-full min-h-[48px] px-3.5 text-base" />
      ${stockStore.providers.length > 0 ? `
        <label class="flex items-center gap-2 text-sm text-[var(--eg-ink)]"><span class="shrink-0">Las trae</span>
          <select id="stock-catalog-provider" class="eg-input flex-1 min-w-0 min-h-[48px] px-2">${providerOptions()}</select>
        </label>` : ''}
    </div>
    <div id="stock-catalog-list" class="space-y-3">${renderCatalogListHTML({ query, busy: busyNames, family })}</div>
  `;
}

export function renderCatalogListHTML({ query, busy: busyNames, family: chosen }) {
  const items = getCatalogItems(query);
  const name = query.trim();
  const exists = !name || items.some(i => normalizeText(i.nombre) === normalizeText(name));
  return `
    ${exists ? '' : `
      <form data-stock-form="catalog-new" data-name="${escapeHTML(name)}" class="eg-card p-4 space-y-3">
        <p class="text-sm font-semibold text-[var(--eg-ink)] break-words">Añadir «${escapeHTML(name)}» como bebida nueva</p>
        <div class="flex gap-2">
          <select name="familia" aria-label="Tipo de bebida" class="eg-input flex-1 min-w-0 min-h-[48px] px-2">${FAMILIAS.map(f => `<option value="${f}" ${f === chosen ? 'selected' : ''}>${f}</option>`).join('')}</select>
          <button type="submit" class="eg-btn-primary min-h-[48px] px-5 text-sm">Añadir</button>
        </div>
      </form>`}
    ${renderGroups(FAMILIAS.map(f => [f, items.filter(i => (FAMILIAS.includes(i.familia) ? i.familia : 'Otros') === f)]).filter(([, list]) => list.length > 0), {
      showAll: Boolean(name),
      note: (_, list) => `Tienes ${list.filter(i => i.id && i.activo !== false).length} de ${list.length}`,
      body: (family, list) => {
        const missing = name ? 0 : getMissing(family).length;
        return `
          ${missing > 1 ? `<button type="button" data-stock-action="catalog-family" data-family="${escapeHTML(family)}" class="eg-btn-primary w-full min-h-[48px] text-sm">Añadir las ${missing} que faltan</button>` : ''}
          <div class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">${list.map(i => renderItem(i, busyNames)).join('')}</div>`;
      },
    })}
  `;
}

function renderItem(item, busyNames) {
  const own = findOwn(item.nombre);
  const active = Boolean(own && own.activo !== false);
  const busy = busyNames.has(normalizeText(item.nombre));
  return `
    <button type="button" data-stock-action="catalog-toggle" data-name="${escapeHTML(item.nombre)}" data-family="${escapeHTML(item.familia)}" aria-pressed="${active}" ${busy ? 'disabled' : ''}
      class="rounded-xl border p-2 min-h-[44px] flex flex-col items-center text-center text-[var(--eg-ink)] disabled:opacity-50 ${active
        ? 'bg-[var(--eg-olive-soft)] border-[var(--eg-olive)]'
        : 'bg-[var(--eg-surface)] border-[var(--eg-border)] hover:bg-[var(--eg-surface-hover)]'}">
      ${drinkArt(own || item, 'h-20 w-auto shrink-0')}
      <span class="mt-1.5 text-sm leading-tight font-semibold break-words max-w-full">${escapeHTML(item.nombre)}</span>
      <span class="mt-auto pt-1.5 text-sm inline-flex items-center gap-1 ${active ? 'font-semibold text-[var(--eg-olive)]' : 'text-[var(--eg-ink-soft)]'}">${busy ? 'Guardando' : active ? `${icon('check', 'w-4 h-4')} La tienes` : 'Añadir'}</span>
    </button>`;
}
