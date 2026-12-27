// src/modules/stock/viewCuadrante.js — Cuadrante Semanal, Previsión Real + Eventos, Asesor IA y Pedidos (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { icon } from '../../utils/icons.js';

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
    <!-- BLOQUE 1: PREVISIÓN REAL DE RESERVAS + EVENTOS -->
    <div class="eg-card p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span class="eg-label inline-flex items-center gap-1.5 text-[var(--eg-olive)] bg-[var(--eg-olive-soft)] px-2 py-0.5 rounded-full">
            ${icon('calendar', 'w-3 h-3')} Conectado a reservas
          </span>
          <h3 class="font-display text-xl font-semibold text-[var(--eg-ink)] mt-1.5 tabular-nums">
            Previsión próximos 7 días: <span class="text-[var(--eg-accent)]">${Number(forecast.total_pax)} comensales</span>
          </h3>
          <p class="text-xs text-[var(--eg-ink-muted)] mt-0.5 tabular-nums">
            Reservas confirmadas: <strong class="text-[var(--eg-ink-soft)]">${Number(forecast.pax_reservas)} pax</strong> · Eventos extra: <strong class="text-[var(--eg-ink-soft)]">${Number(forecast.pax_eventos)} pax</strong>
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" data-stock-action="ask-ai" ${aiLoading ? 'disabled' : ''}
            class="min-h-[44px] sm:min-h-0 eg-btn-primary disabled:opacity-50 text-xs px-4 py-2 inline-flex items-center gap-1.5 shadow-xs">
            ${icon('sparkles', 'w-3.5 h-3.5')}
            <span>${aiLoading ? 'Analizando semana...' : 'Consultar Asesor IA'}</span>
          </button>
          <button type="button" data-stock-action="apply-formula-all"
            class="min-h-[44px] sm:min-h-0 eg-btn-secondary text-xs px-3.5 py-2 inline-flex items-center gap-1.5">
            ${icon('refresh', 'w-3.5 h-3.5')}
            <span>Recalcular cajas</span>
          </button>
        </div>
      </div>

      <!-- Calendario 7 días -->
      <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 tabular-nums">
        ${(forecast.dias || []).map(d => {
          const heavy = Number(d.total_dia) >= 120;
          return `
            <div class="rounded-xl border p-3 text-xs transition ${
              heavy
                ? 'bg-[var(--eg-accent-soft)] border-[var(--eg-accent)]/40'
                : 'bg-[var(--eg-surface-muted)] border-[var(--eg-border)]'
            }">
              <div class="flex items-center justify-between">
                <span class="font-bold capitalize text-[var(--eg-ink-soft)]">${escapeHTML(formatShortDay(d.fecha))}</span>
                ${heavy ? '<span class="text-[9px] font-bold uppercase tracking-wider text-[var(--eg-accent)]">Pico</span>' : ''}
              </div>
              <p class="font-display text-xl font-semibold text-[var(--eg-ink)] mt-1">${Number(d.total_dia)} <span class="font-sans text-[10px] font-medium text-[var(--eg-ink-muted)]">pax</span></p>
              <p class="text-[10px] text-[var(--eg-ink-muted)] mt-0.5">Res ${Number(d.pax_reservas)}${Number(d.pax_eventos) > 0 ? ` · Ev +${Number(d.pax_eventos)}` : ''}</p>
            </div>
          `;
        }).join('')}
      </div>

      ${(forecast.grupos_destacados || []).length > 0 ? `
        <div class="eg-card-muted p-3 text-xs space-y-1.5">
          <p class="eg-label text-[var(--eg-ink-soft)]">Grupos y menús detectados en reservas</p>
          <div class="flex flex-wrap gap-1.5">
            ${forecast.grupos_destacados.map(g => `
              <span class="bg-[var(--eg-surface)] border border-[var(--eg-border)] px-2.5 py-1 rounded-lg text-[11px] tabular-nums">
                <strong>${escapeHTML(formatShortDay(g.fecha))}</strong> · ${escapeHTML(g.nombre)} (${Number(g.personas)} pax · ${escapeHTML(g.zona)})
              </span>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <!-- Eventos extra -->
      <div class="border-t border-[var(--eg-border)] pt-3.5 space-y-2.5">
        <p class="eg-label">Eventos extra de la semana (bodas, comuniones, grupos fuera de reserva)</p>
        <form data-stock-form="add-event" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <div class="sm:col-span-3">
            <input type="date" name="fecha" value="${getLocalDateString()}" required class="eg-input w-full px-2.5 py-2 text-xs" />
          </div>
          <div class="sm:col-span-4">
            <input type="text" name="titulo" required maxlength="80" placeholder="Ej: Comunión Salón Andalucía" class="eg-input w-full px-2.5 py-2 text-xs" />
          </div>
          <div class="sm:col-span-2">
            <input type="number" name="comensales_extra" min="1" max="1000" value="80" inputmode="numeric" required placeholder="Pax" class="eg-input w-full px-2.5 py-2 text-xs" />
          </div>
          <div class="sm:col-span-3">
            <button type="submit" class="w-full min-h-[44px] sm:min-h-0 eg-btn-secondary py-2 px-3 text-xs">
              + Añadir evento
            </button>
          </div>
        </form>

        ${stockStore.events.length > 0 ? `
          <div class="flex flex-wrap gap-2">
            ${stockStore.events.map(ev => `
              <div class="flex items-center gap-2 bg-[var(--eg-ochre-soft)] border border-[var(--eg-ochre)]/30 rounded-lg px-2.5 py-1.5 text-xs tabular-nums">
                <span><strong>${escapeHTML(formatShortDay(ev.fecha))}</strong> · ${escapeHTML(ev.titulo)} (<strong>+${Number(ev.comensales_extra)} pax</strong>)</span>
                <button type="button" data-stock-action="delete-event" data-id="${Number(ev.id)}" class="text-rose-700 hover:text-rose-900 font-black px-1">&times;</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <!-- Diagnóstico Asesor IA -->
      ${aiAdvice ? `
        <div class="bg-[var(--eg-accent-soft)] border border-[var(--eg-accent)]/30 rounded-xl p-4 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="font-display font-semibold text-[var(--eg-ink)] text-base flex items-center gap-1.5">
              ${icon('sparkles', 'w-4 h-4 text-[var(--eg-accent)]')} Diagnóstico del Asesor IA
            </p>
            ${Array.isArray(aiAdvice.ajustes) && aiAdvice.ajustes.length > 0 ? `
              <button type="button" data-stock-action="apply-ai-adjustments"
                class="min-h-[44px] sm:min-h-0 eg-btn-primary text-xs px-3.5 py-1.5 inline-flex items-center gap-1.5">
                ${icon('zap', 'w-3.5 h-3.5')}
                <span>Aplicar ${aiAdvice.ajustes.length} ajuste(s)</span>
              </button>
            ` : ''}
          </div>
          <p class="text-xs text-[var(--eg-ink)] leading-relaxed">${escapeHTML(aiAdvice.resumen || '')}</p>
          ${Array.isArray(aiAdvice.alertas) && aiAdvice.alertas.length > 0 ? `
            <ul class="text-xs text-[var(--eg-ink-soft)] space-y-1 list-disc pl-4">
              ${aiAdvice.alertas.map(a => `<li>${escapeHTML(String(a))}</li>`).join('')}
            </ul>
          ` : ''}
        </div>
      ` : ''}
    </div>

    <!-- INVERSIÓN ESTIMADA SEMANAL -->
    <div class="bg-[#1e1916] text-[#f5efe8] rounded-xl p-5 flex flex-wrap items-center justify-between gap-3 border border-[#3a3029]">
      <div>
        <p class="text-[10px] uppercase tracking-[0.18em] text-[#b7aa9e] font-bold">Inversión estimada del cuadrante</p>
        <p class="text-xs text-[#c5bab0] mt-0.5 tabular-nums">Base imponible: ${eur(grandSubtotal)} · IVA aplicado por producto</p>
      </div>
      <div class="text-right tabular-nums">
        <p class="font-display text-3xl font-semibold text-[#f5efe8]">${eur(grandTotal)}</p>
        ${Number(forecast.total_pax) > 0 ? `<p class="text-[11px] text-[#d9a89e]">Coste bebida estimado: <strong>${eur(grandTotal / forecast.total_pax)} / comensal</strong></p>` : ''}
      </div>
    </div>

    <!-- BLOQUE 2: CUADRANTE POR PROVEEDOR -->
    <div class="space-y-4">
      ${provSummaries.map(({ prov, calc }) => {
        const minEur = Number(prov.pedido_minimo_eur || 0);
        const belowMin = calc.total > 0 && minEur > 0 && calc.total < minEur;

        return `
          <div class="eg-card overflow-hidden">
            <div class="p-4 bg-[var(--eg-surface-muted)] border-b border-[var(--eg-border)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <h4 class="font-display font-semibold text-[var(--eg-ink)] text-lg">${escapeHTML(prov.nombre)}</h4>
                  <span class="inline-flex items-center gap-1 text-[11px] font-semibold bg-[var(--eg-surface)] border border-[var(--eg-border)] text-[var(--eg-ink-soft)] px-2.5 py-0.5 rounded-full">
                    ${icon('truck', 'w-3 h-3 text-[var(--eg-accent)]')} ${escapeHTML(prov.dias_reparto || 'A convenir')}
                  </span>
                  ${minEur > 0 ? `<span class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full tabular-nums ${belowMin ? 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]' : 'bg-[var(--eg-surface)] border border-[var(--eg-border)] text-[var(--eg-ink-muted)]'}">Mín. ${eur(minEur)}</span>` : ''}
                </div>
                ${prov.notas ? `<p class="text-[11px] text-[var(--eg-ink-muted)] mt-0.5">${escapeHTML(prov.notas)}</p>` : ''}
              </div>
              <div class="text-right tabular-nums">
                <p class="font-display text-xl font-semibold text-[var(--eg-ink)]">${eur(calc.total)}</p>
                <p class="text-[11px] text-[var(--eg-ink-muted)]">${calc.totalBoxes} cajas/uds · Base ${eur(calc.subtotal)}</p>
              </div>
            </div>

            ${calc.prods.length === 0 ? `
              <p class="p-4 text-xs text-[var(--eg-ink-muted)]">Sin bebidas asignadas a este proveedor. Asígnalas en Proveedores y Precios.</p>
            ` : `
              <div class="divide-y divide-[var(--eg-border)]">
                ${calc.prods.map(p => {
                  const cam = stockStore.getCameraTotal(p.id);
                  const pat = stockStore.getPatioTotal(p.id);
                  const sug = stockStore.getRecommendedBoxes(p);
                  const qty = stockStore.getDraftQty(p);
                  const cost = stockStore.getProductCost(p.id);
                  const lineEur = qty * cost.precio_caja;
                  const shortWarn = qty < sug;

                  return `
                    <div class="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div class="min-w-[190px] flex-1">
                        <p class="font-semibold text-[var(--eg-ink)] text-sm">${escapeHTML(p.nombre)}</p>
                        <p class="text-[11px] text-[var(--eg-ink-muted)] mt-0.5 tabular-nums">
                          Cámara <strong class="text-[var(--eg-ink-soft)]">${cam}</strong> · Patio <strong class="text-[var(--eg-ink-soft)]">${pat}</strong> · Mín ${Number(p.stock_minimo_camara)} ·
                          <span class="${shortWarn ? 'text-[var(--eg-accent)] font-bold' : 'text-[var(--eg-olive)] font-semibold'}">Sugerido ${sug}</span> ·
                          <span>${eur(cost.precio_caja)}/${escapeHTML(p.unidad)}</span>
                        </p>
                      </div>
                      <div class="flex items-center gap-2 tabular-nums">
                        <button type="button" data-stock-action="draft-step" data-id="${Number(p.id)}" data-delta="-1"
                          class="eg-icon-btn w-11 h-11 sm:w-9 sm:h-9 font-bold text-base">−</button>
                        <input type="number" min="0" max="999" inputmode="numeric" value="${Number(qty)}"
                          data-stock-input="draft-qty" data-id="${Number(p.id)}"
                          class="eg-input w-16 h-11 sm:h-9 text-center font-bold text-sm" />
                        <button type="button" data-stock-action="draft-step" data-id="${Number(p.id)}" data-delta="1"
                          class="eg-icon-btn w-11 h-11 sm:w-9 sm:h-9 font-bold text-base">+</button>
                        <span class="w-20 text-right font-mono font-semibold text-[var(--eg-ink)]">${eur(lineEur)}</span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>

              <div class="p-3.5 bg-[var(--eg-surface-muted)] border-t border-[var(--eg-border)] flex flex-wrap items-center justify-between gap-2">
                <div class="text-[11px] flex items-center gap-1.5 ${belowMin ? 'text-[var(--eg-ochre)] font-semibold' : 'text-[var(--eg-ink-muted)]'}">
                  ${belowMin ? `${icon('alert', 'w-3.5 h-3.5')} Faltan ${eur(minEur - calc.total)} para el pedido mínimo` : 'Listo para valorar o enviar por WhatsApp'}
                </div>
                <div class="flex flex-wrap gap-2">
                  <button type="button" data-stock-action="open-invoice-draft" data-id="${Number(prov.id)}" ${calc.lines.length === 0 ? 'disabled' : ''}
                    class="min-h-[44px] sm:min-h-0 eg-btn-secondary disabled:opacity-40 text-xs px-3 py-2 inline-flex items-center gap-1.5">
                    ${icon('receipt', 'w-3.5 h-3.5')}
                    <span>Mini-Factura</span>
                  </button>
                  <button type="button" data-stock-action="send-provider-order" data-id="${Number(prov.id)}" ${calc.lines.length === 0 ? 'disabled' : ''}
                    class="min-h-[44px] sm:min-h-0 bg-[var(--eg-olive)] hover:opacity-90 disabled:opacity-40 text-white text-xs font-semibold px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 transition">
                    ${icon('send', 'w-3.5 h-3.5')}
                    <span>Pedir por WhatsApp</span>
                  </button>
                </div>
              </div>
            `}
          </div>
        `;
      }).join('')}
    </div>

    <!-- BLOQUE 3: PEDIDOS EN CURSO -->
    <div class="space-y-3 pt-2">
      <h4 class="eg-label px-1">Camiones pendientes de recibir (${pendingOrders.length})</h4>
      ${pendingOrders.length === 0 ? `
        <div class="eg-card p-6 text-center text-[var(--eg-ink-muted)] text-xs">
          No tienes pedidos pendientes de descarga.
        </div>
      ` : pendingOrders.map(o => {
        const isReceiving = stockStore.expandedReceiveOrderId === o.id;
        const badgeCls = o.estado === 'Parcial'
          ? 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)]'
          : o.estado === 'Pedido'
          ? 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)]'
          : 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)]';

        return `
          <div class="eg-card p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-display font-semibold text-base text-[var(--eg-ink)]">#${Number(o.id)} · ${escapeHTML(o.proveedor)}</span>
                  <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${badgeCls}">${escapeHTML(o.estado)}</span>
                  <span class="font-mono text-xs font-bold text-[var(--eg-olive)] tabular-nums">${eur(o.total_eur)}</span>
                </div>
                <p class="text-[11px] text-[var(--eg-ink-muted)] tabular-nums">Pedido: ${escapeHTML(o.fecha_pedido || '')}</p>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button type="button" data-stock-action="open-invoice-saved" data-id="${Number(o.id)}"
                  class="min-h-[44px] sm:min-h-0 eg-btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1.5">
                  ${icon('receipt', 'w-3.5 h-3.5')} Factura
                </button>
                <button type="button" data-stock-action="toggle-receive" data-id="${Number(o.id)}"
                  class="min-h-[44px] sm:min-h-0 eg-btn-primary text-xs px-3 py-1.5 inline-flex items-center gap-1.5">
                  ${icon('check', 'w-3.5 h-3.5')} ${isReceiving ? 'Cerrar' : 'Recibir camión'}
                </button>
                <button type="button" data-stock-action="cancel-order" data-id="${Number(o.id)}"
                  class="min-h-[44px] sm:min-h-0 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold px-2.5 py-1.5 rounded-lg">
                  Anular
                </button>
              </div>
            </div>

            ${!isReceiving ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 eg-card-muted p-3 text-xs tabular-nums">
                ${(o.lineas || []).map(l => {
                  const ped = Number(l.cantidad_pedida || 0);
                  const rec = Number(l.cantidad_recibida || 0);
                  const rem = Math.max(0, ped - rec);
                  return `
                    <div class="flex justify-between gap-2">
                      <span class="text-[var(--eg-ink-soft)]">• ${escapeHTML(String(l.nombre || ''))}</span>
                      <strong class="text-[var(--eg-ink)]">${rec > 0 ? `${rec}/${ped} (faltan ${rem})` : `${ped} ${escapeHTML(String(l.unidad || 'cajas'))}`}</strong>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <form data-stock-form="receive-order" data-order-id="${Number(o.id)}" class="bg-[var(--eg-olive-soft)] border border-[var(--eg-olive)]/30 rounded-xl p-3.5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-xs font-semibold text-[var(--eg-ink)]">Indica lo descargado hoy (si falta algo, el pedido quedará en estado Parcial):</p>
                  <div class="flex items-center gap-1.5 text-xs">
                    <span class="font-semibold text-[var(--eg-ink-soft)]">Descargar en:</span>
                    <select name="ubicacion_id" class="eg-input px-2 py-1.5 text-xs">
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
                      <div data-receive-row data-product-id="${Number(l.producto_id)}" class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[var(--eg-surface)] p-2.5 rounded-lg border border-[var(--eg-border)] text-xs">
                        <div class="sm:col-span-5 font-semibold text-[var(--eg-ink)]">
                          ${escapeHTML(String(l.nombre || ''))}
                          <span class="text-[var(--eg-ink-muted)] font-normal">(pendiente: ${pendingQty})</span>
                        </div>
                        <div class="sm:col-span-3 flex items-center gap-1.5">
                          <label class="text-[11px] text-[var(--eg-ink-muted)]">Entran:</label>
                          <input type="number" name="qty_rec" min="0" max="9999" inputmode="numeric" value="${pendingQty}" class="eg-input w-20 px-2 py-1.5 font-bold" />
                        </div>
                        <div class="sm:col-span-4 flex items-center gap-1.5">
                          <label class="text-[11px] text-[var(--eg-ink-muted)]">Cad.:</label>
                          <input type="date" name="cad_rec" value="${getLocalDateString(180)}" class="eg-input flex-1 px-2 py-1.5" />
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
                <div class="flex justify-end">
                  <button type="submit" class="min-h-[44px] sm:min-h-0 bg-[var(--eg-olive)] hover:opacity-90 text-white font-semibold text-xs px-4 py-2 rounded-lg transition">
                    Confirmar entrada atómica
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