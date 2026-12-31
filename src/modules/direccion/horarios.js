// src/modules/direccion/horarios.js — Carga el horario (temporadas y días especiales) y lo edita desde Dirección
import { skeletonHTML } from '../../utils/skeleton.js';
import { getDB, getCurrentUserEmail, getCurrentUserRole } from '../app/auth.js';
import { setPreparationReady } from '../servicio/preparar.js';
import { showToast, showError, escapeHTML, scrollMode } from '../../utils/dom.js';
import { isNetworkError } from '../../utils/offlineStorage.js';
import { getLocalDateString, normalizeTime } from '../../utils/date.js';
import { getDaySchedule, getHoliday, getScheduleConfig, getScheduleError, openingLabel, setScheduleConfig } from '../../utils/schedule.js';
import { TENANT_ID } from '../../config.js';

const CACHE_KEY = 'elguerra_horario'; // para acertar el turno nada más abrir, antes de que responda la red
const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const TABLES = { dia: 'dias_especiales', temporada: 'temporadas' };

let status = 'loading'; // loading | ready | missing (falta el SQL 06)
let channel = null;
let reloadTimer = null;
let editing = null; // { kind, id }

const longDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const field = (name) => document.getElementById(`sch-${name}`);

function applyConfig(next) {
  const before = JSON.stringify(getScheduleConfig());
  setScheduleConfig(next);
  if (JSON.stringify(next) !== before) document.dispatchEvent(new CustomEvent('schedule:changed'));
  renderAdmin();
}

async function loadSchedule() {
  if (!getCurrentUserEmail()) return;
  const db = getDB();
  const [seasons, days] = await Promise.all([
    db.from('temporadas').select('*').eq('tenant_id', TENANT_ID).order('desde'),
    db.from('dias_especiales').select('*').eq('tenant_id', TENANT_ID).order('fecha'),
  ]);
  const error = seasons.error || days.error;
  if (error) {
    if (['PGRST205', '42P01'].includes(error.code)) {
      status = 'missing';
      setPreparationReady(false);
      applyConfig({ temporadas: [], especiales: [] });
    } else if (!isNetworkError(error)) showError('Error cargando el horario', error, 'horarios');
    return;
  }
  status = 'ready';
  setPreparationReady(true);
  const next = { temporadas: seasons.data, especiales: days.data };
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* sin sitio: se carga de la red */ }
  applyConfig(next);
  subscribe();
}

