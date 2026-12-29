// src/modules/stock/viewResumen.js — Tras el conteo: qué se gasta, qué no cuadra, qué no se mueve y qué mínimos cambiar (SOLO SUPERADMIN)
import { stockStore } from '../../stores/StockStore.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { drinkArt } from '../../utils/drinkArt.js';
import { icon } from '../../utils/icons.js';
import { unitText } from './viewAlmacen.js';

const DAY = 24 * 3600 * 1000;
const ENOUGH_DAYS = 13; // dos domingos seguidos después del primero, con uno de margen
const dayOf = (iso) => getLocalDateString(0, new Date(iso));
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / DAY);
const lastTime = (rows) => Math.max(...rows.map(r => new Date(r.hecho_en).getTime()));
const sum = (rows) => rows.reduce((acc, r) => acc + Number(r.diferencia), 0);

/** Días con un conteo de verdad, del más antiguo al último. Corregir una bebida suelta desde su ficha no lo es. */
export function getCountDays() {
  const drinks = new Map();
  for (const c of stockStore.counts) {
    const day = dayOf(c.hecho_en);
    drinks.set(day, (drinks.get(day) || new Set()).add(Number(c.producto_id)));
  }
  const most = Math.max(0, ...[...drinks.values()].map(s => s.size));
  return [...drinks].filter(([, s]) => s.size >= most / 4).map(([day]) => day).sort();
}

/** La app no tenía nada apuntado y al contar había: es un alta o una llegada, no gasto. */
const isRestock = (rows) => sum(rows) > 0 && rows.every(r => Number(r.actual) === Number(r.diferencia));

/** Lo gastado entre dos conteos: lo sacado con −1 más lo que faltaba al contar. Lo tirado no cuenta. */
function usedBetween(productId, rows, from, to) {
  const inside = (iso) => { const at = new Date(iso).getTime(); return at > from && at <= to; };
  const moves = stockStore.usage.filter(m => m.producto_id === productId && inside(m.created_at));
  const taken = moves.filter(m => m.motivo === 'salida_barra').reduce((acc, m) => acc + Math.abs(Number(m.cantidad)), 0);
  const byDay = groupByDay(rows.filter(r => inside(r.hecho_en)));
  const missing = [...byDay.values()].filter(list => !isRestock(list)).reduce((acc, list) => acc - sum(list), 0);
  return Math.max(0, taken - stockStore.getUndone(productId, moves) + missing);
}

function groupByDay(rows) {
  const map = new Map();
  rows.forEach(r => map.set(dayOf(r.hecho_en), [...(map.get(dayOf(r.hecho_en)) || []), r]));
  return map;
}

/** Cada bebida contada ese día, con lo gastado desde su conteo anterior y desde el primero del último mes. */
export function getCountSummary(day = getCountDays().at(-1)) {
  if (!day) return null;
  const days = getCountDays().filter(d => d <= day);
  if (!days.includes(day)) days.push(day);
  const items = stockStore.getActiveProducts().map(product => {
    const rows = stockStore.counts.filter(c => Number(c.producto_id) === product.id);
    const today = rows.filter(r => dayOf(r.hecho_en) === day);
    if (today.length === 0) return null;
    const mine = days.filter(d => d < day && rows.some(r => dayOf(r.hecho_en) === d));
    const since = (d) => usedBetween(product.id, rows, lastTime(rows.filter(r => dayOf(r.hecho_en) === d)), lastTime(today));
    const prev = mine.at(-1);
    return {
      product,
      first: !prev,
      used: prev ? since(prev) : 0,
      days: prev ? daysBetween(prev, day) : 0,
      diff: prev ? sum(today) : 0,
      monthUsed: prev ? since(mine[0]) : 0,
      monthDays: prev ? daysBetween(mine[0], day) : 0,
    };
  }).filter(Boolean);
  return { day, items };
}

/**
 * Mínimos que convendría cambiar. El pedido ya cubre el gasto de la semana, así que el
 * mínimo es el colchón: media semana más, y al menos 1. Solo con dos semanas medidas.
 */
export function getMinimumChanges(summary = getCountSummary()) {
  return (summary?.items || []).filter(i => i.monthDays >= ENOUGH_DAYS).map(i => {
    const weekly = (i.monthUsed / i.monthDays) * 7;
    const now = Number(i.product.stock_minimo_camara || 0);
    return { product: i.product, weekly, now, next: Math.max(1, Math.ceil(weekly / 2 - 0.05)) };
  }).filter(c => (c.now > 0 || c.weekly > 0) && Math.abs(c.next - c.now) >= Math.max(1, c.now / 4));
}

