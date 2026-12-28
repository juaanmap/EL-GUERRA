// src/utils/preparation.js — Qué hay que preparar en cada mesa: menú, señal, celebración, alergias y tronas
import { escapeHTML } from './dom.js';

// "Sin alergias" no es un aviso
const NO_ALLERGY = /\b(sin|no (tiene[n]?|hay)|ningun[ao]?)\s+(alergi\w*|intolerancia\w*)/gi;
const ALLERGY = /(al[eé]rg|cel[ií]a|intoleran|sin gluten|lactosa)/i;
const CELEBRATION = /(cumple|aniversario|tarta|comuni[oó]n|bautizo|boda)/i;
const MENU = /men[uú]/i;
const ACCESS = /(trona|carrito|silla de ruedas)/i;

const hasAllergy = (text) => ALLERGY.test(String(text || '').replace(NO_ALLERGY, ''));

export const rowToPrep = (r) => ({
  menu: r.menu || '',
  menuCount: r.num_menus ?? null,
  deposit: r.senal_eur == null ? null : Number(r.senal_eur),
  depositPaid: Boolean(r.senal_pagada),
  celebration: r.celebracion || '',
  allergies: r.alergias || '',
});

export const prepToRow = (p) => ({
  menu: p.menu,
  num_menus: p.menuCount,
  senal_eur: p.deposit,
  senal_pagada: p.depositPaid,
  celebracion: p.celebration,
  alergias: p.allergies,
});

const euros = (n) => `${n.toLocaleString('es-ES', { maximumFractionDigits: 2 })} €`;

/**
 * Avisos de una reserva, lo más delicado primero: [{ kind, text, fromNotes }].
 * También saca lo escrito en las notas (WhatsApp y llamadas solo rellenan eso) y las alergias de la ficha del cliente.
 */
export function getPreparation(b, customerNotes = '') {
  const notes = b.notes || '';
  const out = [];
  const add = (kind, text, fromNotes = false) => out.push({ kind, text, fromNotes });

  if (b.allergies) add('alergia', `Alergias: ${b.allergies}`);
  if (!b.allergies && hasAllergy(notes)) add('alergia', 'Alergia: ver notas', true);
  if (hasAllergy(customerNotes)) add('alergia', `Ficha del cliente: ${customerNotes}`);

  if (b.menu || b.menuCount) add('menu', `${b.menu || 'Menú cerrado'} · ${b.menuCount ? `${b.menuCount} ${b.menuCount === 1 ? 'menú' : 'menús'}` : 'falta cuántos'}`);
  else if (MENU.test(notes)) add('menu', 'Menú: ver notas', true);

  if (b.celebration) add('celebracion', b.celebration);
  else if (CELEBRATION.test(notes)) add('celebracion', 'Celebración: ver notas', true);

  if (b.deposit) add(b.depositPaid ? 'pagada' : 'pendiente', `Señal ${euros(b.deposit)} ${b.depositPaid ? 'pagada' : 'sin pagar'}`);
  if (ACCESS.test(notes)) add('montaje', 'Trona, carrito o silla: ver notas', true);
  return out;
}

/** "3 mesas · 42 menús · 1 con alergias · 2 celebraciones · 1 señal sin pagar" */
export function summarizePreparation(items) {
  const count = (kind) => items.filter(i => i.prep.some(p => p.kind === kind)).length;
  const menus = items.reduce((sum, i) => sum + (i.booking.menuCount || 0), 0);
  const plural = (n, one, many) => (n > 0 ? `${n} ${n === 1 ? one : many}` : '');
  return [
    plural(items.length, 'mesa', 'mesas'),
    plural(count('alergia'), 'con alergias', 'con alergias'),
    plural(menus, 'menú', 'menús'),
    plural(count('celebracion'), 'celebración', 'celebraciones'),
    plural(count('pendiente'), 'señal sin pagar', 'señales sin pagar'),
  ].filter(Boolean).join(' · ');
}

const TAG_CLASS = {
  alergia: 'bg-rose-100 text-rose-800 border-rose-200',
  pendiente: 'bg-[var(--eg-ochre-soft)] text-[var(--eg-ochre)] border-[var(--eg-ochre)]/30',
  pagada: 'bg-[var(--eg-olive-soft)] text-[var(--eg-olive)] border-[var(--eg-olive)]/25',
};

export function preparationTagsHTML(booking, customerNotes) {
  const prep = getPreparation(booking, customerNotes);
  if (prep.length === 0) return '';
  return `<div class="flex flex-wrap gap-1 mt-1">${prep.map(p => `
    <span class="text-xs font-semibold px-2 py-0.5 rounded border break-words min-w-0 ${TAG_CLASS[p.kind] || 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink)] border-[var(--eg-border)]'}">${escapeHTML(p.text)}</span>`).join('')}</div>`;
}
