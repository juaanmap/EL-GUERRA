// src/modules/stock.js
import { stockStore } from '../stores/StockStore.js';
import { getDB } from './auth.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { calculateDaysLeft } from '../utils/date.js';
import { TENANT_ID } from '../config.js';

export function initStock() {
  stockStore.subscribe(() => renderStockTable());
  setupStockForm();
  setupStockFilters();
  renderStockTable();
}

function setupStockForm() {
  const form = document.querySelector('#view-stock form');
  form?.addEventListener('submit', addStockBatch);
}

function setupStockFilters() {
  document.getElementById('st-TODOS')?.addEventListener('click', () => filterStock('TODOS'));
  document.getElementById('st-ALERTA')?.addEventListener('click', () => filterStock('ALERTA'));
}

async function addStockBatch(e) {
  e.preventDefault();
  const name = document.getElementById('st-name').value.trim();
  const location = document.getElementById('st-location').value.trim();
  const boxesCount = parseInt(document.getElementById('st-boxes').value, 10);
  const expiry = document.getElementById('st-expiry').value;

  const tempId = Date.now();
  const newItem = { id: tempId, name, location, boxesCount, unitLabel: 'cajas',
    expiry, daysLeft: calculateDaysLeft(expiry), promoted: false };
  stockStore.addItem(newItem);

  const db = getDB();
  const { data, error } = await db.from('bebidas').insert({
    tenant_id: TENANT_ID, nombre: name, ubicacion: location, cajas: boxesCount,
    unidad: 'cajas', caducidad: expiry, prioridad_barra: false
  }).select('id').single();

  if (error) {
    stockStore.removeItem(tempId);
    showToast('Error guardando lote: ' + error.message, true);
    return;
  }

  const inserted = stockStore.getById(tempId);
  if (inserted) inserted.id = data.id;

  document.getElementById('st-name').value = '';
  document.getElementById('st-location').value = '';
  showToast(`Lote guardado: ${name}`);
}

async function consumeStockBox(id) {
  const item = stockStore.getById(id);
  if (!item) return;

  const oldBoxesCount = item.boxesCount;
  const shouldDelete = item.boxesCount <= 1;

  if (shouldDelete) stockStore.removeItem(id);
  else stockStore.updateItem(id, { boxesCount: item.boxesCount - 1 });

  const db = getDB();
  const { error } = shouldDelete
    ? await db.from('bebidas').delete().eq('id', id)
    : await db.from('bebidas').update({ cajas: item.boxesCount }).eq('id', id);

  if (error) {
    if (shouldDelete) stockStore.addItem({ ...item, id });
    else stockStore.updateItem(id, { boxesCount: oldBoxesCount });
    showToast('Error actualizando stock: ' + error.message, true);
    return;
  }

  showToast('Stock actualizado');
}

async function promoteBeverage(id) {
  const item = stockStore.getById(id);
  if (!item) return;

  const oldPromoted = item.promoted;
  stockStore.updateItem(id, { promoted: !item.promoted });

  const db = getDB();
  const { error } = await db.from('bebidas').update({ prioridad_barra: !oldPromoted }).eq('id', id);
  if (error) {
    stockStore.updateItem(id, { promoted: oldPromoted });
    showToast('Error actualizando prioridad: ' + error.message, true);
    return;
  }
}

function filterStock(mode) {
  stockStore.setFilterMode(mode);
  document.getElementById('st-TODOS').className = mode === 'TODOS'
    ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-stone-900 text-white'
    : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-stone-100 text-stone-700';
  document.getElementById('st-ALERTA').className = mode === 'ALERTA'
    ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white'
    : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-100 text-rose-800';
}

function renderStockTable() {
  const alertsCount = stockStore.getAlertsCount();
  document.getElementById('badge-caducidad').textContent = alertsCount;

  const list = stockStore.getFiltered();

  const tbody = document.getElementById('stock-tbody');
  if (!tbody) return;

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-stone-400 text-sm">No hay lotes registrados. Añade el primero arriba.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(item => {
    const urgent = item.daysLeft <= 20;
    const warn = item.daysLeft > 20 && item.daysLeft <= 45;
    return `
      <tr class="${urgent ? 'bg-rose-50/70' : warn ? 'bg-amber-50/60' : ''}">
        <td class="py-3 px-4 font-semibold text-stone-900">${escapeHTML(item.name)}</td>
        <td class="py-3 px-4 text-xs text-stone-600">${escapeHTML(item.location)}</td>
        <td class="py-3 px-4 text-center font-bold text-stone-800">${item.boxesCount} ${escapeHTML(item.unitLabel)}</td>
        <td class="py-3 px-4 font-mono text-xs">${escapeHTML(item.expiry)}</td>
        <td class="py-3 px-4">
          ${urgent
            ? `<span class="text-[11px] font-bold bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full">Caduca en ${item.daysLeft} días</span>`
            : warn
            ? `<span class="text-[11px] font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full">Vence en ${item.daysLeft} días</span>`
            : `<span class="text-[11px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">OK (${item.daysLeft} d)</span>`}
        </td>
        <td class="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
          <button type="button" onclick="consumeStockBox(${item.id})" class="text-xs font-bold px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300">-1 caja</button>
          <button type="button" onclick="promoteBeverage(${item.id})" class="text-xs font-semibold px-2.5 py-1 rounded-lg ${item.promoted ? 'bg-emerald-600 text-white' : 'bg-stone-200 hover:bg-stone-300 text-stone-800'}">${item.promoted ? 'Prioridad Barra' : 'Priorizar'}</button>
        </td>
      </tr>
    `;
  }).join('');
}

// Expose globally
window.consumeStockBox = consumeStockBox;
window.promoteBeverage = promoteBeverage;
window.filterStock = filterStock;