const longDay = (day) => new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${day}T12:00:00`));
const amount = (n, p) => escapeHTML(unitText(n, p.unidad));

/** Las primeras, a la vista; el resto, plegado. */
function list(items, row, top = 5) {
  const ul = (part) => `<ul class="divide-y divide-[var(--eg-border)]">${part.map(row).join('')}</ul>`;
  const rest = items.slice(top);
  return ul(items.slice(0, top)) + (rest.length > 0
    ? `<details class="border-t border-[var(--eg-border)]"><summary class="min-h-[44px] py-3 text-sm font-semibold text-[var(--eg-ink-soft)] cursor-pointer select-none">Ver ${rest.length} más</summary>${ul(rest)}</details>`
    : '');
}

const line = (p, note, value) => `
  <li class="py-2.5 flex items-center gap-3 text-[var(--eg-ink)]">
    <span class="w-7 shrink-0 flex justify-center">${drinkArt(p, 'h-10 w-auto')}</span>
    <span class="flex-1 min-w-0">
      <span class="block text-[15px] font-semibold break-words">${escapeHTML(p.nombre)}</span>
      ${note ? `<span class="block text-sm text-[var(--eg-ink-soft)]">${note}</span>` : ''}
    </span>
    ${value}
  </li>`;

const strong = (text) => `<strong class="shrink-0 text-right tabular-nums">${text}</strong>`;

const card = (title, hint, body) => `
  <section class="eg-card p-4">
    <h3 class="font-display text-lg font-semibold text-[var(--eg-ink)]">${title}</h3>
    ${hint ? `<p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">${hint}</p>` : ''}
    ${body}
  </section>`;

export function renderResumenView(day) {
  const summary = getCountSummary(day);
  const items = summary?.items || [];
  const measured = items.filter(i => !i.first);
  const used = measured.filter(i => i.used > 0).sort((a, b) => b.used / b.days - a.used / a.days);
  const off = measured.filter(i => i.diff !== 0).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const still = measured.filter(i => i.monthDays >= ENOUGH_DAYS && i.monthUsed === 0 && stockStore.getTotalValidStock(i.product.id) > 0);
  const minimums = getMinimumChanges(summary);
  const matching = measured.length - off.length;

  return `
    <div>
      <h2 class="font-display text-xl font-semibold text-[var(--eg-ink)]">Resumen del conteo</h2>
      <p class="text-sm text-[var(--eg-ink-soft)] mt-0.5">${summary ? `${escapeHTML(longDay(summary.day))} · ${items.length} ${items.length === 1 ? 'bebida contada' : 'bebidas contadas'}` : 'Todavía no hay ningún conteo este mes.'}</p>
    </div>
    <button type="button" data-stock-action="close-summary" class="eg-btn-primary w-full min-h-[52px] text-base">Ver el pedido</button>

    ${items.length > 0 && measured.length === 0 ? card('Primer conteo hecho', '', `
      <p class="text-sm text-[var(--eg-ink)] mt-1">Es el punto de partida. En el próximo conteo verás aquí lo que se ha gastado y lo que no cuadra.</p>`) : ''}

    ${measured.length > 0 ? card('Lo que más se gasta', 'Desde el conteo anterior.', used.length === 0
      ? '<p class="text-sm text-[var(--eg-ink)] mt-2">No se ha gastado nada.</p>'
      : list(used, i => line(i.product, i.days === 1 ? 'En 1 día' : `En ${i.days} días`, strong(amount(i.used, i.product))))) : ''}

    ${measured.length > 0 ? card('Lo que no cuadra', off.length === 0 ? '' : `Lo contado frente a lo que ponía la app. ${matching === 1 ? 'Coincide 1' : `Coinciden ${matching}`} de ${measured.length}.`, off.length === 0
      ? `<p class="text-sm font-semibold text-[var(--eg-olive)] mt-2 flex items-center gap-2">${icon('check', 'w-5 h-5')} Todo coincide con lo apuntado</p>`
      : list(off, i => line(i.product, i.diff < 0 ? 'Salió sin apuntar' : '¿Llegó algo sin apuntar?',
        `<strong class="shrink-0 text-right tabular-nums ${i.diff < 0 ? 'text-[var(--eg-accent)]' : ''}">${i.diff < 0 ? (i.diff === -1 ? 'Falta' : 'Faltan') : (i.diff === 1 ? 'Sobra' : 'Sobran')} ${Math.abs(i.diff)}</strong>`))) : ''}

    ${still.length > 0 ? card('Lo que no se mueve', 'No se ha gastado nada. Mejor no pedir más.', list(still, i =>
      line(i.product, `En ${i.monthDays} días`, strong(`Hay ${amount(stockStore.getTotalValidStock(i.product.id), i.product)}`)))) : ''}

    ${minimums.length > 0 ? card('Mínimos que conviene cambiar', 'El mínimo es lo que se guarda por si acaso: media semana de gasto. No cambia nada hasta que lo aceptes.', `
      ${list(minimums, c => line(c.product, `${c.weekly > 0 ? `Gastas unas ${Number(c.weekly.toFixed(1)).toLocaleString('es-ES')} por semana` : 'No se gasta'}<br><span class="text-[var(--eg-ink)]">De ${c.now} a <strong>${c.next}</strong></span>`,
        `<button type="button" data-stock-action="apply-minimum" data-id="${Number(c.product.id)}" aria-label="Cambiar el mínimo de ${escapeHTML(c.product.nombre)} a ${c.next}" class="eg-btn-secondary shrink-0 min-h-[44px] px-3.5 text-sm">Cambiar</button>`))}
      ${minimums.length > 1 ? `<button type="button" data-stock-action="apply-minimum" class="eg-btn-secondary w-full min-h-[48px] mt-2 text-sm">Cambiar los ${minimums.length}</button>` : ''}`)
    : measured.length > 0 && !measured.some(i => i.monthDays >= ENOUGH_DAYS)
      ? '<p class="text-sm text-center text-[var(--eg-ink-soft)]">Los mínimos se propondrán cuando haya dos semanas contadas.</p>' : ''}
  `;
}
