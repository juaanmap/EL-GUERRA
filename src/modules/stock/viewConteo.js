// src/modules/stock/viewConteo.js — El conteo del domingo: se elige dónde estás y se va bebida por bebida
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { drinkArt } from '../../utils/drinkArt.js';
import { icon } from '../../utils/icons.js';
import { calculateDaysLeft, getLocalDateString } from '../../utils/date.js';
import { groupByFamily } from './viewApuntar.js';

const SPIRITS_EVERY = 13; // días: de domingo a domingo alterno, con uno de margen

const isSpirit = (p) => p?.familia === 'Destilados';
export const countKey = (productId, locId) => `${Number(productId)}:${Number(locId)}`;

/** Días desde el último conteo de las bebidas que cumplen; null si no hay en el último mes. */
function daysSince(test) {
  const last = stockStore.usage
    .filter(m => m.motivo === 'cuadre_semanal' && test(stockStore.getProductById(m.producto_id)))
    .map(m => m.created_at).sort().at(-1);
  return last ? Math.max(0, -calculateDaysLeft(getLocalDateString(0, new Date(last)))) : null;
}

export function countDue(now = new Date()) {
  const drinks = daysSince(p => p && !isSpirit(p));
  const spirits = daysSince(isSpirit);
  const hasSpirits = stockStore.getActiveProducts().some(isSpirit);
  const sunday = now.getDay() === 0;
  const spiritsDue = hasSpirits && (spirits === null || spirits >= SPIRITS_EVERY);
  const ago = (d) => (d === null ? 'sin contar este mes' : d === 0 ? 'contado hoy' : d === 1 ? 'contado ayer' : `contado hace ${d} días`);
  const pending = drinks !== 0 || (spiritsDue && spirits !== 0);
  const today = sunday && pending;
  let text = `Bebidas: ${ago(drinks)}.`;
  if (hasSpirits) text += ` Alcohol: ${ago(spirits)}.`;
  if (today) text = spiritsDue ? 'Bebidas y alcohol.' : 'Solo bebidas. El alcohol, el domingo que viene.';
  return { today, spiritsDue, title: today ? 'Hoy domingo toca contar' : 'Conteo de los domingos', text };
}

/** Lo que se cuenta en un sitio, en el orden de la pantalla. */
export function getCountProducts(locId) {
  const list = stockStore.getActiveProducts().filter(p => stockStore.getProductStores(p).some(l => l.id === locId));
  return groupByFamily(list).flatMap(([, products]) => products);
}

export function getCountChanges(draft) {
  return [...draft].map(([key, value]) => {
    const [productId, locId] = key.split(':').map(Number);
    return { product: stockStore.getProductById(productId), locId, before: stockStore.getLocationValidTotal(productId, locId), after: value };
  }).filter(c => c.product && c.before !== c.after);
}

export function renderConteoView(draft, step) {
  return step ? renderStep(draft, step) : renderPlaces(draft);
}

