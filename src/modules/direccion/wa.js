// src/modules/direccion/wa.js — Simulador de WhatsApp: habla con el asistente de verdad (función "whatsapp") sin guardar reservas
import { getDB } from '../app/auth.js';
import { showToast, escapeHTML } from '../../utils/dom.js';
import { icon } from '../../utils/icons.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../../config.js';

const EXAMPLES = ['mesa pa 4 el savado a las 2 y media', 'semos 6 y uno es celiaco', 'kiero anular la reserva'];
const FIELD_NAMES = {
  intencion: 'quiere', fecha: 'día', turno: 'turno', hora: 'hora', personas: 'personas', nombre: 'nombre',
  ambiente: 'dónde', alergias: 'alergias', celebracion: 'celebración', notas: 'notas', respuesta: 'responde', reserva_fecha: 'reserva del',
};

let chat = newChat();
let busy = false;

function newChat() {
  return { paso: 'INICIO', memoria: {}, lines: [], buttons: EXAMPLES.map(title => ({ title })) };
}

export function initWA() {
  document.getElementById('btn-wa-simulator')?.addEventListener('click', () => {
    document.getElementById('wa-modal')?.classList.remove('hidden');
    render();
  });
  document.getElementById('wa-restart')?.addEventListener('click', () => {
    chat = newChat();
    render();
  });
  document.getElementById('wa-copy')?.addEventListener('click', copyChat);
  document.getElementById('wa-connect-form')?.addEventListener('submit', connect);
  document.getElementById('wa-buttons-area')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-wa-index]');
    const choice = btn && chat.buttons[Number(btn.dataset.waIndex)];
    if (choice) say(choice.title, choice.id);
  });
  document.getElementById('wa-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('wa-input');
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    say(text);
  });
}

/** Comprueba las claves y enlaza el número con el asistente. Las claves no salen de Supabase. */
async function connect(e) {
  e.preventDefault();
  const button = document.getElementById('wa-connect');
  const result = document.getElementById('wa-connect-result');
  button.disabled = true;
  button.textContent = 'Comprobando...';
  let steps;
  try {
    const data = await askWhatsApp({ accion: 'conectar', cuenta: document.getElementById('wa-account').value.trim() });
    steps = data.pasos || [{ ok: false, texto: 'Falta actualizar la función "whatsapp" en Supabase' }];
  } catch (err) {
    // La función antigua no conoce esta orden y la toma por un mensaje vacío
    steps = [{ ok: false, texto: err.message === 'Falta el mensaje' ? 'Falta actualizar la función "whatsapp" en Supabase' : err.message }];
  }
  result.innerHTML = steps.map(s => `
    <li class="flex gap-2 text-sm ${s.ok ? 'text-[var(--eg-ink)]' : 'font-semibold text-[var(--eg-accent)]'}">
      <span class="shrink-0 mt-0.5">${icon(s.ok ? 'check' : 'alert', 'w-4 h-4')}</span><span class="min-w-0 break-words">${escapeHTML(s.texto)}</span>
    </li>`).join('');
  result.classList.remove('hidden');
  button.disabled = false;
  button.textContent = 'Comprobar y conectar';
}

async function say(text, button = '') {
  if (busy) return;
  busy = true;
  const current = chat; // si se empieza de nuevo a medias, esta respuesta ya no pinta nada
  current.lines.push({ who: 'cliente', text });
  current.buttons = [];
  render();
  try {
    const data = await askWhatsApp({ texto: text, boton: button, paso: current.paso, memoria: current.memoria, ia: document.getElementById('wa-ai').value });
    current.paso = data.paso;
    current.memoria = data.memoria;
    current.buttons = data.botones;
    current.lines.push(data.reaccion
      ? { who: 'gesto', text: 'Pone un pulgar arriba al mensaje, sin contestar. Meta no lo cobra.' }
      : { who: 'asistente', text: data.texto, note: describe(data) });
  } catch (err) {
    current.lines.push({ who: 'fallo', text: err.message });
  } finally {
    busy = false;
    render();
  }
}

/** Llama a la función "whatsapp" con la sesión de quien usa la app. */
export async function askWhatsApp(body) {
  const { data: { session } } = await getDB().auth.getSession();
  if (!session?.access_token) throw new Error('Sesión caducada. Vuelve a entrar.');
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('No responde: o no hay red, o falta actualizar la función "whatsapp" en Supabase');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Falta actualizar la función "whatsapp" en Supabase');
  return data;
}

/** Qué ha entendido, para ver de dónde viene una respuesta rara. */
function describe({ leido, con, fallo }) {
  if (!leido) return '';
  const read = Object.entries(FIELD_NAMES).filter(([key]) => leido[key]).map(([key, name]) => `${name}: ${leido[key]}`).join(' · ');
  return `Ha entendido: ${read}${con === 'reglas' ? ' (sin IA)' : con === 'gpt-6-luna' ? ' (GPT-6 Luna)' : con ? ' (Gemini)' : ''}${fallo ? `. La IA ha fallado: ${fallo}` : ''}`;
}

function render() {
  const body = document.getElementById('wa-chat-body');
  const area = document.getElementById('wa-buttons-area');
  if (!body || !area) return;
  const bubbles = chat.lines.map(({ who, text, note }) => {
    if (who === 'fallo') return `<p class="text-xs font-semibold text-[var(--eg-danger)] bg-[var(--eg-danger-soft)] rounded-lg px-3 py-2">${escapeHTML(text)}</p>`;
    if (who === 'gesto') return `<p class="text-xs text-[#54483f] text-center px-3 py-1">${escapeHTML(text)}</p>`;
    const mine = who === 'cliente';
    return `
      <div class="flex ${mine ? 'justify-end' : 'justify-start'}">
        <div class="${mine ? 'bg-[#DCF8C6]' : 'bg-white'} text-[#1f1a17] px-3 py-2 rounded-xl shadow-xs max-w-[88%] text-sm leading-relaxed whitespace-pre-line break-words">${escapeHTML(text)}</div>
      </div>
      ${note ? `<p class="text-xs text-[#54483f] px-1 break-words">${escapeHTML(note)}</p>` : ''}`;
  });
  if (chat.lines.length === 0) bubbles.push('<p class="text-sm text-[#54483f] text-center py-6">Escribe como lo haría un cliente, con faltas y todo. O prueba con un ejemplo.</p>');
  if (busy) bubbles.push('<p class="text-xs text-[#54483f] px-1">Escribiendo...</p>');
  body.innerHTML = bubbles.join('');
  body.scrollTop = body.scrollHeight;

  area.innerHTML = chat.buttons.map((b, i) =>
    `<button type="button" data-wa-index="${i}" class="eg-btn-secondary min-h-[44px] px-3 text-sm">${escapeHTML(b.title)}</button>`).join('');
  area.classList.toggle('hidden', chat.buttons.length === 0);
  document.getElementById('wa-copy').disabled = chat.lines.length === 0;
}

async function copyChat() {
  const text = chat.lines.map(l => `${l.who.toUpperCase()}: ${l.text}${l.note ? `\n   [${l.note}]` : ''}`).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    showToast('Conversación copiada', 'success');
  } catch {
    showToast('No se ha podido copiar', 'error');
  }
}
