// src/modules/voiceDemo.js — Probador gratuito de voz (Web Speech API + Edge Function voice-demo)
import { getDB, getCurrentUserRole } from './auth.js';
import { escapeHTML, showToast } from '../utils/dom.js';
import { icon } from '../utils/icons.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

const FIRST_GREETING = 'Hola, buenas, Restaurante El Guerra en Granada. ¿Para qué día y cuántas personas te gustaría reservar mesa?';

let history = [];
let isCallActive = false;
let isSending = false;
let isListening = false;
let recognition = null;
let selectedVoice = null;

function getSpeechRecognitionCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function loadSpanishVoice() {
  if (!('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices() || [];
  selectedVoice =
    voices.find(v => v.lang === 'es-ES' && /google|helena|elena|laura|alvaro/i.test(v.name)) ||
    voices.find(v => v.lang === 'es-ES') ||
    voices.find(v => v.lang?.toLowerCase().startsWith('es')) ||
    null;
}

function setStatus(text, tone = 'idle') {
  const el = document.getElementById('voice-demo-status');
  const dot = document.getElementById('voice-demo-dot');
  if (el) el.textContent = text;
  if (!dot) return;

  const classes = {
    idle: 'w-2.5 h-2.5 rounded-full bg-stone-400',
    listening: 'w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping',
    thinking: 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse',
    speaking: 'w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse',
  };
  dot.className = classes[tone] || classes.idle;
}

function syncVoiceButtons() {
  const callBtn = document.getElementById('btn-voice-call-toggle');
  const micBtn = document.getElementById('btn-voice-mic');
  if (callBtn) {
    callBtn.textContent = isCallActive ? 'Colgar llamada' : 'Iniciar llamada';
    callBtn.className = isCallActive
      ? 'bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition'
      : 'bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition';
  }
  if (micBtn) {
    micBtn.disabled = isSending || !getSpeechRecognitionCtor();
    micBtn.innerHTML = `${icon('mic', 'w-3.5 h-3.5 inline-block mr-1')}${isListening ? 'Escuchando...' : 'Hablar'}`;
    micBtn.className = isListening
      ? 'bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition animate-pulse'
      : 'bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition';
  }
}

function appendBubble(role, text, toolEvents = []) {
  const container = document.getElementById('voice-demo-chat');
  if (!container) return;

  if (toolEvents.length > 0) {
    const toolsHtml = toolEvents.map(ev => {
      const ok = ev.result && ev.result.ok !== false;
      const badgeCls = ok
        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
        : 'bg-amber-100 text-amber-900 border-amber-300';
      const detail = ev.result?.mensaje || (ok ? 'OK' : ev.result?.error || 'Aviso');
      return `
        <div class="text-[11px] border rounded-lg px-2.5 py-1.5 ${badgeCls}">
          <span class="font-mono font-bold">${escapeHTML(ev.tool)}</span>: ${escapeHTML(String(detail))}
        </div>
      `;
    }).join('');

    const wrap = document.createElement('div');
    wrap.className = 'space-y-1 my-1';
    wrap.innerHTML = toolsHtml;
    container.appendChild(wrap);
  }

  const row = document.createElement('div');
  row.className = role === 'user' ? 'flex justify-end' : 'flex justify-start';
  const bubbleCls = role === 'user'
    ? 'bg-indigo-600 text-white rounded-2xl rounded-br-sm px-3.5 py-2 max-w-[85%] text-xs shadow-sm'
    : 'bg-white border border-stone-200 text-stone-800 rounded-2xl rounded-bl-sm px-3.5 py-2 max-w-[85%] text-xs shadow-sm';
  row.innerHTML = `<div class="${bubbleCls}">${escapeHTML(text)}</div>`;
  container.appendChild(row);
  container.scrollTop = container.scrollHeight;
}

function stopSpeaking() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function stopListening() {
  isListening = false;
  if (recognition) {
    try { recognition.abort(); } catch { /* ignore */ }
    recognition = null;
  }
  syncVoiceButtons();
}

function speakText(text, onDone) {
  const ttsEnabled = document.getElementById('voice-demo-tts')?.checked !== false;
  if (!ttsEnabled || !('speechSynthesis' in window)) {
    onDone?.();
    return;
  }

  stopSpeaking();
  const clean = String(text || '').replace(/[*#_`]/g, '').trim();
  if (!clean) {
    onDone?.();
    return;
  }

  if (!selectedVoice) loadSpanishVoice();
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = 'es-ES';
  utter.rate = 1.03;
  if (selectedVoice) utter.voice = selectedVoice;

  setStatus('Hablando...', 'speaking');
  utter.onend = () => {
    setStatus(isCallActive ? 'En llamada' : 'En espera', 'idle');
    onDone?.();
  };
  utter.onerror = () => {
    setStatus(isCallActive ? 'En llamada' : 'En espera', 'idle');
    onDone?.();
  };

  window.speechSynthesis.speak(utter);
}

function startListening() {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    showToast('Tu navegador no soporta micrófono por Web Speech. Usa Chrome o Edge, o escribe abajo.', true);
    return;
  }
  if (isSending) return;

  stopSpeaking();
  stopListening();

  const rec = new Ctor();
  rec.lang = 'es-ES';
  rec.interimResults = false;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  recognition = rec;
  isListening = true;
  setStatus('Escuchando... habla ahora', 'listening');
  syncVoiceButtons();

  let gotResult = false;

  rec.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
    if (transcript) {
      gotResult = true;
      isListening = false;
      syncVoiceButtons();
      sendUserMessage(transcript);
    }
  };

  rec.onerror = (event) => {
    isListening = false;
    recognition = null;
    syncVoiceButtons();
    if (event.error === 'not-allowed') {
      showToast('Permiso de micrófono denegado en el navegador', true);
      setStatus('Micrófono bloqueado', 'idle');
    } else if (event.error === 'no-speech') {
      setStatus('No te oí. Pulsa Hablar o escribe', 'idle');
    } else if (event.error !== 'aborted') {
      setStatus(`Error de audio (${event.error})`, 'idle');
    }
  };

  rec.onend = () => {
    isListening = false;
    recognition = null;
    syncVoiceButtons();
    if (!gotResult && !isSending) {
      setStatus(isCallActive ? 'Pulsa Hablar para responder' : 'En espera', 'idle');
    }
  };

  try {
    rec.start();
  } catch {
    isListening = false;
    recognition = null;
    syncVoiceButtons();
  }
}

async function sendUserMessage(text) {
  const message = String(text || '').trim();
  if (!message || isSending) return;

  stopListening();
  stopSpeaking();
  appendBubble('user', message);

  isSending = true;
  setStatus('Consultando disponibilidad / CRM...', 'thinking');
  syncVoiceButtons();

  try {
    const db = getDB();
    const { data: { session } } = await db.auth.getSession();
    if (!session?.access_token) {
      showToast('Sesión caducada. Inicia sesión de nuevo.', true);
      setStatus('Sin sesión', 'idle');
      return;
    }

    const res = await fetch(`${SUPABASE_URL}/functions/v1/voice-demo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ message, history }),
    });

    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));

    if (!res.ok || !data.ok) {
      const errMsg = data?.error || `Error HTTP ${res.status}`;
      appendBubble('assistant', `Error técnico: ${errMsg}`);
      setStatus('Error en servidor', 'idle');
      showToast(errMsg, true);
      return;
    }

    history = Array.isArray(data.history) ? data.history : history;
    const reply = data.reply || 'Disculpa, ¿me lo puedes repetir?';
    appendBubble('assistant', reply, data.toolEvents || []);

    const autoListen = document.getElementById('voice-demo-autolisten')?.checked !== false;
    speakText(reply, () => {
      if (isCallActive && autoListen) {
        setTimeout(() => {
          if (isCallActive && !isSending) startListening();
        }, 350);
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de red';
    appendBubble('assistant', `Error de conexión: ${msg}`);
    setStatus('Error de conexión', 'idle');
  } finally {
    isSending = false;
    syncVoiceButtons();
  }
}

function resetConversation(greet = false) {
  stopListening();
  stopSpeaking();
  history = [];

  const chat = document.getElementById('voice-demo-chat');
  if (chat) chat.innerHTML = '';

  if (greet) {
    history = [{ role: 'model', parts: [{ text: FIRST_GREETING }] }];
    appendBubble('assistant', FIRST_GREETING);
    const autoListen = document.getElementById('voice-demo-autolisten')?.checked !== false;
    speakText(FIRST_GREETING, () => {
      if (isCallActive && autoListen) {
        setTimeout(() => {
          if (isCallActive && !isSending) startListening();
        }, 350);
      }
    });
  } else {
    setStatus('Pulsa "Iniciar llamada" o escribe abajo', 'idle');
  }
}

function toggleCall() {
  if (isCallActive) {
    isCallActive = false;
    stopListening();
    stopSpeaking();
    setStatus('Llamada finalizada', 'idle');
    syncVoiceButtons();
    return;
  }

  isCallActive = true;
  syncVoiceButtons();
  resetConversation(true);
}

function openVoiceDemoModal() {
  document.getElementById('voice-demo-modal')?.classList.remove('hidden');
  loadSpanishVoice();
  syncVoiceButtons();
  if (history.length === 0) {
    resetConversation(false);
  }
}

function closeVoiceDemoModal() {
  isCallActive = false;
  stopListening();
  stopSpeaking();
  syncVoiceButtons();
  document.getElementById('voice-demo-modal')?.classList.add('hidden');
}

function syncButtonVisibility() {
  const isSuperadmin = getCurrentUserRole() === 'superadmin';
  document.getElementById('btn-voice-demo')?.classList.toggle('hidden', !isSuperadmin);
  if (!isSuperadmin) closeVoiceDemoModal();
}

export function initVoiceDemo() {
  if ('speechSynthesis' in window) {
    loadSpanishVoice();
    window.speechSynthesis.onvoiceschanged = loadSpanishVoice;
  }

  document.addEventListener('stores:updated', syncButtonVisibility);
  document.getElementById('btn-logout')?.addEventListener('click', () => {
    document.getElementById('btn-voice-demo')?.classList.add('hidden');
    closeVoiceDemoModal();
  });

  document.getElementById('btn-voice-demo')?.addEventListener('click', openVoiceDemoModal);
  document.getElementById('btn-voice-demo-close')?.addEventListener('click', closeVoiceDemoModal);
  document.getElementById('btn-voice-call-toggle')?.addEventListener('click', toggleCall);
  document.getElementById('btn-voice-reset')?.addEventListener('click', () => {
    isCallActive = false;
    syncVoiceButtons();
    resetConversation(false);
  });

  document.getElementById('btn-voice-mic')?.addEventListener('click', () => {
    if (isListening) {
      stopListening();
      setStatus(isCallActive ? 'En llamada' : 'En espera', 'idle');
    } else {
      startListening();
    }
  });

  document.getElementById('voice-demo-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('voice-demo-input');
    const val = input?.value.trim() || '';
    if (!val) return;
    input.value = '';
    sendUserMessage(val);
  });

  document.getElementById('voice-demo-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'voice-demo-modal') closeVoiceDemoModal();
  });
}