function renderPlaces(draft) {
  const due = countDue();
  const changes = getCountChanges(draft);
  const places = stockStore.getStorageLocations().map(loc => ({ loc, products: getCountProducts(loc.id) })).filter(p => p.products.length > 0);
  return `
    <div class="flex items-start justify-between gap-3">
      <div>
        <h2 class="font-display text-xl font-semibold text-[var(--eg-ink)]">¿Dónde estás?</h2>
        <p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">Cuenta un sitio entero y luego el siguiente. Si cierras la app, hoy no se pierde.</p>
      </div>
      <button type="button" data-stock-action="toggle-counting" class="eg-btn-secondary shrink-0 min-h-[44px] px-4 text-sm">Salir</button>
    </div>
    <div class="space-y-2.5">
      ${places.map(({ loc, products }) => {
        const done = products.filter(p => draft.has(countKey(p.id, loc.id))).length;
        const complete = done === products.length;
        const onlySpirits = products.every(isSpirit);
        const hint = onlySpirits && !due.spiritsDue ? 'Cada dos domingos. Este no hace falta.' : `${done} de ${products.length} contadas`;
        return `
          <button type="button" data-stock-action="count-place" data-loc="${Number(loc.id)}" class="eg-card w-full min-h-[76px] p-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--eg-surface-hover)]">
            <span>
              <span class="block font-display text-xl font-semibold text-[var(--eg-ink)]">${escapeHTML(stockStore.getPlaceName(loc.id))}</span>
              <span class="block text-sm text-[var(--eg-ink-soft)] tabular-nums">${hint}</span>
            </span>
            ${complete ? icon('check', 'w-6 h-6 shrink-0 text-[var(--eg-olive)]') : icon('arrowRight', 'w-5 h-5 shrink-0 text-[var(--eg-ink-soft)]')}
          </button>`;
      }).join('')}
    </div>
    ${draft.size > 0 ? `
      <section class="eg-card p-4 space-y-3">
        <h3 class="font-semibold text-[var(--eg-ink)]">${changes.length === 0 ? 'Todo coincide con lo que ponía la app' : 'Repasa lo que cambia'}</h3>
        ${changes.length > 0 ? `
          <ul class="text-sm divide-y divide-[var(--eg-border)]">
            ${changes.map(c => `
              <li class="py-2 flex justify-between gap-3 text-[var(--eg-ink)]">
                <span class="min-w-0 break-words">${escapeHTML(c.product.nombre)} <span class="text-[var(--eg-ink-soft)]">(${escapeHTML(stockStore.getPlaceName(c.locId))})</span></span>
                <span class="shrink-0 tabular-nums">había ${c.before}, hay <strong>${Number(c.after)}</strong></span>
              </li>`).join('')}
          </ul>` : ''}
        <button type="button" id="stock-count-save" data-stock-action="save-count" class="eg-btn-primary w-full min-h-[52px] text-base">${stockStore.isSuperadmin() ? 'Guardar y ver el pedido' : 'Guardar conteo'}</button>
      </section>` : ''}
  `;
}

function renderStep(draft, { locId, index }) {
  const products = getCountProducts(locId);
  const p = products[index];
  const key = countKey(p.id, locId);
  const current = stockStore.getLocationValidTotal(p.id, locId);
  const value = draft.get(key);
  return `
    <div class="flex items-center justify-between gap-3">
      <p class="text-sm font-semibold text-[var(--eg-ink)] tabular-nums">${escapeHTML(stockStore.getPlaceName(locId))} · ${index + 1} de ${products.length}</p>
      <button type="button" data-stock-action="count-home" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Terminar aquí</button>
    </div>
    <div class="h-2 rounded-full bg-[var(--eg-surface-muted)] overflow-hidden"><div class="h-full bg-[var(--eg-olive)]" style="width:${Math.round(((index + 1) / products.length) * 100)}%"></div></div>

    <form data-stock-form="count-step" class="eg-card p-5 flex flex-col items-center text-center gap-3 text-[var(--eg-ink)]">
      ${drinkArt(p, 'h-32 w-auto')}
      <h2 class="font-display text-2xl font-semibold break-words max-w-full">${escapeHTML(p.nombre)}</h2>
      <div class="flex items-center justify-center gap-3">
        <button type="button" data-stock-action="count-add" data-delta="-1" aria-label="Una menos" class="eg-icon-btn w-14 h-14 text-2xl font-bold">−</button>
        <input type="number" id="count-value" min="0" max="9999" inputmode="numeric" enterkeyhint="next" value="${value ?? ''}" placeholder="?"
          data-stock-input="count" data-key="${key}" data-current="${current}" aria-label="Cuántas hay de ${escapeHTML(p.nombre)}"
          class="eg-input w-28 h-16 text-center text-3xl font-bold tabular-nums" />
        <button type="button" data-stock-action="count-add" data-delta="1" aria-label="Una más" class="eg-icon-btn w-14 h-14 text-2xl font-bold">+</button>
      </div>
      <p class="text-sm text-[var(--eg-ink-soft)]">Se cuenta en ${escapeHTML(p.unidad)}. En la app pone ${current}.</p>
      <div class="grid grid-cols-2 gap-2 w-full">
        <button type="button" data-stock-action="count-same" class="eg-btn-secondary min-h-[52px] text-base">Sigue en ${current}</button>
        <button type="submit" class="eg-btn-primary min-h-[52px] text-base">Siguiente</button>
      </div>
    </form>
    <button type="button" data-stock-action="count-back" ${index === 0 ? 'disabled' : ''} class="block mx-auto min-h-[44px] px-4 text-sm underline text-[var(--eg-ink-soft)] disabled:opacity-40">Volver a la anterior</button>
    <p class="text-sm text-center text-[var(--eg-ink-soft)]">Si lo dejas vacío, esa bebida no cambia.</p>
  `;
}
