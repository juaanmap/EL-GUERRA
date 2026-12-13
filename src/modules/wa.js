// src/modules/wa.js
import { bookingStore } from '../stores/BookingStore.js';
import { zoneStore } from '../stores/ZoneStore.js';
import { getDB } from './auth.js';
import { showToast, escapeHTML } from '../utils/dom.js';
import { normalizeTime, getLocalDateString } from '../utils/date.js';
import { TENANT_ID } from '../config.js';
import { setTurno } from './bookings.js';

let waDraft = null;

export function initWA() {
  setupWAModal();
}

function setupWAModal() {
  document.getElementById('wa-persona')?.addEventListener('change', resetWaChat);
  document.querySelector('[onclick="openWaSimulator()"]')?.addEventListener('click', openWaSimulator);
  document.querySelector('[onclick="closeWaSimulator()"]')?.addEventListener('click', closeWaSimulator);
}

function resetWaDraft() {
  waDraft = {
    name: '', phone: '', pax: 4, turno: zoneStore.currentTurno,
    time: zoneStore.currentTurno === 'Mediodía' ? '14:30' : '21:30',
    zone: 'La Casona', status: 'Confirmada', notes: 'Vía WhatsApp'
  };
}

function openWaSimulator() {
  document.getElementById('wa-modal').classList.remove('hidden');
  resetWaChat();
}

function closeWaSimulator() {
  resetWaDraft();
  document.getElementById('wa-modal').classList.add('hidden');
}

function addWaBubble(sender, text) {
  const body = document.getElementById('wa-chat-body');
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
  document.getElementById('wa-buttons-area').innerHTML = buttons.map(b => {
    const style = b.primary
      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-700'
      : 'bg-white hover:bg-emerald-50 text-emerald-800 border-emerald-300';
    const zoneAttr = b.zone ? ` data-zone="${escapeHTML(b.zone)}"` : '';
    return `<button type="button"${zoneAttr} onclick="${b.action}" class="${style} border font-semibold text-xs px-3 py-1.5 rounded-full transition">${b.label}</button>`;
  }).join('');
}

function resetWaChat() {
  resetWaDraft();
  const persona = document.getElementById('wa-persona').value;
  document.getElementById('wa-chat-body').innerHTML = '';

  if (persona === 'nuevo') {
    waDraft.turno = 'Noche'; waDraft.time = '21:30';
    addWaBubble('user', 'Hola, quiero reservar una mesa para esta noche.');
    setTimeout(() => {
      addWaBubble('bot', '¡Hola! Bienvenido a <strong>El Guerra</strong>. Para anotar la reserva, dime tu <strong>nombre y teléfono</strong>:');
      document.getElementById('wa-buttons-area').innerHTML = `
        <form onsubmit="waSubmitIdentity(event)" class="w-full flex gap-1.5">
          <input type="text" id="wa-input-name" required placeholder="Tu nombre" class="flex-1 border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs bg-white" />
          <input type="tel" id="wa-input-phone" required placeholder="Teléfono" class="w-28 border border-stone-300 rounded-lg px-2.5 py-1.5 text-xs font-mono bg-white" />
          <button type="submit" class="bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs">Enviar</button>
        </form>
      `;
    }, 200);
  } else if (persona === 'habitual') {
    const habitual = { name: 'Carlos Ruiz', phone: '611222333', favZone: 'La Casona' };
    waDraft.name = habitual.name; waDraft.phone = habitual.phone; waDraft.pax = 6;
    waDraft.turno = 'Mediodía'; waDraft.time = '14:30'; waDraft.zone = habitual.favZone;
    waDraft.notes = 'Habitual · Vía WhatsApp';
    addWaBubble('user', 'Hola, buenas! Quería reservar para hoy al mediodía, somos 6.');
    setTimeout(() => {
      addWaBubble('bot', `¡Hola de nuevo, <strong>${escapeHTML(waDraft.name)}</strong>! Tu salón habitual es <strong>${escapeHTML(waDraft.zone)}</strong>. ¿Dónde prefieres sentarte hoy?`);
      setWaButtons([
        { label: `${waDraft.zone} (14:30)`, action: 'waSelectZoneFromBtn(this)', zone: waDraft.zone },
        { label: 'Cambiar a Terraza', action: 'waSelectZoneFromBtn(this)', zone: 'Terraza' }
      ]);
    }, 200);
  } else if (persona === 'grupo') {
    waDraft.name = 'Peña Granada'; waDraft.phone = '655443322'; waDraft.pax = 16;
    waDraft.turno = 'Mediodía'; waDraft.time = '14:30'; waDraft.zone = 'Salón Andalucía';
    waDraft.status = 'Pendiente grupo'; waDraft.notes = 'Grupo grande desde bot WA';
    addWaBubble('user', 'Buenas tardes, somos un grupo de 16 personas para comer hoy.');
    setTimeout(() => {
      addWaBubble('bot', 'Al ser un grupo de <strong>16 personas</strong>, preparamos un montaje especial sujeto a revisión del encargado. ¿Qué salón preferís?');
      setWaButtons([
        { label: 'Salón Andalucía (14:30)', action: 'waSelectZoneFromBtn(this)', zone: 'Salón Andalucía' },
        { label: 'La Casona (14:30)', action: 'waSelectZoneFromBtn(this)', zone: 'La Casona' }
      ]);
    }, 200);
  } else if (persona === 'anti_no_show') {
    addWaBubble('bot', '📅 <strong>Recordatorio El Guerra:</strong> Hola, te recordamos tu reserva de hoy. Para evitar mesas vacías, por favor confírmanos si asistís:');
    setWaButtons([
      { label: '✅ Sí, asistimos', action: 'waSimulateAntiNoShow(true)' },
      { label: '❌ Cancelar mesa', action: 'waSimulateAntiNoShow(false)' }
    ]);
  } else if (persona === 'aviso_lluvia') {
    addWaBubble('bot', '🌧️ <strong>Aviso Meteorológico El Guerra:</strong> Hola, debido a la lluvia en Granada hemos cerrado las zonas exteriores y trasladado tu mesa a <strong>Salón Andalucía (Interior)</strong> manteniendo tu hora.');
    setWaButtons([
      { label: '👍 Perfecto, gracias', action: "addWaBubble('user', 'Perfecto, gracias por avisar tan rápido!')" }
    ]);
  }
}

