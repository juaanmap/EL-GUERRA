// src/utils/text.js — Búsqueda sin tildes y control de pulsaciones

export function normalizeText(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** ¿Coincide la búsqueda con alguno de los textos o con el teléfono (ignorando espacios)? */
export function matchesSearch(query, texts = [], phone = '') {
  const q = normalizeText(query);
  if (!q) return true;
  if (texts.some(t => normalizeText(t).includes(q))) return true;
  const digits = q.replace(/[\s.-]/g, '');
  return /^\+?\d+$/.test(digits) && String(phone || '').replace(/\s/g, '').includes(digits);
}

export function debounce(fn, ms = 200) {
  let timer = null;
  let lastArgs = null;
  const run = () => {
    timer = null;
    fn(...lastArgs);
  };
  const debounced = (...args) => {
    lastArgs = args;
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
  debounced.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  debounced.flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    run();
  };
  return debounced;
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
