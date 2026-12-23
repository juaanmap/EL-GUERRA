// src/modules/stock/viewFrigos.js — Guía visual de los 15 Frigoríficos (sin conteo diario)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';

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
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-2">
      <h3 class="font-bold text-stone-900 text-sm">🧊 Guía de los ${fridges.length} Frigoríficos de El Guerra</h3>
      <p class="text-xs text-stone-500">
        Mapa de referencia para saber qué bebida va en cada puerta y qué capacidad aproximada tiene. El stock real se descuenta directamente al sacar cajas de <strong>Cámara Central</strong>.
      </p>
    </div>

    ${isAdmin ? `
      <form data-stock-form="assign-fridge-guide" class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
        <div class="sm:col-span-4">
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Frigorífico</label>
          <select name="ubicacion_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2 bg-white">
            ${fridges.map(f => `<option value="${Number(f.id)}">${escapeHTML(f.nombre)}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-4">
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Bebida habitual</label>
          <select name="producto_id" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2 bg-white">
            ${products.map(p => `<option value="${Number(p.id)}">${escapeHTML(p.nombre)}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Caben (cajas)</label>
          <input type="number" name="objetivo" min="1" max="50" value="3" inputmode="numeric" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <button type="submit" class="w-full min-h-[44px] sm:min-h-0 bg-stone-900 hover:bg-stone-700 text-white font-bold py-2 px-3 rounded-lg">+ Añadir a Guía</button>
        </div>
      </form>
    ` : ''}

    <div class="space-y-4">
      ${[...grouped.entries()].map(([area, list]) => `
        <div class="space-y-2">
          <h4 class="text-xs font-black uppercase tracking-wider text-stone-500 px-1">${escapeHTML(area)}</h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            ${list.map(f => {
              const items = stockStore.fridgeStock
                .filter(r => r.ubicacion_id === f.id)
                .map(r => ({ ...r, product: stockStore.getProductById(r.producto_id) }))
                .filter(r => r.product && r.product.activo !== false);

              return `
                <div class="bg-white rounded-xl border border-stone-200 p-3.5 shadow-sm space-y-2">
                  <div class="flex items-center justify-between">
                    <p class="font-bold text-sm text-stone-900">🧊 ${escapeHTML(f.nombre)}</p>
                    <span class="text-[10px] font-bold bg-stone-100 text-stone-600 px-2 py-0.5 rounded-full">${items.length} ref.</span>
                  </div>
                  ${items.length === 0 ? `
                    <p class="text-xs text-stone-400">Sin bebidas asignadas todavía en la guía.</p>
                  ` : `
                    <ul class="space-y-1 text-xs">
                      ${items.map(it => `
                        <li class="flex items-center justify-between bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5">
                          <span class="font-semibold text-stone-800">${escapeHTML(it.product.nombre)}</span>
                          <div class="flex items-center gap-2">
                            <span class="text-[11px] font-mono text-stone-600">~${Number(it.objetivo)} ${escapeHTML(it.product.unidad)}</span>
                            ${isAdmin ? `
                              <button type="button" data-stock-action="remove-fridge-guide" data-id="${Number(it.id)}" class="text-rose-600 font-black px-1">&times;</button>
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