function waSubmitIdentity(e) {
  e.preventDefault();
  const name = document.getElementById('wa-input-name').value.trim();
  const phone = document.getElementById('wa-input-phone').value.replace(/\s+/g, '');
  if (!/^\+?\d{9,15}$/.test(phone)) { showToast('Introduce un teléfono válido (9 a 15 dígitos)', true); return; }
  waDraft.name = name; waDraft.phone = phone;
  addWaBubble('user', `Soy ${escapeHTML(waDraft.name)} (${escapeHTML(waDraft.phone)}).`);
  setTimeout(() => {
    addWaBubble('bot', `Encantado, <strong>${escapeHTML(waDraft.name)}</strong>. ¿Para cuántas personas sería la mesa?`);
    setWaButtons([
      { label: '2 personas', action: 'waSelectPax(2)' },
      { label: '4 personas', action: 'waSelectPax(4)' },
      { label: '6 personas', action: 'waSelectPax(6)' }
    ]);
  }, 200);
}

function waSelectPax(pax) {
  waDraft.pax = pax;
  addWaBubble('user', `Somos ${pax} personas.`);
  setTimeout(() => {
    addWaBubble('bot', `Genial (${pax} pax). ¿A qué hora os viene mejor cenar?`);
    setWaButtons([
      { label: '21:00', action: "waSelectTime('21:00')" },
      { label: '21:30', action: "waSelectTime('21:30')" },
      { label: '22:00', action: "waSelectTime('22:00')" }
    ]);
  }, 200);
}

function waSelectTime(time) {
  waDraft.time = time;
  addWaBubble('user', `A las ${time}.`);
  setTimeout(() => {
    addWaBubble('bot', '¿Dónde preferís sentaros hoy?');
    setWaButtons([
      { label: 'La Casona (Interior)', action: 'waSelectZoneFromBtn(this)', zone: 'La Casona' },
      { label: 'Salón Andalucía', action: 'waSelectZoneFromBtn(this)', zone: 'Salón Andalucía' },
      { label: 'Terraza (Exterior)', action: 'waSelectZoneFromBtn(this)', zone: 'Terraza' }
    ]);
  }, 200);
}

function waSelectZoneFromBtn(btn) {
  const zone = btn?.dataset?.zone || 'La Casona';
  waSelectZone(zone);
}

