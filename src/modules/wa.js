// src/modules/wa.js — Simulador de flujos WhatsApp (modo vista previa segura)
import { zoneStore } from '../stores/ZoneStore.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { isValidPhone, cleanPhone } from '../utils/validation.js';

let waDraft = null;

export function initWA() {
  document.getElementById('btn-wa-simulator')?.addEventListener('click', openWaSimulator);
  document.getElementById('wa-persona')?.addEventListener('change', resetWaChat);

  document.addEventListener('modal:closed', (e) => {
    if (e.detail?.modal === 'wa') resetWaDraft();
  });

  const buttonsArea = document.getElementById('wa-buttons-area');
  buttonsArea?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-wa-action]');
    if (!btn) return;
    const action = btn.dataset.waAction;

    if (action === 'pax') waSelectPax(Number(btn.dataset.value));
    else if (action === 'time') waSelectTime(btn.dataset.value);
    else if (action === 'zone') waSelectZone(btn.dataset.value);
    else if (action === 'confirm') waFinishSimulation();
    else if (action === 'reset') resetWaChat();
    else if (action === 'anti-no-show') waSimulateAntiNoShow(btn.dataset.value === 'true');
    else if (action === 'rain-ack') addWaBubble('user', 'Perfecto, gracias por avisar tan rápido!');
  });

  buttonsArea?.addEventListener('submit', (e) => {
    if (e.target.id === 'wa-identity-form') waSubmitIdentity(e);
  });
}

function resetWaDraft() {
  const turno = zoneStore.currentTurno;
  waDraft = {
    name: '',
    phone: '',
    pax: 4,
    turno,
    time: turno === 'Mediodía' ? '14:30' : '21:30',
    zone: 'La Casona',
    status: 'Confirmada'
  };
}

function openWaSimulator() {
  document.getElementById('wa-modal')?.classList.remove('hidden');
  resetWaChat();
}

function addWaBubble(sender, text) {
  const body = document.getElementById('wa-chat-body');
  if (!body) return;
  const align = sender === 'user' ? 'justify-end' : 'justify-start';
  const bg = sender === 'user' ? 'bg-[#DCF8C6] text-stone-900' : 'bg-white text-stone-800';
  const safeText = sender === 'user' ? escapeHTML(text) : text;
  body.innerHTML += `
    <div class="flex ${align}">
      <div class="${bg} px-3 py-2 rounded-xl shadow-xs max-w-[88%] text-xs leading-relaxed">${safeText}</div>
    </div>
  `;
  body.scrollTop = body.scrollHeight;
}

function setWaButtons(buttons) {
  const area = document.getElementById('wa-buttons-area');
  if (!area) return;
  area.innerHTML = buttons.map(b => {
    const style = b.primary
      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-700'
      : 'bg-white hover:bg-emerald-50 text-emerald-800 border-emerald-300';
    const valAttr = b.value !== undefined ? ` data-value="${escapeHTML(String(b.value))}"` : '';
    return `<button type="button" data-wa-action="${escapeHTML(b.action)}"${valAttr} class="${style} border font-semibold text-xs px-3 py-1.5 rounded-full transition">${escapeHTML(b.label)}</button>`;
  }).join('');
}

function resetWaChat() {
  resetWaDraft();
  const persona = document.getElementById('wa-persona')?.value || 'nuevo';
  const body = document.getElementById('wa-chat-body');
  if (body) body.innerHTML = '';

  if (persona === 'nuevo') {
    waDraft.turno = 'Noche';
    waDraft.time = '21:30';
    addWaBubble('user', 'Hola, quiero reservar una mesa para esta noche.');
    setTimeout(() => {
      addWaBubble('bot', '¡Hola! Bienvenido a <strong>El Guerra</strong>. Para anotar la reserva, dime tu <strong>nombre y teléfono</strong>:');
      document.getElementById('wa-buttons-area').innerHTML = `
        <form id="wa-identity-form" class="w-full flex gap-1.5">
          <input type="text" id="wa-input-name" required placeholder="Tu nombre" class="flex-1 border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white" />
          <input type="tel" id="wa-input-phone" required placeholder="Teléfono" class="w-28 border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs font-mono bg-white" />
          <button type="submit" class="bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs">Enviar</button>
        </form>
      `;
    }, 150);
  } else if (persona === 'habitual') {
    waDraft.name = 'Carlos Ruiz';
    waDraft.phone = '611222333';
    waDraft.pax = 6;
    waDraft.turno = 'Mediodía';
    waDraft.time = '14:30';
    waDraft.zone = 'La Casona';
    addWaBubble('user', 'Hola, buenas! Quería reservar para hoy al mediodía, somos 6.');
    setTimeout(() => {
      addWaBubble('bot', `¡Hola de nuevo, <strong>${escapeHTML(waDraft.name)}</strong>! Tu salón habitual es <strong>${escapeHTML(waDraft.zone)}</strong>. ¿Dónde prefieres sentarte hoy?`);
      setWaButtons([
        { label: `${waDraft.zone} (14:30)`, action: 'zone', value: waDraft.zone },
        { label: 'Cambiar a Terraza', action: 'zone', value: 'Terraza' }
      ]);
    }, 150);
  } else if (persona === 'grupo') {
    waDraft.name = 'Peña Granada';
    waDraft.phone = '655443322';
    waDraft.pax = 16;
    waDraft.turno = 'Mediodía';
    waDraft.time = '14:30';
    waDraft.zone = 'Salón Andalucía';
    waDraft.status = 'Pendiente grupo';
    addWaBubble('user', 'Buenas tardes, somos un grupo de 16 personas para comer hoy.');
    setTimeout(() => {
      addWaBubble('bot', 'Al ser un grupo de <strong>16 personas</strong>, preparamos un montaje especial sujeto a revisión del encargado. ¿Qué salón preferís?');
      setWaButtons([
        { label: 'Salón Andalucía (14:30)', action: 'zone', value: 'Salón Andalucía' },
        { label: 'La Casona (14:30)', action: 'zone', value: 'La Casona' }
      ]);
    }, 150);
  } else if (persona === 'anti_no_show') {
    addWaBubble('bot', '📅 <strong>Recordatorio El Guerra:</strong> Hola, te recordamos tu reserva de hoy. Por favor confírmanos si asistís:');
    setWaButtons([
      { label: '✅ Sí, asistimos', action: 'anti-no-show', value: 'true' },
      { label: '❌ Cancelar mesa', action: 'anti-no-show', value: 'false' }
    ]);
  } else if (persona === 'aviso_lluvia') {
    addWaBubble('bot', '🌧️ <strong>Aviso Meteorológico El Guerra:</strong> Debido a la lluvia en Granada hemos cerrado las zonas exteriores y trasladado tu mesa a <strong>Salón Andalucía (Interior)</strong> manteniendo tu hora.');
    setWaButtons([
      { label: '👍 Perfecto, gracias', action: 'rain-ack' }
    ]);
  }
}

