// El asistente de WhatsApp de principio a fin, con Meta, la IA y la base de datos de mentira
import { createHmac } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'secreto-de-meta';
let handler;
let work;
let sent; // lo que recibe el cliente
let calls; // lo que se pide a la base de datos
let session;
let reading; // lo que "entiende" la IA
let slots;
let bookResult;
let mine;
let sendStatus;
let count = 0;

const EMPTY = { intencion: 'reservar', fecha: '', turno: '', hora: '', personas: 0, nombre: '', ambiente: '', alergias: '', celebracion: '', notas: '', respuesta: '' };
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

async function post(payload, signature) {
  const raw = JSON.stringify(payload);
  const res = await handler(new Request('https://x/whatsapp', {
    method: 'POST', body: raw,
    headers: { 'x-hub-signature-256': signature ?? `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}` },
  }));
  await work;
  return res.status;
}
const message = (m) => ({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '99' }, messages: [{ id: `m${++count}`, from: '34655000111', ...m }] } }] }] });
const says = async (body, understood = {}) => {
  reading = { ...EMPTY, ...understood };
  await post(message({ type: 'text', text: { body } }));
  return sent.at(-1);
};
const taps = async (id) => {
  await post(message({ type: 'interactive', interactive: { button_reply: { id, title: id } } }));
  return sent.at(-1);
};
const asked = (name) => calls.filter((c) => c.name === name).map((c) => c.args);

beforeAll(async () => {
  const secrets = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'todo', WHATSAPP_TOKEN: 't', WHATSAPP_APP_SECRET: SECRET, WHATSAPP_VERIFY_TOKEN: 'palabra', GEMINI_API_KEY: 'g', WHATSAPP_ESPERA_MS: '1' };
  vi.stubGlobal('Deno', { env: { get: (k) => secrets[k] }, serve: (fn) => { handler = fn; } });
  vi.stubGlobal('EdgeRuntime', { waitUntil: (p) => { work = p; } });
  vi.stubGlobal('fetch', async (input, init) => {
    const url = new URL(input);
    const body = JSON.parse(init.body);
    if (url.hostname === 'graph.facebook.com') {
      if (sendStatus !== 200) return json({ error: { code: 190 } }, sendStatus);
      sent.push({ text: body.text?.body ?? body.interactive.body.text, buttons: body.interactive?.action.buttons.map((b) => b.reply), to: body.to });
      return json({});
    }
    if (url.hostname.startsWith('generativelanguage')) return reading === 'caída' ? json({}, 503) : json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reading) }] } }] });
    const name = url.pathname.split('/').pop();
    calls.push({ name, args: body });
    if (name === 'bot_recibir') { session.textos = [body.p_texto]; return json('nuevo'); }
    if (name === 'bot_tomar') return json(structuredClone(session));
    if (name === 'bot_guardar') { session = { paso: body.p_paso, memoria: body.p_memoria, textos: [] }; return new Response(null, { status: 204 }); }
    if (name === 'bot_disponibilidad') return json(slots[body.p_turno]);
    if (name === 'bot_crear_reserva') return json(bookResult);
    if (name === 'bot_mis_reservas') return json(mine);
    if (name === 'bot_cancelar') return json(true);
    return new Response(null, { status: 204 });
  });
  await import('../supabase/functions/whatsapp/index.ts');
});

beforeEach(() => {
  work = null; sent = []; calls = []; mine = []; sendStatus = 200;
  session = { paso: 'INICIO', memoria: {}, textos: [] };
  slots = {
    'Mediodía': { abierto: true, desde: '13:30', hasta: '16:00', zona: 'La Casona' },
    'Noche': { abierto: true, desde: '20:00', hasta: '23:00', zona: 'La Casona' },
  };
  bookResult = { ok: true, id: 7, zona: 'La Casona', estado: 'Confirmada' };
});

const FULL = { fecha: inDays(5), hora: '14:30', personas: 4, nombre: 'Eva' };