function waSelectZone(zone) {
  waDraft.zone = zone;
  addWaBubble('user', `En ${escapeHTML(zone)}.`);
  setTimeout(() => {
    addWaBubble('bot', `
      <div class="border border-emerald-200 bg-emerald-50/70 rounded-lg p-2 space-y-1">
        <p class="font-bold text-emerald-950">📋 Resumen generado:</p>
        <p><strong>Cliente:</strong> ${escapeHTML(waDraft.name)} (${escapeHTML(waDraft.phone)})</p>
        <p><strong>Turno / Hora:</strong> ${escapeHTML(waDraft.turno)} · ${escapeHTML(waDraft.time)}</p>
        <p><strong>Comensales:</strong> ${waDraft.pax} pax</p>
        <p><strong>Salón:</strong> ${escapeHTML(waDraft.zone)}</p>
      </div>
      <p class="mt-1.5">Pulsa abajo para añadir esta reserva al cuadrante:</p>
    `);
    setWaButtons([
      { label: '✅ Añadir Reserva', action: 'waConfirmAndSaveDraft()', primary: true },
      { label: '🔄 Nueva simulación', action: 'resetWaChat()', primary: false }
    ]);
  }, 200);
}

async function waConfirmAndSaveDraft() {
  const fecha = document.getElementById('service-date').value;

  const tempId = Date.now();
  const newBooking = {
    id: tempId, turno: waDraft.turno, time: normalizeTime(waDraft.time),
    name: waDraft.name, phone: waDraft.phone, pax: waDraft.pax,
    zone: waDraft.zone, status: waDraft.status, origin: 'WhatsApp',
    waConfirmed: waDraft.status === 'Confirmada', notes: waDraft.notes
  };
  bookingStore.addBooking(newBooking);

  const db = getDB();
  const { data, error } = await db.from('reservas').insert({
    tenant_id: TENANT_ID, fecha, turno: waDraft.turno, hora: waDraft.time,
    nombre: waDraft.name, telefono: waDraft.phone, personas: waDraft.pax,
    zona: waDraft.zone, estado: waDraft.status, origen: 'WhatsApp',
    confirmada_wa: waDraft.status === 'Confirmada', notas: waDraft.notes
  }).select('id').single();

  if (error) {
    bookingStore.removeBooking(tempId);
    showToast('Error guardando reserva WhatsApp: ' + error.message, true);
    return;
  }

  const inserted = bookingStore.getById(tempId);
  if (inserted) inserted.id = data.id;

  const savedName = waDraft.name, savedTime = waDraft.time, savedZone = waDraft.zone;
  const savedTurno = waDraft.turno, savedStatus = waDraft.status;

  resetWaDraft();
  setTurno(savedTurno);
  addWaBubble('bot', savedStatus === 'Confirmada'
    ? `✅ <strong>¡Reserva de ${escapeHTML(savedName)} añadida!</strong> Te esperamos a las <strong>${escapeHTML(savedTime)}</strong> en <strong>${escapeHTML(savedZone)}</strong>.`
    : `⏳ <strong>Solicitud de ${escapeHTML(savedName)} añadida como Pendiente de Grupo.</strong>`);
  setWaButtons([{ label: '+ Generar otra reserva WA', action: 'resetWaChat()', primary: true }]);
  showToast(`Reserva de ${savedName} añadida desde WhatsApp`);
}

async function waSimulateAntiNoShow(confirmed) {
  if (confirmed) {
    addWaBubble('user', '✅ Sí, asistimos');
    addWaBubble('bot', '¡Estupendo! Confirmación registrada en la simulación (sin modificar reservas reales de sala).');
  } else {
    addWaBubble('user', '❌ Cancelar mesa');
    addWaBubble('bot', 'Cancelación simulada en el chat (no se ha borrado ninguna reserva real del cuadrante).');
  }
  setWaButtons([{ label: '🔄 Probar otro mensaje', action: 'resetWaChat()', primary: false }]);
}

// Expose globally
window.openWaSimulator = openWaSimulator;
window.closeWaSimulator = closeWaSimulator;
window.resetWaChat = resetWaChat;
window.waSubmitIdentity = waSubmitIdentity;
window.waSelectPax = waSelectPax;
window.waSelectTime = waSelectTime;
window.waSelectZoneFromBtn = waSelectZoneFromBtn;
window.waSelectZone = waSelectZone;
window.waConfirmAndSaveDraft = waConfirmAndSaveDraft;
window.waSimulateAntiNoShow = waSimulateAntiNoShow;
window.addWaBubble = addWaBubble;
window.setWaButtons = setWaButtons;