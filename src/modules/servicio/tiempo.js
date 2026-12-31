// src/modules/servicio/tiempo.js — El día que es y el tiempo de los próximos 7 días (AEMET, a través de la función "tiempo")
import { getDB, getCurrentUserRole } from '../app/auth.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../../config.js';
import { escapeHTML } from '../../utils/dom.js';
import { getLocalDateString } from '../../utils/date.js';
import { normalizeText } from '../../utils/text.js';
import { readJSON, writeJSON } from '../../utils/offlineStorage.js';
import { icon } from '../../utils/icons.js';
import { RAIN_ALERT } from '../../utils/rainPlan.js';

const KEY = 'elguerra_tiempo';
const FRESH_MS = 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;

const LOOKS = {
  sol: ['sun', 'text-[var(--eg-ochre)]'],
  claros: ['cloudSun', 'text-[var(--eg-ochre)]'],
  nubes: ['cloud', 'text-[var(--eg-ink-soft)]'],
  lluvia: ['cloudRain', 'text-[var(--eg-info)]'],
  tormenta: ['cloudLightning', 'text-[var(--eg-info)]'],
  nieve: ['snowflake', 'text-[var(--eg-info)]'],
  niebla: ['cloudFog', 'text-[var(--eg-ink-soft)]'],
};

let weather = readJSON(KEY); // { municipio, via, aviso, dias, consultado }
let triedAt = 0;
let loading = false;

/** El dibujo sale de la descripción de AEMET: "Intervalos nubosos con lluvia escasa" → lluvia. */
export function getLook(sky) {
  const s = normalizeText(sky);
  if (!s) return '';
  if (/torment/.test(s)) return 'tormenta';
  if (/niev|nevad/.test(s)) return 'nieve';
  if (/lluvi|chubasc|llovizn/.test(s)) return 'lluvia';
  if (/niebla|bruma|calima|polvo/.test(s)) return 'niebla';
  if (/despejado|soleado/.test(s)) return 'sol';
  return /poco nuboso|intervalos|nubes altas/.test(s) ? 'claros' : 'nubes';
}

/** De hoy en adelante, como mucho 7. Lo que se guardó ayer sigue valiendo para hoy. */
export function getNextDays(data, today = getLocalDateString()) {
  return (Array.isArray(data?.dias) ? data.dias : []).filter(d => d?.fecha >= today).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 7);
}

/** AEMET manda a veces las tildes mal ("HuÃ©tor"): son letras UTF-8 leídas de una en una. */
export function fixAccents(text) {
  const s = String(text ?? '');
  if (!/[ÃÂ][\u0080-\u00bf]/.test(s) || /[^\u0000-\u00ff]/.test(s)) return s;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, c => c.charCodeAt(0)));
  } catch {
    return s;
  }
}

const NO_API = {
  sin_clave: 'La función no encuentra la clave: en Supabase, el secreto tiene que llamarse AEMET_API_KEY.',
  clave_rechazada: 'AEMET no acepta la clave: puede estar caducada o mal copiada.',
  api_no_contesta: 'La API de AEMET no ha contestado; se volverá a probar.',
};

/** Por dónde han entrado los datos. El motivo de no usar la API solo le sirve a Dirección. */
export function sourceText({ via, aviso } = {}, isBoss = false) {
  if (via === 'api') return 'Conectado a la API de AEMET.';
  return `Por el archivo abierto de AEMET.${isBoss && NO_API[aviso] ? ` ${NO_API[aviso]}` : ''}`;
}

export const getForecastDays = () => getNextDays(weather);
/** Con una previsión guardada de hace horas no se cierra nada solo. */
export const isForecastFresh = () => Date.now() - new Date(weather?.leido || 0).getTime() < 3 * FRESH_MS;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const degrees = (v) => (isNumber(v) ? `${Math.round(v)}°` : '–');
const percent = (v) => (isNumber(v) ? `${Math.round(v)} %` : '–');
const formatDay = (iso, options) => new Intl.DateTimeFormat('es-ES', options).format(new Date(`${iso}T12:00:00`));
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function picture(sky, cls) {
  const look = LOOKS[getLook(sky)];
  return look ? icon(look[0], `${cls} shrink-0 ${look[1]}`) : '';
}

/** El día elegido en Servicio con su tiempo; AEMET solo llega a 7 días. */
export function buttonHTML(data, iso, today = getLocalDateString()) {
  const date = capital(formatDay(iso, { weekday: 'long', day: 'numeric', month: 'long' }));
  const day = data?.dias?.find(d => d?.fecha === iso);
  if (!day) {
    return `
    <span class="min-w-0">
      <span class="block font-semibold truncate">${escapeHTML(date)}</span>
      ${iso < today ? '' : '<span class="block text-[var(--eg-ink-soft)] whitespace-nowrap">Previsión no disponible</span>'}
    </span>`;
  }
  const rainy = day.lluvia >= RAIN_ALERT;
  return `
    ${picture(day.cielo, 'w-7 h-7')}
    <span class="min-w-0">
      <span class="block font-semibold truncate">${escapeHTML(date)}</span>
      <span class="block text-[var(--eg-ink-soft)] tabular-nums whitespace-nowrap"><strong class="text-[var(--eg-ink)]">${degrees(day.max)}</strong> / ${degrees(day.min)}${isNumber(day.lluvia) ? ` · <span class="${rainy ? 'font-semibold text-[var(--eg-info)]' : ''}">Lluvia ${percent(day.lluvia)}</span>` : ''}</span>
    </span>`;
}

