// src/utils/export.js

export function sanitizeCSVCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadBlob(filename, blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function downloadCSV(filename, rows) {
  const csvContent = '﻿' + rows.map(r => r.map(v => sanitizeCSVCell(v)).join(';')).join('\n');
  downloadBlob(filename, new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }));
}

export function exportClientsCSV(customers, dateStr) {
  const rows = [
    ['Nombre', 'Teléfono', 'Visitas', 'Salón Favorito', 'Notas'],
    ...customers.map(c => [c.name, c.phone, c.visits, c.favZone, c.notes])
  ];
  downloadCSV(`clientes_el_guerra_${dateStr}.csv`, rows);
}

export function exportReservasCSV(bookings, dateStr) {
  const rows = [
    ['Fecha', 'Turno', 'Hora', 'Cliente', 'Teléfono', 'Comensales', 'Salón', 'Estado', 'Origen', 'Notas', 'Menú', 'Nº menús', 'Señal €', 'Señal pagada', 'Celebración', 'Alergias'],
    ...bookings.map(b => [dateStr, b.turno, b.time, b.name, b.phone, b.pax, b.zone, b.status, b.origin, b.notes,
      b.menu, b.menuCount, b.deposit, b.deposit ? (b.depositPaid ? 'Sí' : 'No') : '', b.celebration, b.allergies])
  ];
  downloadCSV(`reservas_el_guerra_${dateStr}.csv`, rows);
}