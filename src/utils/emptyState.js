// src/utils/emptyState.js — Estado vacío con botón de acción
import { escapeHTML, scrollMode } from './dom.js';
import { icon } from './icons.js';

/** El botón lleva data-empty-action; cada módulo decide qué hacer al pulsarlo. */
export function emptyStateHTML({ text, action = '', label = '', iconName = 'search' }) {
  return `
    <div class="py-9 px-4 flex flex-col items-center gap-3 text-center">
      ${icon(iconName, 'w-6 h-6 text-[var(--eg-ink-muted)]')}
      <p class="text-xs text-[var(--eg-ink-muted)] max-w-xs">${escapeHTML(text)}</p>
      ${action ? `<button type="button" data-empty-action="${escapeHTML(action)}" class="eg-btn-secondary min-h-[44px] text-xs px-4 py-2">${escapeHTML(label)}</button>` : ''}
    </div>
  `;
}

export function toggleBookingForm(open) {
  const box = document.getElementById('new-booking');
  if (box) box.open = open;
}

/** Abre el formulario de reserva y deja el cursor en el teléfono. */
export function focusBookingForm() {
  toggleBookingForm(true);
  const input = document.getElementById('f-phone');
  document.getElementById('booking-form')?.scrollIntoView({ behavior: scrollMode(), block: 'center' });
  input?.focus({ preventScroll: true });
}