// Canal propio: si fallara, no se lleva por delante el directo de las reservas
function subscribe() {
  if (channel) return;
  const reload = () => {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(loadSchedule, 250);
  };
  channel = getDB()
    .channel(`horario-${TENANT_ID}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'temporadas' }, reload)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'dias_especiales' }, reload)
    .subscribe();
}

function reset() {
  clearTimeout(reloadTimer);
  if (channel) getDB().removeChannel(channel);
  channel = null;
  status = 'loading';
  closeForm();
}

// ==================== DIRECCIÓN ====================

function dayRange(days) {
  if (days.length === 0) return 'ningún día';
  if (days.length === 7) return 'todos los días';
  return [...days].sort((a, b) => a - b).map(d => DAYS[d - 1]).join(', ');
}

const hours = (row, turno) => `de ${normalizeTime(row[`${turno}_desde`])} a ${normalizeTime(row[`${turno}_hasta`])}`;

function seasonText(t) {
  const part = (label, turno) => (t[`dias_${turno}`].length === 0 ? `Sin ${label.toLowerCase()}` : `${label}: ${dayRange(t[`dias_${turno}`])}, ${hours(t, turno)}`);
  return `${part('Comidas', 'mediodia')}. ${part('Cenas', 'noche')}.`;
}

/** Festivos de los próximos 30 días que siguen con su horario: comidas sí, cenas no. */
function pendingHolidays() {
  const { especiales } = getScheduleConfig();
  return Array.from({ length: 31 }, (_, i) => getLocalDateString(i))
    .filter(date => getHoliday(date) && !especiales.some(e => e.fecha === date));
}

function rowHTML(kind, row, title, text) {
  return `
    <li class="px-4 py-3 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <p class="text-sm font-semibold text-[var(--eg-ink)] break-words">${escapeHTML(title)}</p>
        <p class="text-sm text-[var(--eg-ink-soft)] break-words">${escapeHTML(text)}</p>
      </div>
      <div class="shrink-0 flex items-center gap-1">
        <button type="button" data-schedule-action="edit" data-kind="${kind}" data-id="${Number(row.id)}" class="eg-btn-secondary min-h-[44px] px-3 text-sm">Editar</button>
        <button type="button" data-schedule-action="delete" data-kind="${kind}" data-id="${Number(row.id)}" aria-label="Borrar ${escapeHTML(title)}" class="w-11 h-11 text-xl text-[var(--eg-ink-soft)] hover:text-[var(--eg-danger)]">&times;</button>
      </div>
    </li>`;
}

function renderAdmin() {
  const list = document.getElementById('schedule-list');
  if (!list || getCurrentUserRole() !== 'superadmin') return;
  const today = getLocalDateString();
  document.getElementById('schedule-today').textContent = `Hoy: ${openingLabel(today)}`;

  if (status !== 'ready') {
    list.innerHTML = status === 'missing'
      ? '<p class="p-4 text-sm text-[var(--eg-ink-soft)]">Para poder cambiarlo falta ejecutar en Supabase el archivo PONER_AL_DIA.sql.</p>'
      : skeletonHTML(3);
    return;
  }

  const { temporadas, especiales } = getScheduleConfig();
  const days = especiales.filter(e => e.fecha >= today);
  const seasons = temporadas.filter(t => t.hasta >= today);
  const holidays = pendingHolidays();
  const heading = (text) => `<h4 class="px-4 pt-4 text-sm font-semibold text-[var(--eg-ink)]">${text}</h4>`;
  const dayText = (e) => openingLabel(e.fecha).slice(e.nombre ? e.nombre.length + 3 : 0);

  list.innerHTML = `
    ${heading('Días especiales')}
    ${holidays.length === 0 ? '' : `
      <div class="px-4 pt-2">
        <p class="text-sm text-[var(--eg-ink-soft)]">Festivos cercanos: hay comidas y no hay cenas. Toca uno solo si va a ser distinto:</p>
        <div class="flex flex-wrap gap-2 mt-2">
          ${holidays.map(date => `<button type="button" data-schedule-action="new" data-kind="dia" data-date="${date}" class="eg-btn-secondary min-h-[44px] px-3 text-sm">${escapeHTML(`${getHoliday(date)}, ${shortDate(date).split(' ').slice(0, 2).join(' ')}`)}</button>`).join('')}
        </div>
      </div>`}
    <ul class="divide-y divide-[var(--eg-border)]">
      ${days.map(e => rowHTML('dia', e, `${longDate(e.fecha)}${e.nombre ? ` · ${e.nombre}` : ''}`, dayText(e))).join('')
        || (holidays.length ? '' : '<li class="px-4 py-3 text-sm text-[var(--eg-ink-soft)]">Ninguno previsto.</li>')}
    </ul>
    <div class="px-4 py-3"><button type="button" data-schedule-action="new" data-kind="dia" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Añadir día</button></div>
    <div class="border-t border-[var(--eg-border)]">
      ${heading('Temporadas')}
      <ul class="divide-y divide-[var(--eg-border)]">
        ${seasons.map(t => rowHTML('temporada', t, `${t.nombre} · ${shortDate(t.desde)} a ${shortDate(t.hasta)}`, seasonText(t))).join('')}
        <li class="px-4 py-3 text-sm text-[var(--eg-ink-soft)]">El resto del año: comidas todos los días y cenas viernes y sábado, menos Nochebuena, Navidad, Nochevieja, Año Nuevo y Reyes.</li>
      </ul>
      <div class="px-4 pb-4"><button type="button" data-schedule-action="new" data-kind="temporada" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Añadir temporada</button></div>
    </div>`;
}

function turnoFields(kind, turno, label, row) {
  const time = (edge, text) => `
    <label class="text-xs font-semibold text-[var(--eg-ink-soft)]">${text}
      <input id="sch-${turno}_${edge}" type="time" required value="${escapeHTML(normalizeTime(row[`${turno}_${edge}`]))}" class="eg-input block w-full min-h-[44px] px-3 mt-1 text-sm" />
    </label>`;
  const chosen = row[`dias_${turno}`];
  return `
    <fieldset class="space-y-2">
      ${kind === 'dia'
        ? `<label class="flex items-center gap-2.5 min-h-[44px] text-sm font-semibold text-[var(--eg-ink)]"><input id="sch-${turno}" type="checkbox" ${row[turno] ? 'checked' : ''} class="w-5 h-5 accent-[var(--eg-accent)]" /> Hay ${label}</label>`
        : `<legend class="text-sm font-semibold text-[var(--eg-ink)]">Días con ${label}</legend>
           <div class="grid grid-cols-7 gap-1">${DAYS.map((d, i) => `
             <label class="cursor-pointer">
               <input type="checkbox" name="sch-dias_${turno}" value="${i + 1}" ${chosen.includes(i + 1) ? 'checked' : ''} aria-label="${DAY_NAMES[i]}" class="peer sr-only" />
               <span class="flex items-center justify-center min-h-[44px] rounded-lg border border-[var(--eg-border-strong)] text-sm font-semibold text-[var(--eg-ink-soft)] bg-[var(--eg-surface)] peer-checked:bg-[var(--eg-olive)] peer-checked:text-[var(--eg-surface)] peer-checked:border-transparent peer-focus-visible:ring-2">${d}</span>
             </label>`).join('')}</div>`}
      <div class="grid grid-cols-2 gap-2.5">${time('desde', 'Primera reserva')}${time('hasta', 'Última reserva')}</div>
    </fieldset>`;
}

/** Un día nuevo empieza con el horario que ya le tocaría: solo se cambia lo distinto. */
function dayDefaults(fecha) {
  const day = getDaySchedule(fecha);
  const out = { fecha, nombre: getHoliday(fecha) };
  for (const [turno, key] of [['Mediodía', 'mediodia'], ['Noche', 'noche']]) {
    Object.assign(out, { [key]: day[turno].open, [`${key}_desde`]: day[turno].from, [`${key}_hasta`]: day[turno].to });
  }
  return out;
}

function openForm(kind, row) {
  editing = { kind, id: row.id ?? null };
  const form = document.getElementById('schedule-form');
  const date = (name, label) => `
    <label class="text-xs font-semibold text-[var(--eg-ink-soft)]">${label}
      <input id="sch-${name}" type="date" required value="${escapeHTML(row[name] || '')}" ${row.id ? '' : `min="${getLocalDateString()}"`} class="eg-input block w-full min-h-[44px] px-3 mt-1 text-sm" />
    </label>`;
  const names = { dia: 'día especial', temporada: 'temporada' };
  form.innerHTML = `
    <h4 class="font-semibold text-[var(--eg-ink)]">${row.id ? 'Cambiar' : 'Añadir'} ${names[kind]}</h4>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
      <label class="text-xs font-semibold text-[var(--eg-ink-soft)]">Nombre${kind === 'dia' ? ' (opcional)' : ''}
        <input id="sch-nombre" type="text" maxlength="60" ${kind === 'dia' ? '' : 'required'} value="${escapeHTML(row.nombre || '')}" placeholder="${kind === 'dia' ? 'Ej: Nochevieja' : 'Ej: Verano'}" class="eg-input block w-full min-h-[44px] px-3 mt-1 text-sm" />
      </label>
      ${kind === 'dia' ? date('fecha', 'Día') : date('desde', 'Desde') + date('hasta', 'Hasta')}
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      ${turnoFields(kind, 'mediodia', 'comidas', row)}
      ${turnoFields(kind, 'noche', 'cenas', row)}
    </div>
    <div class="flex gap-2">
      <button type="submit" id="sch-save" class="eg-btn-primary min-h-[44px] px-4 text-sm">Guardar</button>
      <button type="button" data-schedule-action="close" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Volver</button>
    </div>`;
  form.classList.remove('hidden');
  form.scrollIntoView({ behavior: scrollMode(), block: 'center' });
}

function closeForm() {
  editing = null;
  const form = document.getElementById('schedule-form');
  if (!form) return;
  form.classList.add('hidden');
  form.innerHTML = '';
}

function readForm() {
  const { kind } = editing;
  const row = { nombre: field('nombre').value.trim() };
  for (const key of ['mediodia', 'noche']) {
    row[`${key}_desde`] = field(`${key}_desde`).value;
    row[`${key}_hasta`] = field(`${key}_hasta`).value;
    if (row[`${key}_desde`] > row[`${key}_hasta`]) return { error: 'La última reserva no puede ser antes que la primera' };
    if (kind === 'dia') row[key] = field(key).checked;
    else row[`dias_${key}`] = [...document.querySelectorAll(`[name="sch-dias_${key}"]:checked`)].map(i => Number(i.value));
  }
  if (kind === 'dia') row.fecha = field('fecha').value;
  else {
    row.desde = field('desde').value;
    row.hasta = field('hasta').value;
    if (row.desde > row.hasta) return { error: 'La temporada no puede acabar antes de empezar' };
  }
  return { row };
}

/** El horario tal como quedaría, para avisar antes de guardar. */
function withChange({ kind, id }, row) {
  const config = getScheduleConfig();
  const key = kind === 'dia' ? 'especiales' : 'temporadas';
  const rest = config[key].filter(r => r.id !== id);
  return { ...config, [key]: row ? [...rest, { ...row, id: id ?? Number.MAX_SAFE_INTEGER }] : rest };
}

/** Reservas que hoy caben en el horario y dejarían de caber. null si no se ha podido mirar. */
async function countLeftOut(next, from, to) {
  const today = getLocalDateString();
  const { data, error } = await getDB().from('reservas').select('fecha, turno, hora')
    .eq('tenant_id', TENANT_ID).neq('estado', 'Cancelada')
    .gte('fecha', from > today ? from : today).lte('fecha', to).limit(1000);
  if (error) return null;
  return data.filter(r => !getScheduleError(r.fecha, r.turno, r.hora) && getScheduleError(r.fecha, r.turno, r.hora, next)).length;
}

async function confirmChange(target, row, ranges) {
  const next = withChange(target, row);
  const from = ranges.map(r => r[0]).sort()[0];
  const to = ranges.map(r => r[1]).sort().at(-1);
  const left = await countLeftOut(next, from, to);
  if (left === null) return window.confirm('No se ha podido mirar si hay reservas afectadas. ¿Seguir igualmente?');
  if (left === 0) return true;
  return window.confirm(`${left === 1 ? 'Hay 1 reserva que queda' : `Hay ${left} reservas que quedan`} fuera del nuevo horario. No se borran, pero habrá que llamar a esos clientes. ¿Seguir?`);
}

const rangeOf = (row) => (row.fecha ? [row.fecha, row.fecha] : [row.desde, row.hasta]);
const findRow = (kind, id) => getScheduleConfig()[kind === 'dia' ? 'especiales' : 'temporadas'].find(r => r.id === id);

function showSaveError(error) {
  if (error.code === '23505') showToast('Ese día ya está en la lista: edítalo ahí', true);
  else if (isNetworkError(error)) showToast('Sin cobertura: el horario no se ha cambiado', true);
  else showError('No se pudo cambiar el horario', error, 'horarios');
}

async function save(e) {
  e.preventDefault();
  const btn = field('save');
  if (!editing || btn.disabled) return;
  const target = editing;
  const { row, error: invalid } = readForm();
  if (invalid) { showToast(invalid, true); return; }

  btn.disabled = true;
  try {
    const old = target.id && findRow(target.kind, target.id);
    if (!await confirmChange(target, row, old ? [rangeOf(old), rangeOf(row)] : [rangeOf(row)])) return;
    const table = getDB().from(TABLES[target.kind]);
    const { data, error } = target.id
      ? await table.update(row).eq('id', target.id).select('id')
      : await table.insert({ tenant_id: TENANT_ID, ...row }).select('id');
    if (error) { showSaveError(error); return; }
    if (data.length === 0) { showToast('Ya no existe: alguien lo ha borrado', true); await loadSchedule(); return; }
    closeForm();
    showToast('Horario guardado');
    await loadSchedule();
  } finally {
    btn.disabled = false;
  }
}

async function remove(kind, id) {
  const row = findRow(kind, id);
  if (!row || !window.confirm('¿Borrarlo? Esos días vuelven al horario de siempre.')) return;
  if (!await confirmChange({ kind, id }, null, [rangeOf(row)])) return;
  const { error } = await getDB().from(TABLES[kind]).delete().eq('id', id);
  if (error) { showSaveError(error); return; }
  if (editing?.id === id) closeForm();
  showToast('Horario actualizado');
  await loadSchedule();
}

function handleClick(e) {
  const btn = e.target.closest('[data-schedule-action]');
  if (!btn) return;
  const { scheduleAction: action, kind } = btn.dataset;
  const id = Number(btn.dataset.id);
  if (action === 'close') closeForm();
  else if (action === 'delete') remove(kind, id);
  else if (action === 'edit') { const row = findRow(kind, id); if (row) openForm(kind, row); }
  else if (kind === 'dia') openForm('dia', dayDefaults(btn.dataset.date || getLocalDateString(1)));
  else {
    openForm('temporada', {
      dias_mediodia: [1, 2, 3, 4, 5, 6, 7], dias_noche: [1, 2, 3, 4, 5, 6, 7],
      mediodia_desde: '13:30', mediodia_hasta: '16:00', noche_desde: '20:00', noche_hasta: '23:00',
    });
  }
}

export function initHorarios() {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (saved?.temporadas && saved?.especiales) applyConfig(saved);
  } catch { /* copia ilegible: se carga de la red */ }

  document.getElementById('admin-schedule-card')?.addEventListener('click', handleClick);
  document.getElementById('schedule-form')?.addEventListener('submit', save);
  document.addEventListener('stores:updated', loadSchedule);
  document.addEventListener('session:closed', reset);
  document.addEventListener('tab:changed', (e) => { if (e.detail?.tab === 'admin') renderAdmin(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && status === 'ready') loadSchedule();
  });
}
