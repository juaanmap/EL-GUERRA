// src/modules/stock/viewProveedores.js — Cómo va cada proveedor y qué bebidas lleva (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { drinkArt, getArt, SHAPES, COLORS } from '../../utils/drinkArt.js';
import { STATUS_META } from './viewApuntar.js';

export const FAMILIAS = ['Cervezas', 'Refrescos', 'Aguas', 'Vinos', 'Destilados', 'Otros'];
const shortDate = (iso) => String(iso || '').slice(5, 10).split('-').reverse().join('/');

export function providerOptions(selectedProduct = null) {
  return `<option value="">Sin proveedor</option>${stockStore.providers.map(pr =>
    `<option value="${Number(pr.id)}" ${selectedProduct && stockStore.isProductFromProvider(selectedProduct, pr) ? 'selected' : ''}>${escapeHTML(pr.nombre)}</option>`
  ).join('')}`;
}

function providerSummary(products, orders) {
  if (orders.length > 0) return { text: 'Pedido en camino', cls: 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]' };
  if (products.length === 0) return { text: 'Sin bebidas', cls: 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)]' };
  const toOrder = products.filter(p => stockStore.getRecommendedBoxes(p) > 0).length;
  if (toOrder > 0) return { text: `Toca pedir ${toOrder}`, cls: 'bg-[var(--eg-accent-soft)] text-[var(--eg-accent)]' };
  return { text: 'Todo bien', cls: 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]' };
}

const UNITS = ['cajas', 'botellas', 'barriles', 'packs'];

