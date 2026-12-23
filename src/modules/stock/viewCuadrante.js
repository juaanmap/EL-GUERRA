// src/modules/stock/viewCuadrante.js — Cuadrante Semanal, Previsión Real + Eventos, Asesor IA y Pedidos (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';

const eur = (n) => `${Number(n || 0).toFixed(2)} €`;

function formatShortDay(isoDate) {
  try {
    const d = new Date(isoDate + 'T12:00:00');
    return new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' }).format(d);
  } catch {
    return isoDate;
  }
}

export function renderCuadranteView() {
  const forecast = stockStore.forecast || { pax_reservas: 0, pax_eventos: 0, total_pax: 0, dias: [], grupos_destacados: [] };
  const providers = stockStore.providers.filter(p => p.activo !== false);
  const storageLocs = stockStore.getStorageLocations();
  const pendingOrders = stockStore.orders.filter(o => o.estado === 'Pedido' || o.estado === 'Parcial' || o.estado === 'Borrador');
  const aiAdvice = stockStore.aiAdvice;
  const aiLoading = stockStore.aiLoading;

  let grandSubtotal = 0;
  let grandTotal = 0;
  const provSummaries = providers.map(prov => {
    const calc = stockStore.calcProviderDraft(prov);
    grandSubtotal += calc.subtotal;
    grandTotal += calc.total;
    return { prov, calc };
  });

  return `
    <!-- BLOQUE 1: PREVISIÓN REAL DE RESERVAS + EVENTOS DE LA SEMANA -->
    <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span class="text-[10px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full">Conectado en directo a Reservas</span>
          <h3 class="font-bold text-stone-900 text-base mt-1">Previsión Próximos 7 Días: <span class="text-indigo-700">${Number(forecast.total_pax)} comensales</span></h3>
          <p class="text-xs text-stone-500">
            Reservas confirmadas: <strong>${Number(forecast.pax_reservas)} pax</strong> · Eventos extra: <strong>${Number(forecast.pax_eventos)} pax</strong>
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" data-stock-action="ask-ai" ${aiLoading ? 'disabled' : ''}
            class="min-h-[44px] sm:min-h-0 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl shadow transition">
            ${aiLoading ? '⏳ Analizando semana...' : '✨ Consultar Asesor IA'}
          </button>
          <button type="button" data-stock-action="apply-formula-all"
            class="min-h-[44px] sm:min-h-0 bg-stone-900 hover:bg-stone-700 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition">
            ↻ Recalcular cajas
          </button>
        </div>
      </div>

      <!-- Calendario 7 días -->
      <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        ${(forecast.dias || []).map(d => {
          const heavy = Number(d.total_dia) >= 120;
          return `
            <div class="rounded-xl border p-2.5 text-xs ${heavy ? 'bg-amber-50 border-amber-300' : 'bg-stone-50 border-stone-200'}">
              <div class="flex items-center justify-between">
                <span class="font-bold capitalize text-stone-700">${escapeHTML(formatShortDay(d.fecha))}</span>
                ${heavy ? '<span class="text-[10px] font-black text-amber-800">PICO</span>' : ''}
              </div>
              <p class="text-lg font-black text-stone-900 mt-0.5">${Number(d.total_dia)} <span class="text-[10px] font-semibold text-stone-500">pax</span></p>
              <p class="text-[10px] text-stone-500">Res: ${Number(d.pax_reservas)}${Number(d.pax_eventos) > 0 ? ` · Ev: +${Number(d.pax_eventos)}` : ''}</p>
            </div>
          `;
        }).join('')}
      </div>

      ${(forecast.grupos_destacados || []).length > 0 ? `
        <div class="bg-sky-50 border border-sky-200 rounded-xl p-3 text-xs space-y-1">
          <p class="font-bold text-sky-900">Grupos y menús detectados en Reservas:</p>
          <div class="flex flex-wrap gap-1.5">
            ${forecast.grupos_destacados.map(g => `
              <span class="bg-white border border-sky-200 px-2 py-0.5 rounded-lg text-[11px]">
                <strong>${escapeHTML(formatShortDay(g.fecha))}</strong> · ${escapeHTML(g.nombre)} (${Number(g.personas)} pax · ${escapeHTML(g.zona)})
              </span>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <!-- Añadir Evento Extra de la semana (bodas, comuniones, catering) -->
      <div class="border-t border-stone-200 pt-3 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs font-bold text-stone-700">Eventos extra de la semana (bodas, comuniones, grupos fuera de reserva)</p>
        </div>
        <form data-stock-form="add-event" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <div class="sm:col-span-3">
            <input type="date" name="fecha" value="${getLocalDateString()}" required class="w-full border border-stone-300 rounded-lg px-2.5 py-2 text-xs" />
          </div>
          <div class="sm:col-span-4">
            <input type="text" name="titulo" required maxlength="80" placeholder="Ej: Comunión Salón Andalucía" class="w-full border border-stone-300 rounded-lg px-2.5 py-2 text-xs" />
          </div>
          <div class="sm:col-span-2">
            <input type="number" name="comensales_extra" min="1" max="1000" value="80" inputmode="numeric" required placeholder="Pax" class="w-full border border-stone-300 rounded-lg px-2.5 py-2 text-xs" />
          </div>
          <div class="sm:col-span-3">
            <button type="submit" class="w-full min-h-[44px] sm:min-h-0 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-lg text-xs transition">
              + Añadir Evento
            </button>
          </div>
        </form>

        ${stockStore.events.length > 0 ? `
          <div class="flex flex-wrap gap-2">
            ${stockStore.events.map(ev => `
              <div class="flex items-center gap-2 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs">
                <span><strong>${escapeHTML(formatShortDay(ev.fecha))}</strong> · ${escapeHTML(ev.titulo)} (<strong>+${Number(ev.comensales_extra)} pax</strong>)</span>
                <button type="button" data-stock-action="delete-event" data-id="${Number(ev.id)}" class="text-rose-700 hover:text-rose-900 font-black px-1">&times;</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <!-- Resultado del Asesor IA -->
      ${aiAdvice ? `
        <div class="bg-indigo-50 border border-indigo-300 rounded-xl p-4 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="font-bold text-indigo-900 text-sm">🤖 Diagnóstico del Asesor IA</p>
            ${Array.isArray(aiAdvice.ajustes) && aiAdvice.ajustes.length > 0 ? `
              <button type="button" data-stock-action="apply-ai-adjustments"
                class="min-h-[44px] sm:min-h-0 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3.5 py-1.5 rounded-lg shadow transition">
                ⚡ Aplicar ${aiAdvice.ajustes.length} ajuste(s) al cuadrante
              </button>
            ` : ''}
          </div>
          <p class="text-xs text-stone-800 leading-relaxed">${escapeHTML(aiAdvice.resumen || '')}</p>
          ${Array.isArray(aiAdvice.alertas) && aiAdvice.alertas.length > 0 ? `
            <ul class="text-xs text-stone-700 space-y-1 list-disc pl-4">
              ${aiAdvice.alertas.map(a => `<li>${escapeHTML(String(a))}</li>`).join('')}
            </ul>
          ` : ''}
        </div>
      ` : ''}
    </div>

    <!-- RESUMEN DE INVERSIÓN ESTIMADA DE ESTA SEMANA -->
    <div class="bg-stone-900 text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
      <div>
        <p class="text-[11px] uppercase tracking-wider text-stone-400 font-bold">Inversión Estimada del Cuadrante Actual</p>
        <p class="text-xs text-stone-300">Base imponible: ${eur(grandSubtotal)} · IVA incl. según producto</p>
      </div>
      <div class="text-right">
        <p class="text-2xl font-black text-emerald-400">${eur(grandTotal)}</p>
        ${Number(forecast.total_pax) > 0 ? `<p class="text-[11px] text-stone-300">Coste bebida estimado: <strong>${eur(grandTotal / forecast.total_pax)} / comensal</strong></p>` : ''}
      </div>
    </div>

    <!-- BLOQUE 2: CUADRANTE POR PROVEEDOR (CON PRECIOS, MÍNIMOS, MINI-FACTURA Y WHATSAPP) -->
    <div class="space-y-4">
      ${provSummaries.map(({ prov, calc }) => {
        const minEur = Number(prov.pedido_minimo_eur || 0);
        const belowMin = calc.total > 0 && minEur > 0 && calc.total < minEur;

        return `
          <div class="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
            <div class="p-4 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <h4 class="font-bold text-stone-900 text-base">${escapeHTML(prov.nombre)}</h4>
                  <span class="text-[11px] font-semibold bg-white border border-stone-300 text-stone-700 px-2 py-0.5 rounded-full">🚚 ${escapeHTML(prov.dias_reparto || 'A convenir')}</span>
                  ${minEur > 0 ? `<span class="text-[11px] font-semibold ${belowMin ? 'bg-amber-200 text-amber-900' : 'bg-stone-200 text-stone-700'} px-2 py-0.5 rounded-full">Mín: ${eur(minEur)}</span>` : ''}
                </div>
                ${prov.notas ? `<p class="text-[11px] text-stone-500 mt-0.5">${escapeHTML(prov.notas)}</p>` : ''}
              </div>
              <div class="text-right">
                <p class="text-lg font-black text-stone-900">${eur(calc.total)}</p>
                <p class="text-[11px] text-stone-500">${calc.totalBoxes} cajas/uds · Base ${eur(calc.subtotal)}</p>
              </div>
            </div>

            ${calc.prods.length === 0 ? `
              <p class="p-4 text-xs text-stone-400">Sin bebidas asignadas a este proveedor. Asígnalas en Proveedores y Precios.</p>
            ` : `
              <div class="divide-y divide-stone-100">
                ${calc.prods.map(p => {
                  const cam = stockStore.getCameraTotal(p.id);
                  const pat = stockStore.getPatioTotal(p.id);
                  const sug = stockStore.getRecommendedBoxes(p);
                  const qty = stockStore.getDraftQty(p);
                  const cost = stockStore.getProductCost(p.id);
                  const lineEur = qty * cost.precio_caja;
                  const shortWarn = qty < sug;

                  return `
                    <div class="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div class="min-w-[190px] flex-1">
                        <p class="font-bold text-stone-900 text-sm">${escapeHTML(p.nombre)}</p>
                        <p class="text-[11px] text-stone-500">
                          Cám: <strong>${cam}</strong> · Patio: <strong>${pat}</strong> · Mín: ${Number(p.stock_minimo_camara)} ·
                          <span class="${shortWarn ? 'text-rose-600 font-bold' : 'text-indigo-700 font-semibold'}">Sugerido: ${sug}</span> ·
                          <span>${eur(cost.precio_caja)}/${escapeHTML(p.unidad)}</span>
                        </p>
                      </div>
                      <div class="flex items-center gap-2">
                        <button type="button" data-stock-action="draft-step" data-id="${Number(p.id)}" data-delta="-1"
                          class="w-11 h-11 sm:w-9 sm:h-9 rounded-lg bg-stone-100 hover:bg-stone-200 border border-stone-300 font-black text-base text-stone-800">-</button>
                        <input type="number" min="0" max="999" inputmode="numeric" value="${Number(qty)}"
                          data-stock-input="draft-qty" data-id="${Number(p.id)}"
                          class="w-16 h-11 sm:h-9 text-center font-black border border-stone-300 rounded-lg text-sm" />
                        <button type="button" data-stock-action="draft-step" data-id="${Number(p.id)}" data-delta="1"
                          class="w-11 h-11 sm:w-9 sm:h-9 rounded-lg bg-stone-100 hover:bg-stone-200 border border-stone-300 font-black text-base text-stone-800">+</button>
                        <span class="w-20 text-right font-bold text-stone-800">${eur(lineEur)}</span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>

              <div class="p-3 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2">
                <div class="text-[11px] ${belowMin ? 'text-amber-800 font-bold' : 'text-stone-500'}">
                  ${belowMin ? `⚠️ Falta ${eur(minEur - calc.total)} para el pedido mínimo de ${escapeHTML(prov.nombre)}` : 'Listo para generar pedido valorado o enviar por WhatsApp'}
                </div>
                <div class="flex flex-wrap gap-2">
                  <button type="button" data-stock-action="open-invoice-draft" data-id="${Number(prov.id)}" ${calc.lines.length === 0 ? 'disabled' : ''}
                    class="min-h-[44px] sm:min-h-0 bg-white hover:bg-stone-200 disabled:opacity-40 text-stone-800 border border-stone-300 text-xs font-bold px-3 py-2 rounded-lg transition">
                    🧾 Mini-Factura
                  </button>
                  <button type="button" data-stock-action="send-provider-order" data-id="${Number(prov.id)}" ${calc.lines.length === 0 ? 'disabled' : ''}
                    class="min-h-[44px] sm:min-h-0 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold px-3.5 py-2 rounded-lg shadow transition">
                    📲 Pedir por WhatsApp
                  </button>
                </div>
              </div>
            `}
          </div>
        `;
      }).join('')}
    </div>

    <!-- BLOQUE 3: PEDIDOS EN CURSO Y RECEPCIÓN PARCIAL / TOTAL DE CAMIONES -->
    <div class="space-y-3 pt-2">
      <h4 class="font-bold text-stone-700 text-xs uppercase tracking-wider px-1">Camiones Pendientes de Recibir (${pendingOrders.length})</h4>
      ${pendingOrders.length === 0 ? `
        <div class="bg-white rounded-xl border border-stone-200 p-5 text-center text-stone-400 text-xs">
          No tienes pedidos pendientes de descarga.
        </div>
      ` : pendingOrders.map(o => {
        const isReceiving = stockStore.expandedReceiveOrderId === o.id;
        const badgeCls = o.estado === 'Parcial'
          ? 'bg-amber-200 text-amber-900'
          : o.estado === 'Pedido'
          ? 'bg-sky-100 text-sky-900'
          : 'bg-stone-200 text-stone-800';

        return `
          <div class="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-sm text-stone-900">#${Number(o.id)} · ${escapeHTML(o.proveedor)}</span>
                  <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${badgeCls}">${escapeHTML(o.estado)}</span>
                  <span class="font-mono text-xs font-bold text-emerald-700">${eur(o.total_eur)}</span>
                </div>
                <p class="text-[11px] text-stone-500">Pedido: ${escapeHTML(o.fecha_pedido || '')}</p>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button type="button" data-stock-action="open-invoice-saved" data-id="${Number(o.id)}"
                  class="min-h-[44px] sm:min-h-0 bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300 text-xs font-bold px-3 py-1.5 rounded-lg">
                  🧾 Factura
                </button>
                <button type="button" data-stock-action="toggle-receive" data-id="${Number(o.id)}"
                  class="min-h-[44px] sm:min-h-0 bg-stone-900 hover:bg-stone-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg">
                  ✅ ${isReceiving ? 'Cerrar' : 'Recibir Camión'}
                </button>
                <button type="button" data-stock-action="cancel-order" data-id="${Number(o.id)}"
                  class="min-h-[44px] sm:min-h-0 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold px-2.5 py-1.5 rounded-lg">
                  Anular
                </button>
              </div>
            </div>

            ${!isReceiving ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-stone-50 p-3 rounded-lg border border-stone-200 text-xs">
                ${(o.lineas || []).map(l => {
                  const ped = Number(l.cantidad_pedida || 0);
                  const rec = Number(l.cantidad_recibida || 0);
                  const rem = Math.max(0, ped - rec);
                  return `
                    <div class="flex justify-between gap-2">
                      <span>• ${escapeHTML(String(l.nombre || ''))}</span>
                      <strong>${rec > 0 ? `${rec}/${ped} (faltan ${rem})` : `${ped} ${escapeHTML(String(l.unidad || 'cajas'))}`}</strong>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <form data-stock-form="receive-order" data-order-id="${Number(o.id)}" class="bg-emerald-50/70 border border-emerald-300 rounded-xl p-3.5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-xs font-bold text-emerald-950">Indica lo descargado hoy (si falta algo, el pedido quedará en estado Parcial):</p>
                  <div class="flex items-center gap-1.5 text-xs">
                    <span class="font-semibold">Descargar en:</span>
                    <select name="ubicacion_id" class="border border-stone-300 rounded-lg px-2 py-1.5 text-xs bg-white">
                      ${storageLocs.map(loc => `<option value="${Number(loc.id)}">${escapeHTML(loc.nombre)}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <div class="space-y-2">
                  ${(o.lineas || []).map(l => {
                    const ped = Number(l.cantidad_pedida || 0);
                    const rec = Number(l.cantidad_recibida || 0);
                    const pendingQty = Math.max(0, ped - rec);
                    return `
                      <div data-receive-row data-product-id="${Number(l.producto_id)}" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-lg border border-emerald-200 text-xs">
                        <div class="sm:col-span-5 font-semibold text-stone-900">
                          ${escapeHTML(String(l.nombre || ''))}
                          <span class="text-stone-400">(pendiente: ${pendingQty})</span>
                        </div>
                        <div class="sm:col-span-3 flex items-center gap-1.5">
                          <label class="text-[11px] text-stone-500">Entran:</label>
                          <input type="number" name="qty_rec" min="0" max="9999" inputmode="numeric" value="${pendingQty}" class="w-20 border border-stone-300 rounded-lg px-2 py-1.5 font-bold" />
                        </div>
                        <div class="sm:col-span-4 flex items-center gap-1.5">
                          <label class="text-[11px] text-stone-500">Cad.:</label>
                          <input type="date" name="cad_rec" value="${getLocalDateString(180)}" class="flex-1 border border-stone-300 rounded-lg px-2 py-1.5" />
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
                <div class="flex justify-end">
                  <button type="submit" class="min-h-[44px] sm:min-h-0 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2 rounded-lg shadow transition">
                    Confirmar Entrada Atómica
                  </button>
                </div>
              </form>
            `}
          </div>
        `;
      }).join('')}
    </div>
  `;
}