export function daysHTML(days, today = getLocalDateString()) {
  return `<ul class="divide-y divide-[var(--eg-border)]">${days.map(d => {
    const name = d.fecha === today ? 'Hoy' : capital(formatDay(d.fecha, { weekday: 'long' }));
    const rainy = d.lluvia >= RAIN_ALERT;
    // Por turnos solo si cambia algo respecto al día entero (AEMET lo da para los primeros días)
    const shifts = d.lluvia > 0 ? [['Mediodía', d.mediodia], ['Noche', d.noche]].filter(([, v]) => isNumber(v)).map(([t, v]) => `${t} ${percent(v)}`).join(' · ') : '';
    return `
      <li class="py-3 flex items-center gap-3 text-[var(--eg-ink)]">
        ${picture(d.cielo, 'w-9 h-9') || '<span class="w-9 shrink-0"></span>'}
        <span class="flex-1 min-w-0">
          <span class="block font-semibold">${escapeHTML(name)} <span class="font-normal text-[var(--eg-ink-soft)]">${escapeHTML(formatDay(d.fecha, { day: 'numeric', month: 'short' }))}</span></span>
          <span class="block text-sm text-[var(--eg-ink-soft)]">${escapeHTML(d.cielo || 'Sin datos del cielo')}</span>
          ${shifts ? `<span class="block text-sm text-[var(--eg-ink-soft)] tabular-nums">Lluvia: ${shifts}</span>` : ''}
        </span>
        <span class="shrink-0 text-right tabular-nums">
          <span class="block"><strong class="text-lg">${degrees(d.max)}</strong> <span class="text-[var(--eg-ink-soft)]">/ ${degrees(d.min)}</span></span>
          <span class="block text-sm ${rainy ? 'font-semibold text-[var(--eg-info)]' : 'text-[var(--eg-ink-soft)]'}">Lluvia ${percent(d.lluvia)}</span>
        </span>
      </li>`;
  }).join('')}</ul>`;
}

function render() {
  const today = getLocalDateString();
  const days = getNextDays(weather, today);
  const chosen = document.getElementById('service-date').value || today;
  document.querySelectorAll('[data-weather-open]').forEach(btn => { btn.innerHTML = buttonHTML(weather, chosen); });
  const hour = weather?.consultado ? new Date(weather.consultado).toLocaleString('es-ES', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  document.getElementById('weather-place').textContent = days.length > 0 ? `${fixAccents(weather.municipio) || 'Granada'} · Consultado el ${hour}` : '';
  // Para saber si la clave de la API sigue valiendo: al caducar se pasa sola al archivo abierto
  document.getElementById('weather-via').textContent = days.length === 0 ? '' : sourceText(weather, getCurrentUserRole() === 'superadmin');
  const refresh = document.getElementById('weather-refresh');
  refresh.disabled = loading;
  refresh.textContent = loading ? 'Consultando...' : 'Actualizar';
  document.getElementById('weather-days').innerHTML = days.length > 0
    ? daysHTML(days, today)
    : `<p class="py-4 text-sm text-[var(--eg-ink-soft)]">${loading ? 'Consultando a AEMET...' : 'Ahora mismo no hay previsión. La app lo vuelve a intentar sola.'}</p>`;
}

/** Como mucho una consulta por hora; si falla, se queda la última y se prueba a los 10 minutos. */
async function loadWeather({ force = false } = {}) {
  const age = Date.now() - new Date(weather?.leido || 0).getTime();
  if (loading || !navigator.onLine || (!force && (age < FRESH_MS || Date.now() - triedAt < RETRY_MS))) return;
  const { data: { session } = {} } = await (getDB()?.auth.getSession() ?? { data: {} });
  if (!session || loading) return;
  loading = true;
  triedAt = Date.now();
  render();
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/tiempo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ forzar: force }),
      signal: AbortSignal.timeout(40_000),
    });
    const body = await res.json();
    if (res.ok && getNextDays(body).length > 0) {
      weather = { municipio: fixAccents(body.municipio), via: body.via, aviso: body.aviso, dias: body.dias.map(d => ({ ...d, cielo: fixAccents(d.cielo) })), consultado: body.consultado, leido: new Date().toISOString() };
      writeJSON(KEY, weather);
      document.dispatchEvent(new CustomEvent('weather:updated'));
    }
  } catch {
    // Sin previsión se trabaja igual: no molesta con un aviso
  } finally {
    loading = false;
    render();
  }
}

export function initTiempo() {
  render();
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-weather-open]')) return;
    document.getElementById('weather-modal').classList.remove('hidden');
    loadWeather();
  });
  document.getElementById('weather-refresh').addEventListener('click', () => loadWeather({ force: true }));
  document.getElementById('service-date').addEventListener('change', render);
  document.addEventListener('stores:updated', () => { render(); loadWeather(); });
  setInterval(() => { render(); loadWeather(); }, 60_000); // a medianoche cambia el día
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { render(); loadWeather(); }
  });
}
