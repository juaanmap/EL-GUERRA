// src/modules/stock/viewLista.js — Lista semanal: qué hay, qué pedir y asesor (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { emptyStateHTML } from '../../utils/emptyState.js';
import { icon } from '../../utils/icons.js';
import { STATUS_META } from './viewApuntar.js';
import { getCountDays, getMinimumChanges } from './viewResumen.js';

function formatDay(isoDate, options) {
  const d = new Date(`${String(isoDate).slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('es-ES', options).format(d);
}

export function weekLabel() {
  const opts = { day: 'numeric', month: 'short' };
  return `${formatDay(getLocalDateString(), opts)} al ${formatDay(getLocalDateString(6), opts)}`;
}

/** Bebidas agrupadas por proveedor; al final, las que no tienen ninguno. */
export function getListGroups() {
  const groups = stockStore.providers
    .filter(p => p.activo !== false)
    .map(provider => ({ provider, products: stockStore.getProviderProducts(provider) }));
  const assigned = new Set(groups.flatMap(g => g.products.map(p => p.id)));
  const orphans = stockStore.getActiveProducts().filter(p => !assigned.has(p.id));
  if (orphans.length > 0) groups.push({ provider: null, products: orphans });
  return groups.filter(g => g.products.length > 0);
}

/** Por qué se propone esa cantidad, en una línea. */
function reasonText(p) {
  const { weeklyUse, paxNeed } = stockStore.getDemand(p);
  const parts = [];
  if (weeklyUse > 0) parts.push(`Gastas unas ${weeklyUse} por semana`);
  if (paxNeed > weeklyUse) parts.push(`para las reservas harán falta unas ${paxNeed}`);
  parts.push(`mínimo ${Number(p.stock_minimo_camara || 0)}`);
  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function buildListText() {
  const blocks = getListGroups().map(({ provider, products }) => {
    const lines = products.map(p => {
      const qty = stockStore.getDraftQty(p);
      return `- ${p.nombre}: hay ${stockStore.getTotalValidStock(p.id)}${qty > 0 ? `, pedir ${qty}` : ''}`;
    });
    return `${(provider?.nombre || 'Sin proveedor').toUpperCase()}\n${lines.join('\n')}`;
  });
  return `BEBIDAS EL GUERRA · Semana del ${weekLabel()}\n\n${blocks.join('\n\n')}`;
}

export function buildPrintHTML() {
  return `
    <h1 style="font-size:18pt;font-weight:700;margin:0">Bebidas · Restaurante El Guerra</h1>
    <p style="font-size:11pt;margin:2pt 0 10pt">Semana del ${escapeHTML(weekLabel())} · ${stockStore.getWeeklyPax()} comensales previstos</p>
    ${getListGroups().map(({ provider, products }) => `
      <div style="margin-bottom:12pt">
        <h2 style="font-size:13pt;font-weight:700;margin:0 0 3pt;break-after:avoid">${escapeHTML(provider?.nombre || 'Sin proveedor')}${provider?.dias_reparto ? ` <span style="font-weight:400;font-size:10pt">(reparte: ${escapeHTML(provider.dias_reparto)})</span>` : ''}</h2>
        <table style="width:100%;border-collapse:collapse;font-size:11pt">
          <thead><tr>${['Bebida', 'Cámara', stockStore.getStorageLocations().length > 2 ? 'Patio y Enf.' : 'Patio', 'En camino', 'Pedir', 'Recibido'].map((h, i) => `<th style="border-bottom:1.5pt solid #000;padding:3pt;text-align:${i === 0 ? 'left' : 'center'}">${h}</th>`).join('')}</tr></thead>
          <tbody>
            ${products.map(p => `
              <tr style="break-inside:avoid">
                <td style="border-bottom:.5pt solid #777;padding:4pt 3pt">${escapeHTML(p.nombre)}</td>
                ${[stockStore.getCameraTotal(p.id), stockStore.getTotalValidStock(p.id) - stockStore.getCameraTotal(p.id), stockStore.getPendingQty(p.id) || '', stockStore.getDraftQty(p) || '', '']
                  .map((v, i) => `<td style="border-bottom:.5pt solid #777;padding:4pt 3pt;text-align:center;width:13%;${i === 3 ? 'font-weight:700;font-size:13pt' : ''}">${v}</td>`).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `).join('')}
  `;
}

function renderHeader(toOrder) {
  const days = stockStore.daysSinceLastCount();
  const countText = days === null
    ? 'No hay ningún conteo en el último mes.'
    : `Último conteo: ${days === 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`}.`;
  const stale = days === null || days > 7;
  const forecast = stockStore.forecast;
  const minimums = getMinimumChanges().length;

  return `
    <div>
      <h2 class="font-display text-xl font-semibold text-[var(--eg-ink)]">Semana del ${escapeHTML(weekLabel())}</h2>
      <p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">${toOrder === 0 ? 'No hace falta pedir nada.' : `Hay que pedir ${toOrder} ${toOrder === 1 ? 'bebida' : 'bebidas'}.`}</p>
    </div>

    <div class="rounded-xl px-3.5 py-3 text-sm flex items-center justify-between gap-3 ${stale ? 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ink)]' : 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)]'}">
      <span>${countText}${stale ? ' Cuenta antes de pedir para que la lista acierte.' : ''}</span>
      <button type="button" data-stock-action="start-counting" class="eg-btn-secondary shrink-0 min-h-[44px] px-3.5 text-sm">Contar</button>
    </div>
    ${getCountDays().length > 0 ? `<button type="button" data-stock-action="open-summary" class="eg-btn-secondary w-full min-h-[48px] px-4 text-sm">Ver resumen${minimums > 0 ? ` · ${minimums} ${minimums === 1 ? 'mínimo' : 'mínimos'} por revisar` : ''}</button>` : ''}

    <details class="eg-card">
      <summary class="p-3.5 text-sm font-semibold text-[var(--eg-ink)] cursor-pointer select-none">${stockStore.getWeeklyPax()} comensales previstos</summary>
      <div class="px-3.5 pb-3.5 space-y-4">
        <div class="grid grid-cols-7 gap-1 text-center tabular-nums">
          ${(forecast?.dias || []).map(d => `
            <div class="rounded-lg bg-[var(--eg-surface-muted)] py-2">
              <p class="text-xs text-[var(--eg-ink-soft)]">${escapeHTML(formatDay(d.fecha, { weekday: 'short' }))}</p>
              <p class="font-bold text-[var(--eg-ink)]">${Number(d.total_dia)}</p>
            </div>
          `).join('')}
        </div>
        ${stockStore.events.length > 0 ? `
          <ul class="text-sm divide-y divide-[var(--eg-border)]">
            ${stockStore.events.map(ev => `
              <li class="flex items-center justify-between gap-2 py-1">
                <span class="text-[var(--eg-ink)]">${escapeHTML(formatDay(ev.fecha, { weekday: 'short', day: 'numeric' }))} · ${escapeHTML(ev.titulo)} (+${Number(ev.comensales_extra)})</span>
                <button type="button" data-stock-action="delete-event" data-id="${Number(ev.id)}" aria-label="Quitar evento" class="w-11 h-11 text-lg text-[var(--eg-danger)]">&times;</button>
              </li>
            `).join('')}
          </ul>
        ` : ''}
        <form data-stock-form="add-event" class="space-y-2">
          <p class="text-sm text-[var(--eg-ink-soft)]">¿Hay algo que no esté en reservas? Una comunión, un grupo...</p>
          <input type="text" name="titulo" required maxlength="80" placeholder="Qué es" aria-label="Qué es" class="eg-input w-full h-11 px-3" />
          <div class="grid grid-cols-2 gap-2">
            <input type="date" name="fecha" value="${getLocalDateString()}" required aria-label="Fecha" class="eg-input min-w-0 w-full h-11 px-2" />
            <input type="number" name="comensales_extra" min="1" max="1000" inputmode="numeric" required placeholder="Personas" aria-label="Personas" class="eg-input min-w-0 w-full h-11 px-3" />
          </div>
          <button type="submit" class="eg-btn-secondary w-full min-h-[44px] text-sm">Añadir evento</button>
        </form>
      </div>
    </details>
  `;
}

function renderAdvisor() {
  const advice = stockStore.aiAdvice;
  const loading = stockStore.aiLoading;
  const changes = (advice?.ajustes || [])
    .map(a => ({ ...a, product: stockStore.getProductById(a.producto_id) }))
    .filter(a => a.product && stockStore.getDraftQty(a.product) !== a.cajas_sugeridas);

  return `
    <section class="eg-card p-4 space-y-3">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-semibold text-[var(--eg-ink)] flex items-center gap-2">${icon('sparkles', 'w-4 h-4 text-[var(--eg-accent)]')} Asesor</h3>
          ${advice ? '' : '<p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">Repasa la lista contigo antes de pedir.</p>'}
        </div>
        <button type="button" data-stock-action="ask-ai" ${loading ? 'disabled' : ''}
          class="${advice ? 'eg-btn-secondary' : 'eg-btn-primary'} shrink-0 min-h-[44px] px-4 text-sm disabled:opacity-60">${loading ? 'Revisando...' : advice ? 'Repetir' : 'Revisar lista'}</button>
      </div>
      ${advice ? `
        ${advice.resumen ? `<p class="text-sm leading-relaxed text-[var(--eg-ink)]">${escapeHTML(advice.resumen)}</p>` : ''}
        ${advice.alertas.length > 0 ? `
          <ul class="space-y-1.5 text-sm text-[var(--eg-ink)]">
            ${advice.alertas.map(a => `<li class="flex gap-2">${icon('alert', 'w-4 h-4 shrink-0 mt-0.5 text-[var(--eg-ochre)]')}<span>${escapeHTML(a)}</span></li>`).join('')}
          </ul>
        ` : ''}
        ${changes.length > 0 ? `
          <ul class="divide-y divide-[var(--eg-border)] border-y border-[var(--eg-border)]">
            ${changes.map(a => `
              <li class="py-2.5 flex items-center justify-between gap-3 text-sm">
                <div class="min-w-0">
                  <p class="font-semibold text-[var(--eg-ink)]">${escapeHTML(a.product.nombre)}: pedir ${Number(a.cajas_sugeridas)} en vez de ${stockStore.getDraftQty(a.product)}</p>
                  ${a.motivo ? `<p class="text-xs text-[var(--eg-ink-soft)] mt-0.5">${escapeHTML(a.motivo)}</p>` : ''}
                </div>
                <button type="button" data-stock-action="apply-ai" data-id="${Number(a.producto_id)}" class="eg-btn-secondary shrink-0 min-h-[44px] px-3.5 text-sm">Cambiar</button>
              </li>
            `).join('')}
          </ul>
          ${changes.length > 1 ? `<button type="button" data-stock-action="apply-ai" class="eg-btn-primary w-full min-h-[44px] text-sm">Cambiar las ${changes.length}</button>` : ''}
        ` : '<p class="text-sm font-semibold text-[var(--eg-olive)]">La lista queda como está, sin más cambios.</p>'}
      ` : ''}
    </section>
  `;
}

function renderListRow(p) {
  const qty = stockStore.getDraftQty(p);
  const pending = stockStore.getPendingQty(p.id);
  const status = STATUS_META[stockStore.getStatus(p)];
  return `
    <div class="px-3.5 py-3 flex items-center gap-3">
      <div class="flex-1 min-w-0">
        <p class="font-semibold text-base leading-snug text-[var(--eg-ink)]">${escapeHTML(p.nombre)}</p>
        <p class="text-sm tabular-nums text-[var(--eg-ink)] mt-0.5 flex items-center gap-1.5 flex-wrap">
          <span class="w-2 h-2 rounded-full ${status.dot}"></span>Hay ${stockStore.getTotalValidStock(p.id)}${pending > 0 ? ` · ${pending} en camino` : ''}
        </p>
        <p class="text-xs text-[var(--eg-ink-soft)] mt-0.5">${escapeHTML(reasonText(p))}</p>
      </div>
      <div class="shrink-0 flex items-center gap-1 tabular-nums">
        <button type="button" data-stock-action="draft-step" data-id="${Number(p.id)}" data-delta="-1" aria-label="Pedir una menos" class="eg-icon-btn w-11 h-11 text-lg font-bold">−</button>
        <input type="number" min="0" max="999" inputmode="numeric" value="${qty}" data-stock-input="draft-qty" data-id="${Number(p.id)}"
          aria-label="Pedir de ${escapeHTML(p.nombre)}" class="eg-input w-12 h-11 text-center font-bold ${qty === 0 ? 'text-[var(--eg-ink-muted)]' : ''}" />
        <button type="button" data-stock-action="draft-step" data-id="${Number(p.id)}" data-delta="1" aria-label="Pedir una más" class="eg-icon-btn w-11 h-11 text-lg font-bold">+</button>
      </div>
    </div>
  `;
}

export function renderListaView() {
  const groups = getListGroups();
  const toOrder = stockStore.getActiveProducts().filter(p => stockStore.getDraftQty(p) > 0).length;

  if (groups.length === 0) {
    return emptyStateHTML({ text: 'Añade tus bebidas y la lista se hará sola.', action: 'go-catalog', label: 'Añadir bebida', iconName: 'wine' });
  }

  return `
    ${renderHeader(toOrder)}
    ${renderAdvisor()}

    ${groups.map(({ provider, products }) => {
      const lines = products.filter(p => stockStore.getDraftQty(p) > 0).length;
      return `
        <section class="eg-card overflow-hidden">
          <div class="px-3.5 py-3 bg-[var(--eg-surface-muted)] border-b border-[var(--eg-border)] flex items-baseline justify-between gap-3">
            <h3 class="font-display text-lg font-semibold text-[var(--eg-ink)]">${escapeHTML(provider?.nombre || 'Sin proveedor')}</h3>
            <span class="text-xs text-right text-[var(--eg-ink-soft)]">${provider?.dias_reparto ? `Reparte: ${escapeHTML(provider.dias_reparto)}` : ''}</span>
          </div>
          <div class="divide-y divide-[var(--eg-border)]">${products.map(renderListRow).join('')}</div>
          <div class="p-3.5 border-t border-[var(--eg-border)]">
            ${provider ? `
              <button type="button" data-stock-action="send-provider-order" data-id="${Number(provider.id)}" ${lines === 0 ? 'disabled' : ''}
                class="w-full min-h-[48px] rounded-xl bg-[var(--eg-olive-fill)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:bg-[var(--eg-surface-muted)] disabled:text-[var(--eg-ink-muted)]">
                ${lines === 0 ? 'Nada que pedir' : `${icon('send', 'w-4 h-4')} Pedir ${lines} ${lines === 1 ? 'bebida' : 'bebidas'} por WhatsApp`}
              </button>
            ` : `
              <button type="button" data-stock-action="subtab" data-tab="proveedores" class="eg-btn-secondary w-full min-h-[48px] text-sm">Asignar proveedor</button>
            `}
          </div>
        </section>
      `;
    }).join('')}

    <div class="grid grid-cols-2 gap-2">
      <button type="button" data-stock-action="copy-list" class="eg-btn-secondary min-h-[48px] text-sm">Copiar lista</button>
      <button type="button" data-stock-action="print-list" class="eg-btn-secondary min-h-[48px] text-sm">Imprimir lista</button>
    </div>
  `;
}
