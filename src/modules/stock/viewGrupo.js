// src/modules/stock/viewGrupo.js — Grupos que se despliegan (Cervezas, Refrescos…): solo uno abierto a la vez
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { icon } from '../../utils/icons.js';
import { drinkArt } from '../../utils/drinkArt.js';

/** `showAll`: buscando o filtrando se ve todo abierto, sin tener que ir grupo por grupo. */
export function renderGroups(groups, { showAll = false, note, body }) {
  if (showAll || groups.length === 1) {
    return groups.map(([family, list]) => `
      <section>
        <h3 class="font-display text-lg font-semibold text-[var(--eg-ink)] mb-2">${escapeHTML(family)}</h3>
        ${body(family, list)}
      </section>`).join('');
  }
  return groups.map(([family, list]) => {
    const open = stockStore.openFamily === family;
    return `
      <section>
        <h3>
          <button type="button" data-stock-action="toggle-family" data-family="${escapeHTML(family)}" aria-expanded="${open}"
            class="eg-card w-full min-h-[72px] px-3.5 py-2 flex items-center gap-3 text-left text-[var(--eg-ink)] scroll-mt-16 hover:bg-[var(--eg-surface-hover)]">
            <span class="w-9 shrink-0 flex justify-center">${drinkArt(list[0], 'h-14 w-auto')}</span>
            <span class="flex-1 min-w-0">
              <span class="block font-display text-lg font-semibold">${escapeHTML(family)}</span>
              <span class="block text-sm text-[var(--eg-ink-soft)]">${note(family, list)}</span>
            </span>
            <span class="shrink-0 text-sm font-semibold text-[var(--eg-ink-soft)] inline-flex items-center gap-1">${open ? 'Ver menos' : 'Ver'} ${icon('arrowRight', `w-4 h-4 ${open ? '-rotate-90' : 'rotate-90'}`)}</span>
          </button>
        </h3>
        ${open ? `
          <div class="pt-2.5 space-y-2.5">
            ${body(family, list)}
            <button type="button" data-stock-action="toggle-family" data-family="${escapeHTML(family)}" class="eg-btn-secondary w-full min-h-[48px] text-sm">Ocultar ${escapeHTML(family.toLowerCase())}</button>
          </div>` : ''}
      </section>`;
  }).join('');
}
