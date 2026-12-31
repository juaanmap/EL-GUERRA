// src/utils/skeleton.js — Silueta de lo que está cargando, para que la pantalla no dé saltos
const ROW = `
  <div class="flex items-center gap-3 px-4 py-3.5">
    <span class="eg-skeleton h-5 w-12 shrink-0"></span>
    <span class="flex-1 space-y-2"><span class="eg-skeleton block h-4 w-3/5"></span><span class="eg-skeleton block h-3 w-2/5"></span></span>
    <span class="eg-skeleton h-8 w-16 shrink-0"></span>
  </div>`;

export const skeletonHTML = (rows = 4) => `
  <div role="status" class="divide-y divide-[var(--eg-border)]"><span class="sr-only">Cargando</span>${ROW.repeat(rows)}</div>`;
