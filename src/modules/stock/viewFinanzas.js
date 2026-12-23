// src/modules/stock/viewFinanzas.js — Proveedores, Precios por Caja, Control de Gasto y Movimientos (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';

const FAMILIAS = ['Cervezas', 'Refrescos', 'Aguas', 'Vinos', 'Destilados', 'Otros'];
const eur = (n) => `${Number(n || 0).toFixed(2)} €`;

export function renderFinanzasView() {
  const providers = stockStore.providers;
  const products = stockStore.products;
  const orders = stockStore.orders;
  const movements = stockStore.movements;

  const thisMonth = new Date().toISOString().slice(0, 7);
  const spentMonth = orders
    .filter(o => (o.estado === 'Recibido' || o.estado === 'Parcial') && String(o.fecha_recepcion || o.fecha_pedido || '').startsWith(thisMonth))
    .reduce((acc, o) => acc + Number(o.total_eur || 0), 0);

  const pendingCommit = orders
    .filter(o => o.estado === 'Pedido' || o.estado === 'Parcial')
    .reduce((acc, o) => acc + Number(o.total_eur || 0), 0);

  const inventoryValue = stockStore.getActiveProducts().reduce((acc, p) => {
    const qty = stockStore.getTotalValidStock(p.id);
    const cost = stockStore.getProductCost(p.id);
    return acc + qty * cost.precio_caja;
  }, 0);

  return `
    <!-- RESUMEN FINANCIERO (SOLO SUPERADMIN) -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div class="bg-stone-900 text-white rounded-xl p-4 shadow-sm">
        <p class="text-[11px] font-bold uppercase text-stone-400">Gasto Recibido (Este Mes)</p>
        <p class="text-2xl font-black text-emerald-400 mt-1">${eur(spentMonth)}</p>
        <p class="text-[11px] text-stone-400 mt-0.5">Albaranes confirmados con IVA</p>
      </div>
      <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm">
        <p class="text-[11px] font-bold uppercase text-stone-400">Pedidos en Tránsito</p>
        <p class="text-2xl font-black text-sky-700 mt-1">${eur(pendingCommit)}</p>
        <p class="text-[11px] text-stone-500 mt-0.5">Pendientes de descarga</p>
      </div>
      <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm">
        <p class="text-[11px] font-bold uppercase text-stone-400">Valor Stock Actual (Base)</p>
        <p class="text-2xl font-black text-stone-900 mt-1">${eur(inventoryValue)}</p>
        <p class="text-[11px] text-stone-500 mt-0.5">Cámara + Patio según precio/caja</p>
      </div>
    </div>

    <!-- GESTIÓN DE PROVEEDORES -->
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
      <h3 class="font-bold text-stone-900 text-sm">🚚 Proveedores (Teléfono WhatsApp, Días de Reparto y Pedido Mínimo)</h3>
      <form data-stock-form="new-provider" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end text-xs border-b border-stone-200 pb-3">
        <div class="sm:col-span-3">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Nombre *</label>
          <input type="text" name="nombre" required placeholder="Ej: Distribuciones Granada" class="w-full border border-stone-300 rounded-lg px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">WhatsApp</label>
          <input type="tel" name="telefono_wa" placeholder="34600111222" class="w-full border border-stone-300 rounded-lg px-2.5 py-2" />
        </div>
        <div class="sm:col-span-3">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Días reparto</label>
          <input type="text" name="dias_reparto" placeholder="Lunes y Jueves" class="w-full border border-stone-300 rounded-lg px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Mínimo (€)</label>
          <input type="number" name="pedido_minimo_eur" min="0" step="10" value="150" inputmode="decimal" class="w-full border border-stone-300 rounded-lg px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <button type="submit" class="w-full min-h-[44px] sm:min-h-0 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-lg">+ Proveedor</button>
        </div>
      </form>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        ${providers.map(pr => `
          <form data-stock-form="edit-provider" class="border border-stone-200 rounded-xl p-3 bg-stone-50 space-y-2 text-xs">
            <input type="hidden" name="id" value="${Number(pr.id)}" />
            <div class="flex items-center justify-between gap-2">
              <input type="text" name="nombre" value="${escapeHTML(pr.nombre)}" required class="font-bold text-stone-900 bg-white border border-stone-300 rounded-lg px-2 py-1 flex-1" />
              <button type="submit" class="min-h-[38px] sm:min-h-0 bg-stone-900 hover:bg-stone-700 text-white font-bold px-3 py-1 rounded-lg">Guardar</button>
            </div>
            <div class="grid grid-cols-3 gap-1.5">
              <input type="tel" name="telefono_wa" value="${escapeHTML(pr.telefono_wa || '')}" placeholder="Tel. WA (34...)" class="bg-white border border-stone-300 rounded-lg px-2 py-1.5" />
              <input type="text" name="dias_reparto" value="${escapeHTML(pr.dias_reparto || '')}" placeholder="Días reparto" class="bg-white border border-stone-300 rounded-lg px-2 py-1.5" />
              <input type="number" name="pedido_minimo_eur" min="0" step="1" value="${Number(pr.pedido_minimo_eur || 0)}" placeholder="Mín €" class="bg-white border border-stone-300 rounded-lg px-2 py-1.5" />
            </div>
            <input type="text" name="notas" value="${escapeHTML(pr.notas || '')}" placeholder="Notas de descarga / contacto..." class="w-full bg-white border border-stone-300 rounded-lg px-2 py-1.5" />
          </form>
        `).join('')}
      </div>
    </div>

    <!-- AÑADIR NUEVA BEBIDA + PRECIO -->
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
      <h3 class="font-bold text-stone-900 text-sm">🍾 Catálogo de Bebidas, Precios por Caja y Ratios de Consumo</h3>
      <form data-stock-form="new-product" class="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end text-xs border-b border-stone-200 pb-3">
        <div class="col-span-2 sm:col-span-3">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Nombre *</label>
          <input type="text" name="nombre" required placeholder="Ej: Cerveza Victoria" class="w-full border border-stone-300 rounded-lg px-2.5 py-2" />
        </div>
        <div class="sm:col-span-2">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Familia</label>
          <select name="familia" class="w-full border border-stone-300 rounded-lg px-2 py-2 bg-white">
            ${FAMILIAS.map(f => `<option value="${f}">${f}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Proveedor</label>
          <select name="proveedor_id" class="w-full border border-stone-300 rounded-lg px-2 py-2 bg-white">
            ${providers.map(pr => `<option value="${Number(pr.id)}">${escapeHTML(pr.nombre)}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-1">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Precio €</label>
          <input type="number" name="precio_caja" min="0" step="0.05" value="18.00" inputmode="decimal" class="w-full border border-stone-300 rounded-lg px-2 py-2" />
        </div>
        <div class="sm:col-span-1">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">Mín.</label>
          <input type="number" name="stock_minimo_camara" min="0" value="5" inputmode="numeric" class="w-full border border-stone-300 rounded-lg px-2 py-2" />
        </div>
        <div class="sm:col-span-1">
          <label class="block text-[10px] font-bold uppercase text-stone-500 mb-1">/100px</label>
          <input type="number" name="ratio_por_100_pax" min="0" step="0.5" value="2.0" inputmode="decimal" class="w-full border border-stone-300 rounded-lg px-2 py-2" />
        </div>
        <div class="col-span-2 sm:col-span-2">
          <button type="submit" class="w-full min-h-[44px] sm:min-h-0 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-lg">+ Bebida</button>
        </div>
      </form>

      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-stone-50 border-b border-stone-200 text-[10px] font-bold uppercase text-stone-500">
              <th class="py-2 px-2">Bebida / Familia</th>
              <th class="py-2 px-2">Proveedor</th>
              <th class="py-2 px-2">Precio Caja €</th>
              <th class="py-2 px-2">IVA %</th>
              <th class="py-2 px-2">Mín. Cám</th>
              <th class="py-2 px-2">Cajas/100pax</th>
              <th class="py-2 px-2 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            ${products.map(p => {
              const cost = stockStore.getProductCost(p.id);
              const inactive = p.activo === false;
              return `
                <tr class="${inactive ? 'opacity-50 bg-stone-50' : ''}">
                  <td class="py-2 px-2">
                    <p class="font-bold text-stone-900">${escapeHTML(p.nombre)}</p>
                    <p class="text-[10px] text-stone-500">${escapeHTML(p.familia)} · ${escapeHTML(p.unidad)}</p>
                  </td>
                  <td class="py-2 px-2">
                    <select data-prod-field="proveedor_id" data-id="${Number(p.id)}" class="border border-stone-300 rounded px-1.5 py-1 bg-white">
                      ${providers.map(pr => `<option value="${Number(pr.id)}" ${p.proveedor_id === pr.id ? 'selected' : ''}>${escapeHTML(pr.nombre)}</option>`).join('')}
                    </select>
                  </td>
                  <td class="py-2 px-2">
                    <input type="number" step="0.05" min="0" inputmode="decimal" value="${Number(cost.precio_caja).toFixed(2)}"
                      data-prod-field="precio_caja" data-id="${Number(p.id)}" class="w-20 border border-stone-300 rounded px-1.5 py-1 font-bold" />
                  </td>
                  <td class="py-2 px-2">
                    <input type="number" step="1" min="0" max="30" inputmode="numeric" value="${Number(cost.iva_pct)}"
                      data-prod-field="iva_pct" data-id="${Number(p.id)}" class="w-14 border border-stone-300 rounded px-1.5 py-1" />
                  </td>
                  <td class="py-2 px-2">
                    <input type="number" min="0" inputmode="numeric" value="${Number(p.stock_minimo_camara)}"
                      data-prod-field="stock_minimo_camara" data-id="${Number(p.id)}" class="w-14 border border-stone-300 rounded px-1.5 py-1" />
                  </td>
                  <td class="py-2 px-2">
                    <input type="number" step="0.5" min="0" inputmode="decimal" value="${Number(p.ratio_por_100_pax || 0)}"
                      data-prod-field="ratio_por_100_pax" data-id="${Number(p.id)}" class="w-16 border border-stone-300 rounded px-1.5 py-1" />
                  </td>
                  <td class="py-2 px-2 text-right whitespace-nowrap space-x-1">
                    <button type="button" data-stock-action="save-product-row" data-id="${Number(p.id)}"
                      class="px-2.5 py-1 rounded-lg bg-stone-900 hover:bg-stone-700 text-white font-bold">Guardar</button>
                    <button type="button" data-stock-action="toggle-product-active" data-id="${Number(p.id)}" data-next="${inactive ? '1' : '0'}"
                      class="px-2 py-1 rounded-lg ${inactive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-50 text-rose-700'} font-semibold">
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
    <div class="bg-white rounded-xl border border-stone-200 overflow-hidden shadow-sm">
      <div class="p-3.5 border-b border-stone-200">
        <h3 class="font-bold text-stone-800 text-sm">📋 Historial de Movimientos (Últimos 50)</h3>
      </div>
      <div class="divide-y divide-stone-100 text-xs max-h-80 overflow-y-auto">
        ${movements.length === 0 ? '<p class="p-4 text-center text-stone-400">Sin movimientos registrados.</p>' : movements.map(m => `
          <div class="px-4 py-2 flex flex-wrap justify-between gap-2">
            <div>
              <span class="font-bold text-stone-900">${escapeHTML(m.producto_nombre)}</span>
              <span class="font-mono font-bold mx-1 ${Number(m.cantidad) < 0 ? 'text-rose-600' : 'text-emerald-700'}">
                ${Number(m.cantidad) > 0 ? '+' : ''}${Number(m.cantidad)} ${escapeHTML(m.unidad)}
              </span>
              <span class="text-stone-600">· ${escapeHTML(m.detalle || m.motivo || '')}</span>
            </div>
            <span class="text-[11px] text-stone-400 font-mono">
              ${escapeHTML(String(m.created_at || '').slice(0, 16).replace('T', ' '))} · ${escapeHTML(m.usuario || '')}
            </span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}