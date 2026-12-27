// src/modules/stock/viewFrigos.js — Guía visual de los 15 Frigoríficos (sin conteo diario)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { icon } from '../../utils/icons.js';

function inferArea(name) {
  const n = String(name || '');
  if (n.includes('Cocina')) return 'Puente Cocina';
  if (n.includes('Terraza')) return 'Terraza Exterior';
  if (n.includes('Barra')) return 'Barra Principal';
  if (n.includes('Casona')) return 'La Casona';
  if (n.includes('Andalucía')) return 'Salón Andalucía';
  return 'Planta Alta (Sierra Nevada / Don José)';
}

export function renderFrigosView() {
  const fridges = stockStore.getFridges();
  const isAdmin = stockStore.isSuperadmin();
  const products = stockStore.getActiveProducts();

  const grouped = new Map();
  fridges.forEach(f => {
    const area = inferArea(f.nombre);
    if (!grouped.has(area)) grouped.set(area, []);
    grouped.get(area).push(f);
  });

  return `
    <div class="eg-card p-4 space-y-1.5">
      <h3 class="font-display font-semibold text-[var(--eg-ink)] text-base flex items-center gap-2">
        ${icon('fridge', 'w-4 h-4 text-[var(--eg-accent)]')} Guía de los ${fridges.length} frigoríficos de El Guerra
      </h3>
      <p class="text-xs text-[var(--eg-ink-muted)]">
        Mapa de referencia para saber qué bebida va en cada puerta y su capacidad orientativa. El stock real se descuenta al sacar cajas de <strong class="text-[var(--eg-ink-soft)]">Cámara Central</strong>.
      </p>
    </div>

    ${isAdmin ? `
      <form data-stock-form="assign-fridge-guide" class="eg-card p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
        <div class="sm:col-span-4">
          <label class="eg-label block mb-1">Frigorífico</label>
          <select name="ubicacion_id" required class="eg-input w-full px-2.5 py-2">
            ${fridges.map(f => `<option value="${Number(f.id)}">${escapeHTML(f.nombre)}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-4">
          <label class="eg-label block mb-1">Bebida habitual</label>
          <select name="producto_id" required class="eg-input w-full px-2.5 py-2">
            ${products.map(p => `<option value="${Number(p.id)}">${escapeHTML(p.nombre)}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="eg-label block mb-1">Capacidad</label>
          <input type="number" name="objetivo" min="1" max="50" value="3" inputmode="numeric" required class="eg-input w-full px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <button type="submit" class="w-full min-h-[44px] sm:min-h-0 eg-btn-primary py-2 px-3">+ Añadir a guía</button>
        </div>
      </form>
    ` : ''}

    <div class="space-y-5">
      ${[...grouped.entries()].map(([area, list]) => `
        <div class="space-y-2.5">
          <h4 class="eg-label px-1">${escapeHTML(area)}</h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            ${list.map(f => {
              const items = stockStore.fridgeStock
                .filter(r => r.ubicacion_id === f.id)
                .map(r => ({ ...r, product: stockStore.getProductById(r.producto_id) }))
                .filter(r => r.product && r.product.activo !== false);

              return `
                <div class="eg-card p-4 space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <p class="font-display font-semibold text-base text-[var(--eg-ink)] flex items-center gap-1.5">
                      ${icon('fridge', 'w-3.5 h-3.5 text-[var(--eg-ink-muted)]')} ${escapeHTML(f.nombre)}
                    </p>
                    <span class="text-[10px] font-bold bg-[var(--eg-surface-muted)] text-[var(--eg-ink-muted)] px-2 py-0.5 rounded-full tabular-nums">${items.length} ref.</span>
                  </div>
                  ${items.length === 0 ? `
                    <p class="text-xs text-[var(--eg-ink-muted)]">Sin bebidas asignadas todavía en la guía.</p>
                  ` : `
                    <ul class="space-y-1.5 text-xs">
                      ${items.map(it => `
                        <li class="flex items-center justify-between eg-card-muted px-2.5 py-1.5">
                          <span class="font-semibold text-[var(--eg-ink)]">${escapeHTML(it.product.nombre)}</span>
                          <div class="flex items-center gap-2 tabular-nums">
                            <span class="text-[11px] font-mono text-[var(--eg-ink-soft)]">~${Number(it.objetivo)} ${escapeHTML(it.product.unidad)}</span>
                            ${isAdmin ? `
                              <button type="button" data-stock-action="remove-fridge-guide" data-id="${Number(it.id)}" class="text-rose-700 font-black px-1">&times;</button>
                            ` : ''}
                          </div>
                        </li>
                      `).join('')}
                    </ul>
                  `}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `).join('')}
    </div>
  `;
}