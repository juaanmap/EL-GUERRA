// src/utils/drinkArt.js — Dibujo de cada bebida: forma y colores parecidos, sin logos ni etiquetas de ninguna marca
import { normalizeText } from './text.js';
import { escapeHTML } from './dom.js';
import { findInCatalog, getLabelText } from './drinkCatalog.js';

export const SHAPES = { botella: 'Botellín', vino: 'Botella de vino', licor: 'Botella de licor', agua: 'Botella de agua', lata: 'Lata', barril: 'Barril', brik: 'Brik' };
export const COLORS = {
  verde: ['Verde', '#2f6b4f'], marron: ['Marrón', '#7a4a21'], ambar: ['Ámbar', '#c98a35'], transparente: ['Transparente', '#d9e8ea'],
  azul: ['Azul', '#3f7fae'], rojo: ['Rojo', '#b8332c'], granate: ['Granate', '#5a1a2b'], rosa: ['Rosa', '#e39aa0'], naranja: ['Naranja', '#e07f2a'],
  amarillo: ['Amarillo', '#e3bd3e'], negro: ['Negro', '#2b2523'], plata: ['Plata', '#b4b9bd'], crema: ['Crema', '#f4ead6'],
};

const RULES = {
  Cervezas: [
    [/1925|reserva|heineken|carlsberg|verde/, 'botella:verde:verde'], [/victoria|corona/, 'botella:marron:amarillo'],
    [/sin alcohol|sin gluten|0[,.]0|\bsin\b/, 'botella:marron:azul'], [/especial|cruzcampo|mahou|estrella|ambar|radler/, 'botella:marron:rojo'], [/./, 'botella:marron:crema'],
  ],
  Refrescos: [
    [/zero|cero/, 'botella:negro:negro'], [/cola|pepsi/, 'botella:negro:rojo'], [/naranja/, 'botella:naranja:crema'], [/limon/, 'botella:amarillo:crema'],
    [/tonica|soda|gaseosa|casera/, 'botella:transparente:azul'], [/sprite|lima|seven/, 'botella:verde:amarillo'], [/nestea|te |aquarius/, 'lata:azul:amarillo'],
    [/zumo|mosto|batido/, 'brik:naranja:crema'], [/./, 'botella:transparente:rojo'],
  ],
  Aguas: [[/gas/, 'agua:verde:crema'], [/./, 'agua:transparente:azul']],
  Vinos: [[/rosad/, 'vino:rosa:crema'], [/cava|espumos|champ|blanco|verdejo|albari|rueda|semi/, 'vino:verde:crema'], [/manzanilla|fino|jerez/, 'vino:ambar:crema'], [/./, 'vino:granate:crema']],
  Destilados: [
    [/ginebra|gin\b|vodka|anis|tequila blanco/, 'licor:transparente:azul'], [/crema|baileys|cafe/, 'licor:negro:crema'], [/hierbas|menta/, 'licor:verde:amarillo'],
    [/pacharan|vermut|vermouth/, 'licor:granate:crema'], [/./, 'licor:ambar:crema'],
  ],
  Otros: [[/./, 'botella:transparente:crema']],
};

/** "forma:color:etiqueta". Manda lo que haya elegido Dirección; si no, se deduce del nombre. */
export function getArt(product) {
  const [shape, color, label] = String(product.dibujo || '').split(':');
  if (SHAPES[shape] && COLORS[color] && COLORS[label]) return [shape, color, label];
  const known = findInCatalog(product.nombre);
  if (known) return known.dibujo.split(':');
  const name = normalizeText(product.nombre);
  const art = (RULES[product.familia] || RULES.Otros).find(([re]) => re.test(name))[1].split(':');
  if (/barril/.test(name)) return ['barril', 'plata', art[2] === 'crema' ? 'rojo' : art[2]];
  if (/\blatas?\b/.test(name)) return ['lata', art[1] === 'transparente' ? 'plata' : art[1] === 'marron' ? 'rojo' : art[1], 'crema'];
  return art;
}

const LIGHT = ['transparente', 'ambar', 'rosa', 'naranja', 'amarillo', 'plata', 'crema'];

const BODY = {
  botella: ['M26 8h12v16c0 7 9 10 9 21v42a5 5 0 0 1-5 5H22a5 5 0 0 1-5-5V45c0-11 9-14 9-21z', '<rect x="24.5" y="3" width="15" height="7" rx="2" fill="#d8b04a"/>', [17, 54, 30, 21]],
  vino: ['M27 5h10v25c0 7 9 9 9 19v39a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V49c0-10 9-12 9-19z', '<rect x="26" y="3" width="12" height="17" rx="2" fill="#8a6a3c"/>', [18, 54, 28, 24]],
  licor: ['M26 10h12v12h4a9 9 0 0 1 9 9v56a5 5 0 0 1-5 5H18a5 5 0 0 1-5-5V31a9 9 0 0 1 9-9h4z', '<rect x="24" y="3" width="16" height="10" rx="2" fill="#5d4632"/>', [13, 46, 38, 28]],
  agua: ['M26 9h12v8c0 6 9 8 9 16v54a5 5 0 0 1-5 5H22a5 5 0 0 1-5-5V33c0-8 9-10 9-16z', '<rect x="25" y="3" width="14" height="8" rx="2" fill="#3f7fae"/>', [17, 46, 30, 19]],
  lata: ['M20 14h24l5 7v62l-5 9H20l-5-9V21z', '<path d="M20 14h24l3 5H17z" fill="#d5d9dc"/><path d="M17 86h30l-3 6H20z" fill="#d5d9dc"/>', [15, 40, 34, 24]],
  barril: ['M12 18h40a3 3 0 0 1 3 3v68a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V21a3 3 0 0 1 3-3z', '<path d="M18 18v-6h28v6" fill="none" stroke="#8d9296" stroke-width="4"/><path d="M9 34h46M9 76h46" stroke="#8d9296" stroke-width="3"/>', [20, 44, 24, 22]],
  brik: ['M16 24h32v64a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4z', '<path d="M16 24l6-12h20l6 12z" fill="#e9e2d5"/>', [16, 46, 32, 24]],
};

export function drinkArt(product, cls = 'h-20') {
  const [shape, color, label] = getArt(product);
  const [body, extra, [x, y, w, h]] = BODY[shape];
  const text = getLabelText(product);
  const size = Math.min(11, (w - 3) / (Math.max(3, text.length) * 0.66));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 96" class="${cls}" aria-hidden="true">
    <path d="${body}" fill="${COLORS[color][1]}" stroke="currentColor" stroke-opacity=".35" stroke-width="1.5"/>
    ${extra}
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${COLORS[label][1]}"/>
    <path d="M${x} ${y + 3}h${w}M${x} ${y + h - 3}h${w}" stroke="${LIGHT.includes(label) ? '#2b2523' : '#fff'}" stroke-opacity=".4" stroke-width="1"/>
    <text x="${x + w / 2}" y="${y + h / 2 + size * 0.36}" text-anchor="middle" font-family="Inter, sans-serif" font-size="${size.toFixed(1)}" font-weight="800" fill="${LIGHT.includes(label) ? '#2b2523' : '#fff'}">${escapeHTML(text)}</text>
    <path d="M${x + 4} ${y + h + 4}v5" stroke="#fff" stroke-opacity=".4" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`;
}
