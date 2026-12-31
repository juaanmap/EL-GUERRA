// src/utils/meter.js — Barra fina con una marca: ocupación de un salón o existencias frente al mínimo
import { escapeHTML } from './dom.js';

const pct = (n) => `${Math.round(Math.min(100, Math.max(0, n)) * 10) / 10}%`;

/**
 * `limit` es la marca (aforo o mínimo) y `scale`, cuánto vale la barra entera.
 * Con `overTone`, lo que pasa de la marca se pinta aparte. El dato va siempre escrito al lado: la barra no lo sustituye.
 */
export function meterHTML({ value, limit, scale, tone = 'ok', overTone = '', label }) {
  const total = Math.max(1, scale);
  const base = overTone ? Math.min(value, limit) : value;
  const over = overTone ? Math.max(0, value - limit) : 0;
  return `
    <span class="eg-meter" role="img" aria-label="${escapeHTML(label)}">
      ${base > 0 ? `<span class="eg-meter-fill is-${tone}" style="width:${pct((base / total) * 100)}"></span>` : ''}
      ${over > 0 ? `<span class="eg-meter-fill is-${overTone}" style="left:calc(${pct((limit / total) * 100)} + 2px);right:${pct(100 - (value / total) * 100)}"></span>` : ''}
      ${limit > 0 && limit < total ? `<span class="eg-meter-mark" style="left:${pct((limit / total) * 100)}"></span>` : ''}
    </span>`;
}