/** Solo si la base de datos ya guarda el dibujo (SQL 13). */
function artFields(p) {
  if (!('dibujo' in p)) return '';
  const art = getArt(p);
  const select = (name, label, options, value) => `
    <label class="min-w-0 text-xs text-[var(--eg-ink-soft)]">${label}
      <select name="${name}" class="eg-input w-full h-11 px-1.5 mt-1">${options.map(([k, text]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${text}</option>`).join('')}</select>
    </label>`;
  const colors = Object.entries(COLORS).map(([k, [text]]) => [k, text]);
  return `
    <div class="flex items-center gap-3 text-[var(--eg-ink)]">
      <span data-art-preview class="shrink-0">${drinkArt(p, 'h-16 w-auto')}</span>
      <div class="flex-1 min-w-0 grid grid-cols-3 gap-2">
        ${select('art-shape', 'Dibujo', Object.entries(SHAPES), art[0])}
        ${select('art-color', 'Color', colors, art[1])}
        ${select('art-label', 'Etiqueta', colors, art[2])}
      </div>
    </div>`;
}

function renderProductRow(p) {
  const status = STATUS_META[stockStore.getStatus(p)];
  return `
    <details>
      <summary class="px-3.5 min-h-[48px] py-2 flex items-center gap-3 cursor-pointer select-none">
        <span class="w-2 h-2 rounded-full shrink-0 ${status.dot}"></span>
        <span class="flex-1 min-w-0 text-[15px] text-[var(--eg-ink)]">${escapeHTML(p.nombre)}</span>
        <span class="text-sm tabular-nums ${status.text} font-semibold">${status.label} · ${stockStore.getTotalValidStock(p.id)}</span>
      </summary>
      ${productFormHTML(p)}
    </details>
  `;
}

/** Cambiar una bebida: aquí y en su ficha del almacén. */
export function productFormHTML(p) {
  const empty = stockStore.getBatchesForProduct(p.id).length === 0;
  return `
      <form data-stock-form="edit-product" data-id="${Number(p.id)}" class="px-3.5 pb-3.5 pt-1 space-y-2.5">
        <label class="block text-xs text-[var(--eg-ink-soft)]">Nombre
          <input type="text" name="nombre" required maxlength="60" value="${escapeHTML(p.nombre)}" class="eg-input w-full h-11 px-3 mt-1" />
        </label>
        ${empty ? `<label class="block text-xs text-[var(--eg-ink-soft)]">Tipo
          <select name="familia" class="eg-input w-full h-11 px-2 mt-1">${FAMILIAS.map(f => `<option value="${f}" ${f === p.familia ? 'selected' : ''}>${f}</option>`).join('')}</select>
        </label>` : ''}
        <label class="block text-xs text-[var(--eg-ink-soft)]">Proveedor
          <select name="proveedor_id" class="eg-input w-full h-11 px-2 mt-1">${providerOptions(p)}</select>
        </label>
        <label class="block text-xs text-[var(--eg-ink-soft)]">Se cuenta por
          <select name="unidad" class="eg-input w-full h-11 px-2 mt-1">${[...new Set([...UNITS, p.unidad])].map(u => `<option value="${escapeHTML(u)}" ${u === p.unidad ? 'selected' : ''}>${escapeHTML(u)}</option>`).join('')}</select>
        </label>
        ${artFields(p)}
        <div class="grid grid-cols-2 gap-2">
          <label class="text-xs text-[var(--eg-ink-soft)]">Mínimo que quieres tener
            <input type="number" name="stock_minimo_camara" min="0" inputmode="numeric" value="${Number(p.stock_minimo_camara || 0)}" class="eg-input w-full h-11 px-3 mt-1" />
          </label>
          <label class="text-xs text-[var(--eg-ink-soft)]">Gasto por 100 personas
            <input type="number" name="ratio_por_100_pax" min="0" step="0.01" inputmode="decimal" value="${Number(p.ratio_por_100_pax || 0)}" class="eg-input w-full h-11 px-3 mt-1" />
          </label>
        </div>
        <div class="flex gap-2">
          <button type="submit" class="eg-btn-primary flex-1 min-h-[44px] text-sm">Guardar</button>
          <button type="button" data-stock-action="remove-product" data-id="${Number(p.id)}" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Quitar</button>
        </div>
      </form>
  `;
}

function renderReceiveForm(order) {
  return `
    <form data-stock-form="receive-order" data-order-id="${Number(order.id)}" class="space-y-3 pt-3">
      <p class="text-sm text-[var(--eg-ink-soft)]">Pon lo que ha llegado. Si falta algo, queda pendiente.</p>
      ${order.lineas.map(l => {
        const left = Math.max(0, Number(l.cantidad_pedida || 0) - Number(l.cantidad_recibida || 0));
        return `
          <div data-receive-row data-product-id="${Number(l.producto_id)}" class="space-y-1.5 border-t border-[var(--eg-border)] pt-2.5">
            <p class="text-sm font-semibold text-[var(--eg-ink)]">${escapeHTML(l.nombre)}</p>
            <div class="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
              <label class="text-xs text-[var(--eg-ink-soft)]">Llegan
                <input type="number" name="qty_rec" min="0" max="9999" inputmode="numeric" value="${left}" class="eg-input w-full h-11 px-2 mt-1 text-center font-bold" />
              </label>
              ${stockStore.getProductById(l.producto_id)?.familia === 'Destilados' ? '<input type="hidden" name="cad_rec" value="2099-12-31" />' : `<label class="text-xs text-[var(--eg-ink-soft)]">Caduca
                <input type="date" name="cad_rec" value="${getLocalDateString(180)}" class="eg-input min-w-0 w-full h-11 px-2 mt-1" />
              </label>`}
            </div>
          </div>
        `;
      }).join('')}
      <label class="block text-xs text-[var(--eg-ink-soft)]">Dónde se guarda
        <select name="ubicacion_id" class="eg-input w-full h-11 px-2 mt-1">
          ${stockStore.getStorageLocations().map(loc => `<option value="${Number(loc.id)}">${escapeHTML(loc.nombre)}</option>`).join('')}
        </select>
      </label>
      <button type="submit" class="eg-btn-primary w-full min-h-[48px] text-sm">Confirmar llegada</button>
    </form>
  `;
}

function renderOrder(order) {
  const open = stockStore.expandedReceiveOrderId === order.id;
  const lines = Array.isArray(order.lineas) ? order.lineas : [];
  return `
    <div class="px-3.5 py-3 bg-[var(--eg-ochre-soft)] border-b border-[var(--eg-border)]">
      <p class="text-sm font-semibold text-[var(--eg-ink)]">Pedido del ${escapeHTML(shortDate(order.fecha_pedido))}</p>
      <ul class="text-sm text-[var(--eg-ink)] mt-1">
        ${lines.map(l => {
          const left = Math.max(0, Number(l.cantidad_pedida || 0) - Number(l.cantidad_recibida || 0));
          return `<li class="flex justify-between gap-3"><span>${escapeHTML(l.nombre)}</span><span class="tabular-nums">${left > 0 ? `faltan ${left}` : 'recibida'}</span></li>`;
        }).join('')}
      </ul>
      <div class="flex gap-2 mt-3">
        <button type="button" data-stock-action="toggle-receive" data-id="${Number(order.id)}" class="${open ? 'eg-btn-secondary' : 'eg-btn-primary'} flex-1 min-h-[44px] text-sm">${open ? 'Cerrar' : 'Ha llegado'}</button>
        <button type="button" data-stock-action="cancel-order" data-id="${Number(order.id)}" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Anular</button>
      </div>
      ${open ? renderReceiveForm({ ...order, lineas: lines }) : ''}
    </div>
  `;
}

function providerFields(pr = {}) {
  return `
    <label class="block text-xs text-[var(--eg-ink-soft)]">Nombre
      <input type="text" name="nombre" required value="${escapeHTML(pr.nombre || '')}" class="eg-input w-full h-11 px-3 mt-1" />
    </label>
    <div class="grid grid-cols-2 gap-2">
      <label class="text-xs text-[var(--eg-ink-soft)]">WhatsApp
        <input type="tel" name="telefono_wa" value="${escapeHTML(pr.telefono_wa || '')}" placeholder="34600111222" class="eg-input w-full h-11 px-3 mt-1" />
      </label>
      <label class="text-xs text-[var(--eg-ink-soft)]">Días de reparto
        <input type="text" name="dias_reparto" value="${escapeHTML(pr.dias_reparto || '')}" placeholder="Lunes y jueves" class="eg-input w-full h-11 px-3 mt-1" />
      </label>
    </div>
    <label class="block text-xs text-[var(--eg-ink-soft)]">Notas
      <input type="text" name="notas" value="${escapeHTML(pr.notas || '')}" class="eg-input w-full h-11 px-3 mt-1" />
    </label>
    <button type="submit" class="eg-btn-primary w-full min-h-[44px] text-sm">Guardar proveedor</button>
  `;
}

export function renderProveedoresView() {
  const providers = stockStore.providers.filter(p => p.activo !== false);
  const assigned = new Set(providers.flatMap(pr => stockStore.getProviderProducts(pr).map(p => p.id)));
  const orphans = stockStore.getActiveProducts().filter(p => !assigned.has(p.id));
  const hidden = stockStore.products.filter(p => p.activo === false);
  const looseOrders = stockStore.getOpenOrders().filter(o => !providers.some(pr => stockStore.isOrderFromProvider(o, pr)));

  return `
    <div>
      <h2 class="font-display text-xl font-semibold text-[var(--eg-ink)]">Proveedores</h2>
      <p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">Cómo va cada uno y qué lleva. Toca una bebida para cambiarla.</p>
    </div>

    ${orphans.length > 0 ? `
      <section class="eg-card overflow-hidden">
        <h3 class="px-3.5 py-3 font-semibold text-[var(--eg-ink)] bg-[var(--eg-ochre-soft)]">Sin proveedor: elige quién las trae</h3>
        <div class="divide-y divide-[var(--eg-border)]">${orphans.map(renderProductRow).join('')}</div>
      </section>
    ` : ''}
    ${looseOrders.length > 0 ? `
      <section class="eg-card overflow-hidden">
        <h3 class="px-3.5 py-3 font-semibold text-[var(--eg-ink)]">Otros pedidos en camino</h3>
        ${looseOrders.map(renderOrder).join('')}
      </section>
    ` : ''}

    ${providers.map(pr => {
      const products = stockStore.getProviderProducts(pr);
      const orders = stockStore.getOpenOrders().filter(o => stockStore.isOrderFromProvider(o, pr));
      const summary = providerSummary(products, orders);
      const last = stockStore.orders.find(o => o.estado !== 'Cancelado' && stockStore.isOrderFromProvider(o, pr));
      return `
        <section class="eg-card overflow-hidden">
          <div class="px-3.5 py-3 border-b border-[var(--eg-border)]">
            <div class="flex items-start justify-between gap-3">
              <h3 class="font-display text-lg font-semibold text-[var(--eg-ink)] min-w-0">${escapeHTML(pr.nombre)}</h3>
              <span class="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${summary.cls}">${summary.text}</span>
            </div>
            <p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">Reparte: ${escapeHTML(pr.dias_reparto || 'sin días puestos')} · ${last ? `último pedido ${escapeHTML(shortDate(last.fecha_pedido))}` : 'sin pedidos recientes'}</p>
            ${pr.notas ? `<p class="text-sm text-[var(--eg-ink-soft)]">${escapeHTML(pr.notas)}</p>` : ''}
          </div>
          ${orders.map(renderOrder).join('')}
          <div class="divide-y divide-[var(--eg-border)]">
            ${products.length > 0 ? products.map(renderProductRow).join('') : '<p class="px-3.5 py-3 text-sm text-[var(--eg-ink-soft)]">Aún no lleva ninguna bebida.</p>'}
          </div>
          <details class="border-t border-[var(--eg-border)]">
            <summary class="px-3.5 py-3 text-sm font-semibold text-[var(--eg-ink-soft)] cursor-pointer select-none">Editar proveedor</summary>
            <form data-stock-form="edit-provider" class="px-3.5 pb-3.5 space-y-2.5">
              <input type="hidden" name="id" value="${Number(pr.id)}" />
              ${providerFields(pr)}
            </form>
          </details>
        </section>
      `;
    }).join('')}

    <details id="stock-new-product" class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">Añadir bebida</summary>
      <form data-stock-form="new-product" class="px-3.5 pb-3.5 space-y-2.5">
        <label class="block text-xs text-[var(--eg-ink-soft)]">Nombre
          <input type="text" name="nombre" required placeholder="Cerveza Victoria" class="eg-input w-full h-11 px-3 mt-1" />
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="text-xs text-[var(--eg-ink-soft)]">Tipo
            <select name="familia" class="eg-input w-full h-11 px-2 mt-1">${FAMILIAS.map(f => `<option value="${f}">${f}</option>`).join('')}</select>
          </label>
          <label class="text-xs text-[var(--eg-ink-soft)]">Mínimo que quieres tener
            <input type="number" name="stock_minimo_camara" min="0" value="5" inputmode="numeric" class="eg-input w-full h-11 px-3 mt-1" />
          </label>
        </div>
        <label class="block text-xs text-[var(--eg-ink-soft)]">Proveedor
          <select name="proveedor_id" class="eg-input w-full h-11 px-2 mt-1">${providerOptions()}</select>
        </label>
        <button type="submit" class="eg-btn-primary w-full min-h-[44px] text-sm">Guardar bebida</button>
      </form>
    </details>

    <details class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">Añadir proveedor</summary>
      <form data-stock-form="new-provider" class="px-3.5 pb-3.5 space-y-2.5">${providerFields()}</form>
    </details>

    ${hidden.length > 0 ? `
      <details class="eg-card">
        <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">Bebidas quitadas (${hidden.length})</summary>
        <ul class="divide-y divide-[var(--eg-border)] border-t border-[var(--eg-border)]">
          ${hidden.map(p => `
            <li class="px-3.5 py-2 flex items-center justify-between gap-3 text-sm text-[var(--eg-ink)]">
              ${escapeHTML(p.nombre)}
              <button type="button" data-stock-action="toggle-product-active" data-id="${Number(p.id)}" data-next="1" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Volver a mostrar</button>
            </li>
          `).join('')}
        </ul>
      </details>
    ` : ''}
  `;
}
