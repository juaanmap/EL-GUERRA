// src/modules/stock/viewFinanzas.js — Proveedores, Precios por Caja, Control de Gasto y Movimientos (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { formatLocalDateTime, getLocalDateString } from '../../utils/date.js';
import { icon } from '../../utils/icons.js';

const FAMILIAS = ['Cervezas', 'Refrescos', 'Aguas', 'Vinos', 'Destilados', 'Otros'];
const eur = (n) => `${Number(n || 0).toFixed(2)} €`;

export function renderFinanzasView() {
  const providers = stockStore.providers;
  const products = stockStore.products;
  const orders = stockStore.orders;
  const movements = stockStore.movements;

  const thisMonth = getLocalDateString().slice(0, 7);
  const spentMonth = orders
    .filter(o => (o.estado === 'Recibido' || o.estado === 'Parcial') && String(o.fecha_recepcion || o.fecha_pedido || '').startsWith(thisMonth))
    .reduce((acc, o) => acc + stockStore.getOrderAmounts(o).received, 0);

  const pendingCommit = orders
    .filter(o => o.estado === 'Pedido' || o.estado === 'Parcial')
    .reduce((acc, o) => acc + stockStore.getOrderAmounts(o).pending, 0);

  const inventoryValue = stockStore.getActiveProducts().reduce((acc, p) => {
    const qty = stockStore.getTotalValidStock(p.id);
    const cost = stockStore.getProductCost(p.id);
    return acc + qty * cost.precio_caja;
  }, 0);

  return `
    <!-- RESUMEN FINANCIERO -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
      <div class="bg-[#1e1916] text-[#f5efe8] rounded-xl p-4 border border-[#3a3029]">
        <p class="text-[10px] font-bold uppercase tracking-[0.16em] text-[#b7aa9e]">Gasto recibido (mes)</p>
        <p class="font-display text-3xl font-semibold text-[#f5efe8] mt-1">${eur(spentMonth)}</p>
        <p class="text-[11px] text-[#c5bab0] mt-0.5">Albaranes confirmados con IVA</p>
      </div>
      <div class="eg-card p-4">
        <p class="eg-label">Pedidos en tránsito</p>
        <p class="font-display text-3xl font-semibold text-[var(--eg-accent)] mt-1">${eur(pendingCommit)}</p>
        <p class="text-[11px] text-[var(--eg-ink-muted)] mt-0.5">Pendientes de descarga</p>
      </div>
      <div class="eg-card p-4">
        <p class="eg-label">Valor stock actual (base)</p>
        <p class="font-display text-3xl font-semibold text-[var(--eg-ink)] mt-1">${eur(inventoryValue)}</p>
        <p class="text-[11px] text-[var(--eg-ink-muted)] mt-0.5">Cámara + Patio según precio/caja</p>
      </div>
    </div>

    <!-- GESTIÓN DE PROVEEDORES -->
    <div class="eg-card p-4 space-y-3.5">
      <h3 class="font-display font-semibold text-[var(--eg-ink)] text-base flex items-center gap-2">
        ${icon('truck', 'w-4 h-4 text-[var(--eg-accent)]')} Proveedores · WhatsApp, días de reparto y mínimo
      </h3>
      <form data-stock-form="new-provider" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end text-xs border-b border-[var(--eg-border)] pb-3.5">
        <div class="sm:col-span-3">
          <label class="eg-label block mb-1">Nombre *</label>
          <input type="text" name="nombre" required placeholder="Ej: Distribuciones Granada" class="eg-input w-full px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <label class="eg-label block mb-1">WhatsApp</label>
          <input type="tel" name="telefono_wa" placeholder="34600111222" class="eg-input w-full px-2.5 py-2" />
        </div>
        <div class="sm:col-span-3">
          <label class="eg-label block mb-1">Días reparto</label>
          <input type="text" name="dias_reparto" placeholder="Lunes y Jueves" class="eg-input w-full px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <label class="eg-label block mb-1">Mínimo (€)</label>
          <input type="number" name="pedido_minimo_eur" min="0" step="10" value="150" inputmode="decimal" class="eg-input w-full px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <button type="submit" class="w-full min-h-[44px] sm:min-h-0 eg-btn-primary py-2 px-3">+ Proveedor</button>
        </div>
      </form>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        ${providers.map(pr => `
          <form data-stock-form="edit-provider" class="eg-card-muted p-3 space-y-2 text-xs">
            <input type="hidden" name="id" value="${Number(pr.id)}" />
            <div class="flex items-center justify-between gap-2">
              <input type="text" name="nombre" value="${escapeHTML(pr.nombre)}" required class="eg-input font-semibold px-2.5 py-1.5 flex-1 min-w-0" />
              <button type="submit" class="min-h-[38px] sm:min-h-0 eg-btn-primary px-3 py-1.5">Guardar</button>
            </div>
            <div class="grid grid-cols-3 gap-1.5">
              <input type="tel" name="telefono_wa" value="${escapeHTML(pr.telefono_wa || '')}" placeholder="Tel. WA (34...)" class="eg-input px-2 py-1.5" />
              <input type="text" name="dias_reparto" value="${escapeHTML(pr.dias_reparto || '')}" placeholder="Días reparto" class="eg-input px-2 py-1.5" />
              <input type="number" name="pedido_minimo_eur" min="0" step="1" value="${Number(pr.pedido_minimo_eur || 0)}" placeholder="Mín €" class="eg-input px-2 py-1.5" />
            </div>
            <input type="text" name="notas" value="${escapeHTML(pr.notas || '')}" placeholder="Notas de descarga / contacto..." class="eg-input w-full px-2 py-1.5" />
          </form>
        `).join('')}
      </div>
    </div>

    <!-- CATÁLOGO DE BEBIDAS Y PRECIOS -->
    <div class="eg-card p-4 space-y-3.5">
      <h3 class="font-display font-semibold text-[var(--eg-ink)] text-base flex items-center gap-2">
        ${icon('wine', 'w-4 h-4 text-[var(--eg-accent)]')} Catálogo de bebidas, precios por caja y ratios
      </h3>
      <form data-stock-form="new-product" class="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end text-xs border-b border-[var(--eg-border)] pb-3.5">
        <div class="col-span-2 sm:col-span-3">
          <label class="eg-label block mb-1">Nombre *</label>
          <input type="text" name="nombre" required placeholder="Ej: Cerveza Victoria" class="eg-input w-full px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <label class="eg-label block mb-1">Familia</label>
          <select name="familia" class="eg-input w-full px-2 py-2">
            ${FAMILIAS.map(f => `<option value="${f}">${f}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="eg-label block mb-1">Proveedor</label>
          <select name="proveedor_id" class="eg-input w-full px-2 py-2">
            <option value="">Sin proveedor</option>
            ${providers.map(pr => `<option value="${Number(pr.id)}">${escapeHTML(pr.nombre)}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-1">
          <label class="eg-label block mb-1">Precio €</label>
          <input type="number" name="precio_caja" min="0" step="0.05" value="18.00" inputmode="decimal" class="eg-input w-full px-2 py-2" />
        </div>
        <div class="sm:col-span-1">
          <label class="eg-label block mb-1">Mín.</label>
          <input type="number" name="stock_minimo_camara" min="0" value="5" inputmode="numeric" class="eg-input w-full px-2 py-2" />
        </div>
        <div class="sm:col-span-1">
          <label class="eg-label block mb-1">/100px</label>
          <input type="number" name="ratio_por_100_pax" min="0" step="0.5" value="2.0" inputmode="decimal" class="eg-input w-full px-2 py-2" />
        </div>
        <div class="col-span-2 sm:col-span-2">
          <button type="submit" class="w-full min-h-[44px] sm:min-h-0 eg-btn-primary py-2 px-3">+ Bebida</button>
        </div>
      </form>

      <div class="overflow-x-auto">
        <table class="eg-table-cards w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-[var(--eg-surface-muted)] border-b border-[var(--eg-border)] text-[10px] font-bold uppercase tracking-wider text-[var(--eg-ink-muted)]">
              <th class="py-2.5 px-2">Bebida / Familia</th>
              <th class="py-2.5 px-2">Proveedor</th>
              <th class="py-2.5 px-2">Precio Caja €</th>
              <th class="py-2.5 px-2">IVA %</th>
              <th class="py-2.5 px-2">Mín. Cám</th>
              <th class="py-2.5 px-2">Cajas/100pax</th>
              <th class="py-2.5 px-2 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-[var(--eg-border)] tabular-nums">
            ${products.map(p => {
              const cost = stockStore.getProductCost(p.id);
              const inactive = p.activo === false;
              return `
                <tr class="${inactive ? 'opacity-50 bg-[var(--eg-surface-muted)]/50' : ''}">
                  <td class="py-2 px-2">
                    <p class="font-semibold text-[var(--eg-ink)]">${escapeHTML(p.nombre)}</p>
                    <p class="text-[10px] text-[var(--eg-ink-muted)]">${escapeHTML(p.familia)} · ${escapeHTML(p.unidad)}</p>
                  </td>
                  <td data-label="Proveedor" class="py-2 px-2">
                    <select data-prod-field="proveedor_id" data-id="${Number(p.id)}" class="eg-input px-1.5 py-1">
                      <option value="">Sin proveedor</option>
                      ${providers.map(pr => `<option value="${Number(pr.id)}" ${stockStore.isProductFromProvider(p, pr) ? 'selected' : ''}>${escapeHTML(pr.nombre)}</option>`).join('')}
                    </select>
                  </td>
                  <td data-label="Precio caja €" class="py-2 px-2">
                    <input type="number" step="0.05" min="0" inputmode="decimal" value="${Number(cost.precio_caja).toFixed(2)}"
                      data-prod-field="precio_caja" data-id="${Number(p.id)}" class="eg-input w-20 px-1.5 py-1 font-bold" />
                  </td>
                  <td data-label="IVA %" class="py-2 px-2">
                    <input type="number" step="1" min="0" max="30" inputmode="numeric" value="${Number(cost.iva_pct)}"
                      data-prod-field="iva_pct" data-id="${Number(p.id)}" class="eg-input w-14 px-1.5 py-1" />
                  </td>
                  <td data-label="Mín. cámara" class="py-2 px-2">
                    <input type="number" min="0" inputmode="numeric" value="${Number(p.stock_minimo_camara)}"
                      data-prod-field="stock_minimo_camara" data-id="${Number(p.id)}" class="eg-input w-14 px-1.5 py-1" />
                  </td>
                  <td data-label="Cajas / 100 pax" class="py-2 px-2">
                    <input type="number" step="0.5" min="0" inputmode="decimal" value="${Number(p.ratio_por_100_pax || 0)}"
                      data-prod-field="ratio_por_100_pax" data-id="${Number(p.id)}" class="eg-input w-16 px-1.5 py-1" />
                  </td>
                  <td class="py-2 px-2 text-right whitespace-nowrap space-x-1">
                    <button type="button" data-stock-action="save-product-row" data-id="${Number(p.id)}"
                      class="eg-btn-primary px-2.5 py-1">Guardar</button>
                    <button type="button" data-stock-action="toggle-product-active" data-id="${Number(p.id)}" data-next="${inactive ? '1' : '0'}"
                      class="px-2 py-1 rounded-md font-semibold ${inactive ? 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]' : 'bg-rose-50 text-rose-700'}">
                      ${inactive ? 'Activar' : 'Ocultar'}
                    </button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <!-- HISTORIAL DE MOVIMIENTOS -->
    <div class="eg-card overflow-hidden">
      <div class="p-4 border-b border-[var(--eg-border)]">
        <h3 class="font-display font-semibold text-[var(--eg-ink)] text-base">Historial de movimientos (últimos 50)</h3>
      </div>
      <div class="divide-y divide-[var(--eg-border)] text-xs max-h-80 overflow-y-auto tabular-nums">
        ${movements.length === 0 ? '<p class="p-5 text-center text-[var(--eg-ink-muted)]">Sin movimientos registrados.</p>' : movements.map(m => `
          <div class="px-4 py-2.5 flex flex-wrap justify-between gap-2">
            <div>
              <span class="font-semibold text-[var(--eg-ink)]">${escapeHTML(m.producto_nombre)}</span>
              <span class="font-mono font-bold mx-1.5 ${Number(m.cantidad) < 0 ? 'text-[var(--eg-accent)]' : 'text-[var(--eg-olive)]'}">
                ${Number(m.cantidad) > 0 ? '+' : ''}${Number(m.cantidad)} ${escapeHTML(m.unidad)}
              </span>
              <span class="text-[var(--eg-ink-soft)]">· ${escapeHTML(m.detalle || m.motivo || '')}</span>
            </div>
            <span class="text-[11px] text-[var(--eg-ink-muted)] font-mono">
              ${escapeHTML(formatLocalDateTime(m.created_at))} · ${escapeHTML(m.usuario || '')}
            </span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}