describe('entrada', () => {
  it('Meta comprueba la dirección con la palabra acordada', async () => {
    const get = (token) => handler(new Request(`https://x/w?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=123`));
    expect(await (await get('palabra')).text()).toBe('123');
    expect((await get('otra')).status).toBe(403);
  });

  it('no atiende nada que no venga firmado por Meta', async () => {
    const msg = message({ type: 'text', text: { body: 'hola' } });
    expect(await post(msg, 'sha256=' + '0'.repeat(64))).toBe(401);
    expect(await post(msg, '')).toBe(401);
    expect(calls).toEqual([]);
  });

  it('los avisos de "leído" no hacen nada', async () => {
    expect(await post({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x' }] } }] }] })).toBe(200);
    expect(calls).toEqual([]);
  });
});

describe('reservar', () => {
  it('de una vez: resume, y solo reserva al confirmar', async () => {
    const reply = await says('mesa para 4 el sábado a las 2 y media, Eva', FULL);
    expect(reply.text).toMatch(/asistente automático/);
    expect(reply.text).toMatch(/14:30[\s\S]*4 personas, a nombre de Eva/);
    expect(reply.buttons.map((b) => b.id)).toEqual(['confirmar', 'cambiar', 'dejarlo']);
    expect(asked('bot_crear_reserva')).toEqual([]);

    expect((await taps('confirmar')).text).toMatch(/^Reserva confirmada/);
    expect(asked('bot_crear_reserva')[0]).toMatchObject({ p_origen: 'WhatsApp', p_turno: 'Mediodía', p_hora: '14:30', p_personas: 4, p_telefono: '34655000111' });
    // Tocar otra vez el botón no repite la reserva
    await taps('confirmar');
    expect(asked('bot_crear_reserva')).toHaveLength(1);
  });

  it('pregunta lo que falta, de uno en uno', async () => {
    expect((await says('quiero reservar')).text).toMatch(/qué día/);
    expect((await says('el viernes', { fecha: inDays(5) })).text).toMatch(/comidas de 13:30 a 16:00 y cenas de 20:00 a 23:00/);
    expect((await says('a las 9', { hora: '21:00' })).text).toMatch(/Cuántas personas/i);
    expect((await says('4', { personas: 4 })).text).toMatch(/nombre/);
    expect((await says('Eva', { nombre: 'Eva' })).text).toMatch(/21:00/);
    expect((await says('sí', { intencion: 'otro', respuesta: 'si' })).text).toMatch(/confirmada/);
    expect(asked('bot_crear_reserva')[0].p_turno).toBe('Noche');
  });

  it('un "sí" con un cambio no confirma: vuelve a resumir', async () => {
    await says('mesa', FULL);
    const reply = await says('sí, pero seremos 6 y uno es celíaco', { respuesta: 'si', personas: 6, alergias: '1 celíaco' });
    expect(asked('bot_crear_reserva')).toEqual([]);
    expect(reply.text).toMatch(/6 personas[\s\S]*Alergias: 1 celíaco/);
  });

  it('un "sí" suelto sin nada a medias no reserva', async () => {
    await says('sí', { intencion: 'otro', respuesta: 'si' });
    await taps('confirmar');
    expect(asked('bot_crear_reserva')).toEqual([]);
  });

  it('día sin cenas, hora imposible, cerrado y completo', async () => {
    slots.Noche.abierto = false;
    expect((await says('cenar', { ...FULL, hora: '21:00' })).text).toMatch(/no hay cenas, pero sí comidas de 13:30/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    expect((await says('comer', { ...FULL, hora: '17:00' })).text).toMatch(/de 13:30 a 16:00/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    slots['Mediodía'].zona = null;
    expect((await says('comer', FULL)).text).toMatch(/no nos queda sitio/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    slots['Mediodía'].abierto = false;
    expect((await says('comer', FULL)).text).toMatch(/estamos cerrados/);
    expect(asked('bot_crear_reserva')).toEqual([]);
  });

  it('un grupo queda pendiente y se lo dice', async () => {
    bookResult.estado = 'Pendiente grupo';
    await says('somos 20', { ...FULL, personas: 20 });
    expect((await taps('confirmar')).text).toMatch(/pendiente/);
  });

  it('si la IA se inventa el formato, se pregunta en vez de reservar mal', async () => {
    expect((await says('x', { fecha: 'el sábado', hora: '25:99', personas: -3 })).text).toMatch(/qué día/);
    expect((await says('x', { fecha: '2020-01-01' })).text).toMatch(/tres meses/);
  });
});

describe('lo demás', () => {
  it('cancelar pide tocar cuál', async () => {
    mine = [{ id: 5, fecha: inDays(3), hora: '14:30', personas: 2, nombre: 'Eva' }];
    const reply = await says('no podemos ir', { intencion: 'cancelar' });
    expect(reply.buttons[0].id).toBe('cancelar:5');
    expect(reply.buttons[0].title.length).toBeLessThanOrEqual(20);
    expect(asked('bot_cancelar')).toEqual([]);
    expect((await taps('cancelar:5')).text).toMatch(/cancelada/);
    expect(asked('bot_cancelar')[0]).toMatchObject({ p_id: 5, p_telefono: '34655000111' });
  });

  it('lo que no sabe se lo pasa al equipo, una vez', async () => {
    await says('¿tenéis parking?', { intencion: 'persona' });
    await says('¿y wifi?', { intencion: 'persona' });
    expect(asked('bot_avisar')).toHaveLength(1);
    expect(asked('bot_avisar')[0].p_texto).toMatch(/34655000111.*parking/);
  });

  it('una nota de voz no lo rompe', async () => {
    await post(message({ type: 'audio' }));
    expect(sent.at(-1).text).toMatch(/solo entiendo mensajes escritos/);
  });

  it('si la IA cae, avisa al equipo y al cliente, y la caja negra no lleva datos', async () => {
    reading = 'caída';
    await post(message({ type: 'text', text: { body: 'Soy Eva' } }));
    expect(sent.at(-1).text).toMatch(/no puedo atenderte/);
    expect(asked('bot_avisar')).toHaveLength(1);
    expect(JSON.stringify(asked('app_logs'))).not.toMatch(/655000111|Eva/);
  });

  it('si caduca el token queda escrito en la caja negra', async () => {
    sendStatus = 401;
    await says('hola', { intencion: 'otro' });
    expect(asked('app_logs')[0].mensaje).toMatch(/token ha caducado/);
  });
});
