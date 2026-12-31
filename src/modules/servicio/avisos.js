// src/modules/servicio/avisos.js — Un cliente ha cancelado o cambiado por WhatsApp: se queda en pantalla hasta que alguien pulsa Visto
import { getDB, getCurrentUserEmail, playNotificationChime } from '../app/auth.js';
import { goToDay } from './agenda.js';
import { escapeHTML, showToast, showError } from '../../utils/dom.js';
import { isNetworkError } from '../../utils/offlineStorage.js';
import { formatLocalDateTime, getLocalDateString, normalizeTime } from '../../utils/date.js';
import { icon } from '../../utils/icons.js';
import { TENANT_ID } from '../../config.js';

const DAYS_BACK = 7;
const SHOWN = 3;

let notices = [];
let channel = null;
let timer = null;

async function load() {
  if (!getCurrentUserEmail()) return;
  const { data, error } = await getDB().from('reservas_avisos')
    .select('id, tipo, detalle, created_at, reservas(nombre, personas, fecha, turno, hora, zona)')
    .eq('tenant_id', TENANT_ID).is('visto_en', null)
    .gte('created_at', new Date(`${getLocalDateString(-DAYS_BACK)}T00:00:00`).toISOString())
    .order('created_at', { ascending: false }).limit(50);
  if (error) {
    // Sin la tabla (falta el SQL 12) no hay avisos
    if (!isNetworkError(error) && !['PGRST205', '42P01'].includes(error.code)) showError('Error cargando los avisos de reservas', error, 'avisos');
    return;
  }
  notices = (data || []).filter(n => n.reservas);
  subscribe();
  render();
}

function subscribe() {
  if (channel) return;
  channel = getDB().channel(`avisos-${TENANT_ID}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reservas_avisos' }, (payload) => {
      if (payload.eventType === 'INSERT') playNotificationChime();
      clearTimeout(timer);
      timer = setTimeout(load, 250);
    })
    .subscribe();
}

function render() {
  const box = document.getElementById('booking-alerts');
  if (!box) return;
  box.classList.toggle('hidden', notices.length === 0);
  box.innerHTML = notices.slice(0, SHOWN).map(({ id, tipo, detalle, created_at, reservas: r }) => {
    const day = r.fecha === getLocalDateString() ? 'hoy' : new Date(`${r.fecha}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    return `
      <div class="p-3.5 border-b border-[var(--eg-border)] last:border-b-0 flex flex-col sm:flex-row gap-3 sm:items-center">
        <div class="flex items-start gap-3 flex-1 min-w-0">
          ${icon('alert', 'w-5 h-5 shrink-0 text-[var(--eg-accent)]')}
          <div class="min-w-0 text-sm text-[var(--eg-ink)] break-words">
            <p class="font-semibold">${tipo === 'cancelada' ? 'Cancelada' : 'Cambiada'} por WhatsApp: ${escapeHTML(r.nombre)}, ${Number(r.personas)} ${Number(r.personas) === 1 ? 'persona' : 'personas'}</p>
            <p class="first-letter:uppercase">${escapeHTML(day)}, ${escapeHTML(normalizeTime(r.hora))} · ${escapeHTML(r.zona)}</p>
            ${detalle ? `<p class="font-semibold">${escapeHTML(detalle)}</p>` : ''}
            <p class="text-xs text-[var(--eg-ink-soft)]">${escapeHTML(formatLocalDateTime(created_at))}</p>
          </div>
        </div>
        <div class="flex gap-2">
          <button type="button" data-notice-action="seen" data-id="${Number(id)}" class="eg-btn-primary flex-1 min-h-[44px] px-4 text-sm">Visto</button>
          <button type="button" data-notice-action="open" data-id="${Number(id)}" class="eg-btn-secondary flex-1 min-h-[44px] px-4 text-sm whitespace-nowrap">Ver ese día</button>
        </div>
      </div>`;
  }).join('') + (notices.length > SHOWN ? `<p class="p-3 text-sm text-center text-[var(--eg-ink)]">Y ${notices.length - SHOWN} más</p>` : '');
}

async function handleClick(e) {
  const btn = e.target.closest('[data-notice-action]');
  const notice = btn && notices.find(n => n.id === Number(btn.dataset.id));
  if (!notice) return;
  if (btn.dataset.noticeAction === 'open') {
    goToDay(notice.reservas.fecha, notice.reservas.turno);
    return;
  }
  btn.disabled = true;
  const { error } = await getDB().from('reservas_avisos').update({ visto_en: new Date().toISOString() }).eq('id', notice.id).eq('tenant_id', TENANT_ID);
  if (error) {
    btn.disabled = false;
    if (isNetworkError(error)) showToast('Sin cobertura: prueba en un rato', true);
    else showError('No se ha podido marcar como visto', error, 'avisos');
    return;
  }
  notices = notices.filter(n => n.id !== notice.id);
  render();
}

export function initAvisos() {
  document.getElementById('booking-alerts')?.addEventListener('click', handleClick);
  document.addEventListener('stores:updated', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  document.addEventListener('session:closed', () => {
    clearTimeout(timer);
    if (channel) getDB().removeChannel(channel);
    channel = null;
    notices = [];
    render();
  });
}