function waSubmitIdentity(e) {
  e.preventDefault();
  const name = document.getElementById('wa-input-name').value.trim();
  const phone = cleanPhone(document.getElementById('wa-input-phone').value);
  if (!isValidPhone(phone)) {
    showToast('Introduce un teléfono válido (9 a 15 dígitos)', true);
    return;
  }
  waDraft.name = name;
  waDraft.phone = phone;
  addWaBubble('user', `Soy ${waDraft.name} (${waDraft.phone}).`);
  setTimeout(() => {
    addWaBubble('bot', `Encantado, <strong>${escapeHTML(waDraft.name)}</strong>. ¿Para cuántas personas sería la mesa?`);
    setWaButtons([
      { label: '2 personas', action: 'pax', value: 2 },
      { label: '4 personas', action: 'pax', value: 4 },
      { label: '6 personas', action: 'pax', value: 6 }
    ]);
  }, 150);
}

function waSelectPax(pax) {
  waDraft.pax = pax;
  addWaBubble('user', `Somos ${pax} personas.`);
  setTimeout(() => {
    addWaBubble('bot', `Genial (${pax} pax). ¿A qué hora os viene mejor cenar?`);
    setWaButtons([
      { label: '21:00', action: 'time', value: '21:00' },
      { label: '21:30', action: 'time', value: '21:30' },
      { label: '22:00', action: 'time', value: '22:00' }
    ]);
  }, 150);
}

function waSelectTime(time) {
  waDraft.time = time;
  addWaBubble('user', `A las ${time}.`);
  setTimeout(() => {
    addWaBubble('bot', '¿Dónde preferís sentaros hoy?');
    setWaButtons([
      { label: 'La Casona (Interior)', action: 'zone', value: 'La Casona' },
      { label: 'Salón Andalucía', action: 'zone', value: 'Salón Andalucía' },
      { label: 'Terraza (Exterior)', action: 'zone', value: 'Terraza' }
    ]);
  }, 150);
}

function waSelectZone(zone) {
  waDraft.zone = zone;
  addWaBubble('user', `En ${zone}.`);
  setTimeout(() => {
    addWaBubble('bot', `
      <div class="border border-emerald-200 bg-emerald-50/70 rounded-lg p-2 space-y-1">
        <p class="font-bold text-emerald-950">📋 Resumen simulado:</p>
        <p><strong>Cliente:</strong> ${escapeHTML(waDraft.name)} (${escapeHTML(waDraft.phone)})</p>
        <p><strong>Turno / Hora:</strong> ${escapeHTML(waDraft.turno)} · ${escapeHTML(waDraft.time)}</p>
        <p><strong>Comensales:</strong> ${waDraft.pax} pax</p>
        <p><strong>Salón:</strong> ${escapeHTML(waDraft.zone)}</p>
      </div>
      <p class="mt-1.5 text-[11px] text-stone-500">Vista previa segura: no altera las reservas reales de recepción.</p>
    `);
    setWaButtons([
      { label: '✅ Simular confirmación', action: 'confirm', primary: true },
      { label: '🔄 Nueva simulación', action: 'reset', primary: false }
    ]);
  }, 150);
}

function waFinishSimulation() {
  const { name, time, zone, status } = waDraft;
  resetWaDraft();
  addWaBubble('bot', status === 'Confirmada'
    ? `✅ <strong>[SIMULACIÓN] Reserva de ${escapeHTML(name)} confirmada</strong> para las <strong>${escapeHTML(time)}</strong> en <strong>${escapeHTML(zone)}</strong>.`
    : `⏳ <strong>[SIMULACIÓN] Solicitud de ${escapeHTML(name)} marcada como Pendiente de Grupo.</strong>`);
  setWaButtons([{ label: '🔄 Probar otro flujo', action: 'reset', primary: true }]);
  showToast('Simulación completada (sin modificar reservas reales)');
}

function waSimulateAntiNoShow(confirmed) {
  if (confirmed) {
    addWaBubble('user', '✅ Sí, asistimos');
    addWaBubble('bot', '¡Estupendo! Confirmación registrada en la simulación.');
  } else {
    addWaBubble('user', '❌ Cancelar mesa');
    addWaBubble('bot', 'Cancelación simulada (no se ha tocado ninguna reserva real).');
  }
  setWaButtons([{ label: '🔄 Probar otro mensaje', action: 'reset', primary: false }]);
}