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
let sendCode;
let busyTurns;
let asksAI;
let role;
let inbox;
let group;
let chatRow;
let sendSubcode;
let graphCalls;
let graphFails;
let topics;
let asked2AI;
let lunaAsks; // lo que se manda a OpenAI
let lunaFails;
let voice; // la nota de voz que da Meta
let downloads; // a dónde se pide, y con qué clave
let marks; // leído y escribiendo
const secrets = {};

const EMPTY = { intencion: 'reservar', fecha: '', turno: '', hora: '', personas: 0, nombre: '', ambiente: '', alergias: '', celebracion: '', notas: '', respuesta: '', reserva_fecha: '', temas: [] };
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
  Object.assign(secrets, { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'todo', WHATSAPP_TOKEN: 't', WHATSAPP_APP_SECRET: SECRET, WHATSAPP_VERIFY_TOKEN: 'palabra', GEMINI_API_KEY: 'g', WHATSAPP_ESPERA_MS: '1', WHATSAPP_REINTENTO_MS: '1', SUPABASE_ANON_KEY: 'anon' });
  vi.stubGlobal('Deno', { env: { get: (k) => secrets[k] }, serve: (fn) => { handler = fn; } });
  vi.stubGlobal('EdgeRuntime', { waitUntil: (p) => { work = p; } });
  vi.stubGlobal('fetch', async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/v25.0/audio1') return voice.info === 200 ? json({ url: voice.url, file_size: voice.size, mime_type: 'audio/ogg; codecs=opus' }) : json({}, voice.info);
    if (url.pathname === '/nota') { downloads.push({ host: url.hostname, clave: init.headers.Authorization }); return new Response(new Uint8Array([1, 2, 3])); }
    if (url.pathname === '/auth/v1/user') return json({ id: 'u1' });
    if (url.pathname.endsWith('/perfiles')) return json([{ rol: role, tenant_id: 'el-guerra-granada' }]);
    if (url.pathname.endsWith('/reservas')) { calls.push({ name: 'leer', args: url.search }); return json(group); }
    if (url.pathname.endsWith('/asistente_respuestas')) return json(topics);
    if (url.pathname.endsWith('/whatsapp_sesiones')) return json(chatRow);
    if (url.hostname === 'graph.facebook.com' && !url.pathname.endsWith('/messages')) {
      const what = `${init.method} ${url.pathname.replace('/v25.0/', '')}${url.searchParams.has('appsecret_proof') ? ' clave' : ''}${init.body ? ' dirección' : ''}`;
      graphCalls.push({ what, body: init.body && JSON.parse(init.body) });
      if (what === graphFails) return json({ error: { message: 'No', code: 100 } }, 400);
      return json({ id: '1', name: 'ElGuerra', data: [{ display_phone_number: '+1 555' }], success: true });
    }
    const body = JSON.parse(init.body);
    if (body.status === 'read') { marks.push(body); return json({}); }
    if (url.hostname === 'graph.facebook.com') {
      if (sendStatus !== 200) return json({ error: { code: sendCode, error_subcode: sendSubcode } }, sendStatus);
      if (body.type === 'reaction') { sent.push({ reaction: body.reaction }); return json({}); }
      sent.push({ text: body.text?.body ?? body.interactive.body.text, buttons: body.interactive?.action.buttons.map((b) => b.reply), to: body.to });
      return json({});
    }
    if (url.hostname === 'api.openai.com') {
      lunaAsks.push(body);
      if (lunaFails) return json({ error: { code: lunaFails } }, 429);
      return json({ choices: [{ message: { content: JSON.stringify(reading) } }], usage: { prompt_tokens: 1500, completion_tokens: 90 } });
    }
    if (body.contents?.[0].parts[0].inlineData) { voice.sent = body.contents[0].parts[0].inlineData; return voice.fails ? json({}, 503) : json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ texto: voice.says }) }] } }] }); }
    if (url.hostname.startsWith('generativelanguage')) { asksAI++; asked2AI = JSON.parse(body.contents[0].parts[0].text); }
    if (url.hostname.startsWith('generativelanguage')) return reading === 'caída' ? json({}, 503) : reading === 'sin saldo' ? json({}, 402) : json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reading) }] } }] });
    const name = url.pathname.split('/').pop();
    calls.push({ name, args: body });
    if (name === 'bot_recibir') { session.textos = [body.p_texto]; return json(inbox); }
    if (name === 'bot_tomar' && busyTurns-- > 0) return json({ ocupado: true });
    if (name === 'bot_tomar') return json(structuredClone(session));
    if (name === 'bot_guardar') { session = { paso: body.p_paso, memoria: body.p_memoria, textos: [] }; return new Response(null, { status: 204 }); }
    if (name === 'bot_cambiar') return json(bookResult);
    if (name === 'bot_disponibilidad' || name === 'bot_disponibilidad_cambio') return json(slots[body.p_turno]);
    if (name === 'bot_crear_reserva') return json(bookResult);
    if (name === 'bot_mis_reservas') return json(mine);
    if (name === 'bot_cancelar') return json(true);
    return new Response(null, { status: 204 });
  });
  await import('../supabase/functions/whatsapp/index.ts');
});

beforeEach(() => {
  delete secrets.WHATSAPP_IA; secrets.OPENAI_API_KEY = 'o'; lunaAsks = []; lunaFails = '';
  voice = { info: 200, url: 'https://lookaside.fbsbx.com/nota', size: 20_000, says: '' }; downloads = []; marks = [];
  work = null; sent = []; calls = []; mine = []; sendStatus = 200; sendCode = 190; busyTurns = 0; asksAI = 0; role = 'superadmin'; inbox = 'nuevo'; sendSubcode = undefined; graphCalls = []; graphFails = ''; topics = [];
  group = [{ fecha: inDays(5), hora: '14:30:00', personas: 16, zona: 'La Casona', telefono: '655000111' }];
  chatRow = [{ telefono: '34655000111', updated_at: new Date().toISOString(), datos: { memoria: { linea: '99' } } }];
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
    // Solo queda una línea en la caja negra, por si la clave es de otra app
    expect(calls.map((c) => c.name)).toEqual(['app_logs']);
    expect(calls[0].args.mensaje).toMatch(/WHATSAPP_APP_SECRET es de otra app/);
  });

  it('los avisos de "leído" no hacen nada', async () => {
    expect(await post({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x' }] } }] }] })).toBe(200);
    expect(calls).toEqual([]);
  });
});

describe('reservar', () => {
  it('el primer mensaje enlaza el aviso de privacidad, si está puesto', async () => {
    expect((await says('hola')).text).not.toMatch(/Más información/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    secrets.AVISO_PRIVACIDAD = 'https://guerra.es/privacidad';
    expect((await says('hola')).text).toMatch(/gestionar la reserva\. Más información: https:\/\/guerra\.es\/privacidad/);
    delete secrets.AVISO_PRIVACIDAD;
  });

  it('de una vez: resume, y solo reserva al confirmar', async () => {
    const reply = await says('mesa para 4 el sábado a las 2 y media, Eva', FULL);
    expect(reply.text).toMatch(/asistente virtual/);
    expect(reply.text).toMatch(/14:30[\s\S]*4 personas, a nombre de Eva/);
    expect(reply.buttons.map((b) => b.id)).toEqual(['confirmar', 'cambiar', 'dejarlo']);
    expect(asked('bot_crear_reserva')).toEqual([]);

    expect((await taps('confirmar')).text).toMatch(/^Su reserva está confirmada/);
    expect(asked('bot_crear_reserva')[0]).toMatchObject({ p_origen: 'WhatsApp', p_turno: 'Mediodía', p_hora: '14:30', p_personas: 4, p_telefono: '34655000111' });
    // Tocar otra vez el botón no repite la reserva
    await taps('confirmar');
    expect(asked('bot_crear_reserva')).toHaveLength(1);
  });

  it('pide junto todo lo que falta: tres mensajes por reserva', async () => {
    const first = (await says('quiero mesa el viernes', { fecha: inDays(5) })).text;
    expect(first).toMatch(/comidas de 13:30 a 16:00 y cenas de 20:00 a 23:00\. Indíqueme, por favor, la hora, cuántas personas serán y a nombre de quién va la reserva\. Si hay alguna alergia/);
    expect((await says('a las 9, 4, Eva', { hora: '21:00', personas: 4, nombre: 'Eva' })).text).toMatch(/resumen[\s\S]*21:00/);
    expect((await says('sí', { intencion: 'otro', respuesta: 'si' })).text).toMatch(/confirmada/);
    expect(asked('bot_crear_reserva')[0].p_turno).toBe('Noche');
    expect(sent).toHaveLength(3);
  });

  it('si solo falta una cosa, pregunta solo esa', async () => {
    expect((await says('quiero reservar')).text).toMatch(/el día, la hora, cuántas personas serán y a nombre de quién/);
    expect((await says('el viernes a las 9, 4', { fecha: inDays(5), hora: '21:00', personas: 4 })).text).toBe('¿A nombre de quién hago la reserva?');
  });

  it('lleno en un turno: ofrece el otro sin que lo pidan', async () => {
    slots.Noche.zona = null;
    expect((await says('cena para 4', { ...FULL, hora: '21:00' })).text).toMatch(/no queda sitio para 4 personas en ese turno\. Sí queda en comidas de 13:30 a 16:00/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    // Sin turno, solo ofrece donde caben
    const reply = await says('mesa para 4', { ...FULL, hora: '' });
    expect(reply.text).toMatch(/aceptamos reservas de 13:30 a 16:00/);
    expect(reply.text).not.toMatch(/cenas/);
  });

  it('a un "gracias" o "vale" de despedida, un pulgar arriba, que no se cobra', async () => {
    await says('mesa', FULL);
    await taps('confirmar');
    for (const bye of ['Gracias!', 'vale, muchas gracias', 'ok']) {
      expect(await says(bye, {})).toEqual({ reaction: { message_id: `m${count}`, emoji: '\u{1F44D}' } });
    }
    expect(asksAI).toBe(1);
    // Con una pregunta en el aire, un "vale" sí necesita respuesta; y con el resumen delante, confirma
    session = { paso: 'INICIO', memoria: { saludado: true, pregunta: '¿Desea reservar mesa?' }, textos: [] };
    expect((await says('vale', {})).text).toMatch(/indíqueme día/);
    await says('mesa', FULL);
    expect((await says('vale', {})).text).toMatch(/confirmada/);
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
    expect((await says('cenar', { ...FULL, hora: '21:00' })).text).toMatch(/no ofrecemos cenas, pero sí comidas de 13:30/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    expect((await says('comer', { ...FULL, hora: '17:00' })).text).toMatch(/de 13:30 a 16:00/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    slots['Mediodía'].zona = null;
    expect((await says('comer', FULL)).text).toMatch(/no queda sitio/);
    session = { paso: 'INICIO', memoria: {}, textos: [] };
    slots['Mediodía'].abierto = false;
    expect((await says('comer', FULL)).text).toMatch(/permanecerá cerrado/);
    expect(asked('bot_crear_reserva')).toEqual([]);
  });

  it('un grupo queda pendiente y se lo dice', async () => {
    bookResult.estado = 'Pendiente grupo';
    await says('somos 20', { ...FULL, personas: 20 });
    expect((await taps('confirmar')).text).toMatch(/pendiente/);
  });

  it('si la IA se inventa el formato, se pregunta en vez de reservar mal', async () => {
    expect((await says('x', { fecha: 'el sábado', hora: '25:99', personas: -3 })).text).toMatch(/el día, la hora, cuántas personas/);
    expect((await says('x', { fecha: '2020-01-01' })).text).toMatch(/tres meses/);
  });
});

describe('lo demás', () => {
  const eva = (o) => ({ id: 5, fecha: inDays(3), turno: 'Mediodía', hora: '14:30', personas: 2, nombre: 'Eva', zona: 'Terraza', estado: 'Confirmada', alergias: 'gluten', ...o });

  it('cancelar pide confirmarlo', async () => {
    mine = [eva()];
    const reply = await says('no podemos ir', { intencion: 'cancelar' });
    expect(reply.buttons.map((b) => b.id)).toEqual(['cancelar:5', 'mantener']);
    expect(asked('bot_cancelar')).toEqual([]);
    expect((await says('sí', {})).text).toMatch(/ha quedado cancelada/);
    expect(asked('bot_cancelar')[0]).toMatchObject({ p_id: 5, p_telefono: '34655000111' });
  });

  it('con un "no" se mantiene', async () => {
    mine = [eva()];
    await says('cancela', { intencion: 'cancelar' });
    expect((await says('no', {})).text).toMatch(/se mantiene/);
    await says('sí', {});
    expect(asked('bot_cancelar')).toEqual([]);
  });

  it('con varias reservas pregunta cuál, y si dice el día va directo', async () => {
    mine = [eva(), eva({ id: 6, fecha: inDays(4) })];
    const reply = await says('cancela', { intencion: 'cancelar' });
    expect(reply.buttons.map((b) => b.id)).toEqual(['anular:5', 'anular:6']);
    expect(reply.buttons.every((b) => b.title.length <= 20)).toBe(true);
    expect((await taps('anular:6')).buttons[0].id).toBe('cancelar:6');
    expect((await says('la del otro día', { intencion: 'cancelar', reserva_fecha: inDays(3) })).buttons[0].id).toBe('cancelar:5');
  });

  it('enseña en qué salón está cada una', async () => {
    mine = [eva(), eva({ id: 6, zona: 'La Casona', personas: 16, estado: 'Pendiente grupo' })];
    expect((await says('en qué salón tengo cada una', { intencion: 'ver' })).text).toMatch(/Terraza[\s\S]*La Casona[\s\S]*pendiente de que la confirme/);
  });

  it('cambia la hora de una reserva, con su resumen y su sí', async () => {
    mine = [eva(), eva({ id: 6, fecha: inDays(4) })];
    expect((await says('quiero modificar la hora de la del viernes', { intencion: 'cambiar', reserva_fecha: inDays(4) })).text).toMatch(/Qué desea cambiar/);
    const reply = await says('a las 3 y media', { hora: '15:30' });
    expect(reply.text).toMatch(/quedaría así:[\s\S]*15:30[\s\S]*Alergias: gluten/);
    expect(asked('bot_cambiar')).toEqual([]);
    expect((await taps('confirmar')).text).toMatch(/ha quedado modificada/);
    expect(asked('bot_cambiar')[0]).toMatchObject({ p_id: 6, p_hora: '15:30', p_fecha: inDays(4), p_personas: 2 });
    expect(asked('bot_crear_reserva')).toEqual([]);
  });

  it('si llueve, pasa dentro la que elija', async () => {
    mine = [eva(), eva({ id: 6, fecha: inDays(4) })];
    expect((await says('llueve, puede cambiarse de salón?', { intencion: 'cambiar', ambiente: 'Interior' })).buttons.map((b) => b.id)).toEqual(['cual:5', 'cual:6']);
    expect((await taps('cual:6')).text).toMatch(/quedaría así/);
    expect(asked('bot_disponibilidad_cambio').at(-1)).toMatchObject({ p_id: 6, p_ambiente: 'Interior' });
  });

  it('dejar el cambio no toca la reserva', async () => {
    mine = [eva()];
    await says('mejor 5', { intencion: 'cambiar', personas: 5 });
    expect((await taps('dejarlo')).text).toMatch(/sigue como estaba/);
    expect(asked('bot_cambiar')).toEqual([]);
  });

  it('una alergia nueva se suma a la que había', async () => {
    mine = [eva()];
    expect((await says('otro es alérgico al marisco', { intencion: 'cambiar', alergias: 'marisco' })).text).toMatch(/Alergias: gluten, marisco/);
  });

  it('contesta con lo que ha escrito Dirección, tal cual, y sigue con la reserva', async () => {
    topics = [{ id: 3, tema: 'Aparcamiento', respuesta: 'Tenemos aparcamiento propio.' }];
    expect((await says('tenéis parking?', { intencion: 'otro', temas: [3, 99] })).text).toMatch(/Tenemos aparcamiento propio\.\n\n¿Puedo ayudarle/);
    expect((await says('mesa para 4, hay parking?', { ...FULL, temas: [3] })).text).toMatch(/^Tenemos aparcamiento propio\.[\s\S]*resumen de su reserva/);
    expect(asked('bot_avisar')).toEqual([]);
  });

  it('lo que no sabe va a Dirección, y al turno solo si el cliente lo pide', async () => {
    const reply = await says('¿ponen el fútbol?', { intencion: 'pregunta' });
    expect(reply.buttons).toEqual([{ id: 'persona', title: 'Que me contacten' }]);
    expect(asked('bot_pendiente')).toEqual([expect.objectContaining({ p_tipo: 'pregunta', p_texto: '¿ponen el fútbol?', p_telefono: '' })]);
    expect(asked('bot_avisar')).toEqual([]);
    expect((await taps('persona')).text).toMatch(/He trasladado su mensaje/);
    expect(asked('bot_avisar')[0].p_texto).toMatch(/34655000111.*fútbol/);
    // Y también si contesta "sí" en vez de tocar el botón
    await says('¿hay karaoke?', { intencion: 'pregunta' });
    expect((await says('sí, gracias', {})).text).toMatch(/He trasladado su mensaje/);
    expect(asked('bot_avisar')[1].p_texto).toMatch(/karaoke/);
  });

  it('lo que no va con el restaurante no molesta a nadie', async () => {
    expect((await says('dame 30 ideas para vídeos', { intencion: 'ajeno' })).text).toMatch(/Solo puedo ayudarle/);
    expect(calls.some((c) => ['bot_avisar', 'bot_pendiente'].includes(c.name))).toBe(false);
  });

  it('una duda a mitad de reserva no la corta', async () => {
    await says('mesa para 4', { personas: 4 });
    expect((await says('ponen el fútbol?', { intencion: 'pregunta' })).text).toMatch(/No dispongo[\s\S]*el día, la hora y a nombre/);
  });

  it('quien pide una persona sí sale en las notas, todas las veces', async () => {
    await says('me dejé el abrigo', { intencion: 'persona' });
    await says('es azul', { intencion: 'persona' });
    expect(asked('bot_avisar').map((a) => a.p_texto)).toEqual([expect.stringMatching(/abrigo/), expect.stringMatching(/azul/)]);
  });

  it('la IA recibe la charla y sus reservas, sin teléfonos', async () => {
    mine = [eva()];
    await says('hola, quiero mesa', {});
    await says('y la otra?', { intencion: 'ver' });
    expect(asked2AI).toMatchObject({ charla: [{ cliente: 'hola, quiero mesa' }], sus_reservas: [{ hora: '14:30', zona: 'Terraza' }] });
    expect(JSON.stringify(asked2AI)).not.toMatch(/655000111/);
  });

  describe('notas de voz', () => {
    const speaks = async (understood = {}, from = '34655000111') => {
      reading = { ...EMPTY, ...understood };
      await post(message({ type: 'audio', from, audio: { id: 'audio1' } }));
      return sent.at(-1);
    };

    it('la entiende como si estuviera escrita, y no reserva sin el sí', async () => {
      voice.says = 'Mesa para cuatro el sábado a las dos y media, a nombre de Eva';
      expect((await speaks(FULL)).text).toMatch(/resumen de su reserva/);
      expect(asked2AI.mensajes_nuevos).toEqual([voice.says]);
      expect(voice.sent).toEqual({ mimeType: 'audio/ogg', data: 'AQID' });
      expect(asked('bot_crear_reserva')).toHaveLength(0);
    });

    it('la clave de WhatsApp solo se manda a Meta', async () => {
      voice.says = 'hola';
      await speaks();
      expect(downloads).toEqual([{ host: 'lookaside.fbsbx.com', clave: 'Bearer t' }]);
      voice.url = 'https://fbsbx.com.malo.es/nota';
      expect((await speaks()).text).toMatch(/escribírmelo/);
      expect(downloads).toHaveLength(1);
    });

    it('si no se oye nada, es larguísima o falla, pide que lo escriba', async () => {
      expect((await speaks()).text).toMatch(/No puedo abrir ese mensaje/);
      voice.says = 'hola'; voice.size = 9_000_000;
      expect((await speaks()).text).toMatch(/No puedo abrir ese mensaje/);
      expect(downloads).toHaveLength(1);
      voice.size = 20_000; voice.fails = true;
      expect((await speaks()).text).toMatch(/No puedo abrir ese mensaje/);
    });

    it('quien manda audios sin parar deja de gastar', async () => {
      voice.says = 'hola';
      for (let i = 0; i < 14; i++) await speaks({ intencion: 'otro' }, '34655000777');
      expect(downloads).toHaveLength(12);
    });
  });

  it('una foto sin texto pide que lo escriba; con texto, lo lee', async () => {
    await post(message({ type: 'image', image: {} }));
    expect(sent.at(-1).text).toMatch(/No puedo abrir ese mensaje/);
    reading = { ...EMPTY, ...FULL };
    await post(message({ type: 'image', image: { caption: 'mesa para 4' } }));
    expect(asked2AI.mensajes_nuevos).toEqual(['mesa para 4']);
  });

  it('enseña que está escribiendo, menos a un "gracias"', async () => {
    await says('quiero mesa');
    expect(marks[0]).toMatchObject({ status: 'read', typing_indicator: { type: 'text' } });
    await says('gracias');
    expect(marks[1].typing_indicator).toBeUndefined();
  });

  it('si la base de datos falla, avisa al equipo y al cliente, y la caja negra no lleva datos', async () => {
    slots = {};
    reading = { ...EMPTY, ...FULL };
    await post(message({ from: '34655000999', type: 'text', text: { body: 'Soy Eva, para el 30 de diciembre' } }));
    expect(sent.at(-1).text).toMatch(/no puedo atenderle/);
    expect(asked('bot_pendiente')).toHaveLength(1);
    expect(asked('bot_guardar')).toHaveLength(1); // suelta la conversación para el siguiente mensaje
    expect(JSON.stringify(asked('app_logs'))).not.toMatch(/655000999|Eva/);
  });

  it('si caduca el token queda escrito en la caja negra', async () => {
    sendStatus = 401;
    await says('hola', { intencion: 'otro' });
    expect(asked('app_logs')[0].mensaje).toMatch(/token ha caducado/);
  });
});

describe('si la IA no responde, el cliente no se queda colgado', () => {
  // Con la IA caída se escribe y se mira qué se ha guardado
  const reads = async (body, memoria = {}) => {
    session = { paso: 'INICIO', memoria: { saludado: true, ...memoria }, textos: [] };
    reading = 'caída';
    await post(message({ type: 'text', text: { body } }));
    return session.memoria;
  };

  it('entiende frases normales y con faltas', async () => {
    expect(await reads(`Seria el dia ${Number(inDays(5).slice(8))}/${Number(inDays(5).slice(5, 7))}, a las 15:30, seriamos 16 personas y queremos en interior`))
      .toMatchObject({ fecha: inDays(5), hora: '15:30', personas: 16, ambiente: 'Interior' });
    const saturday = await reads('mesa pa 4 el savado a las 2 y media');
    expect(saturday).toMatchObject({ hora: '14:30', personas: 4 });
    expect(new Date(saturday.fecha).getUTCDay()).toBe(6);
    expect(await reads('pasado mañana a la 1 y cuarto somos seis')).toMatchObject({ personas: 6 });
    expect(await reads('mañana por la noche a las 9')).toMatchObject({ hora: '21:00', turno: 'Noche' });
  });

  it('usa la pregunta anterior', async () => {
    expect((await reads('4', { fecha: inDays(5), hora: '14:30', pregunta: '¿Cuántas personas seréis?' })).personas).toBe(4);
    expect((await reads('Eva Ruiz', { ...FULL, nombre: '', pregunta: '¿A nombre de quién la pongo?' })).nombre).toBe('Eva Ruiz');
  });

  it('con varias cosas preguntadas a la vez, un número suelto no se adivina', async () => {
    const pregunta = 'Indíqueme, por favor, la hora, cuántas personas serán y a nombre de quién va la reserva.';
    expect((await reads('3', { fecha: inDays(5), pregunta })).personas).toBeFalsy();
    expect(await reads('a las 3, 4', { fecha: inDays(5), pregunta })).toMatchObject({ hora: '15:00', personas: 4 });
    expect((await reads('no lo se', { fecha: inDays(5), pregunta })).nombre).toBeFalsy();
  });

  it('una alergia nunca se pierde', async () => {
    expect((await reads('uno es celiaco', FULL)).alergias).toBe('uno es celiaco');
  });

  it('lo intenta con los dos modelos antes de rendirse', async () => {
    await reads('mesa para 4');
    expect(asksAI).toBe(3);
  });
});

describe('conversaciones que se quedaban calladas', () => {
  it('saludar y confirmar no gastan IA', async () => {
    reading = 'caída';
    expect((await says('Hola! como estamos', {})).text).toMatch(/indíqueme día, hora/);
    expect(asksAI).toBe(0);
  });

  it('otra reserva después de la primera', async () => {
    await says('mesa', FULL);
    await taps('confirmar');
    expect((await says('me gustaria hacer otra reserva')).text).toMatch(/Indíqueme, por favor, el día/);
  });

  it('los botones de un resumen antiguo no engañan', async () => {
    await says('mesa', FULL);
    await taps('confirmar');
    expect((await taps('cambiar')).text).toMatch(/ya no está vigente/);
    expect((await taps('dejarlo')).text).not.toMatch(/no he hecho ninguna reserva/);
  });

  it('si no entiende lo dice, y a la segunda ofrece una persona', async () => {
    await says('para 4', { personas: 4 });
    expect((await says('asdf', { intencion: 'otro' })).text).toMatch(/no le he entendido/);
    expect((await says('qwer', { intencion: 'otro' })).text).toMatch(/escriba "persona"/);
  });

  it('espera a terminar con el mensaje anterior', async () => {
    busyTurns = 3;
    expect((await says('mesa', FULL)).text).toMatch(/resumen de su reserva/);
  });

  it('si pasa del límite por hora se lo dice una vez', async () => {
    inbox = 'freno';
    await says('hola');
    await says('hola');
    expect(sent.map((m) => m.text)).toEqual([expect.stringMatching(/dentro de una hora/)]);
  });

  it('un móvil sin dar de alta en Meta queda explicado', async () => {
    sendStatus = 400;
    sendCode = 131030;
    await post(message({ from: '34655000888', type: 'text', text: { body: 'hola' } }));
    expect(asked('app_logs')[0].mensaje).toMatch(/lista de destinatarios/);
    expect(asked('bot_pendiente')[0]).toMatchObject({ p_tipo: 'sin_atender', p_telefono: '34655000888', p_texto: expect.stringMatching(/lista de destinatarios/) });
    expect(asked('bot_avisar')).toEqual([]); // las notas del turno no se llenan de fallos
  });

  it('un token de otro número lo dice, con el número que toca', async () => {
    sendStatus = 400;
    sendCode = 100;
    sendSubcode = 33;
    await post(message({ from: '34655000777', type: 'text', text: { body: 'hola' } }));
    expect(asked('app_logs')[0].mensaje).toMatch(/no tiene permiso para el número.*identificador 99/);
  });

});

describe('simulador de la app', () => {
  const simulate = async (body) => {
    const res = await handler(new Request('https://x/whatsapp', { method: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify(body) }));
    return { status: res.status, ...(await res.json()) };
  };

  it('conversa sin apuntar nada', async () => {
    reading = { ...EMPTY, ...FULL };
    const first = await simulate({ texto: 'mesa para 4' });
    expect(first).toMatchObject({ ok: true, paso: 'CONFIRMAR', leido: { personas: 4 } });
    const second = await simulate({ boton: 'confirmar', paso: first.paso, memoria: first.memoria });
    expect(second.texto).toMatch(/^Su reserva está confirmada/);
    reading = { ...EMPTY, intencion: 'persona' };
    await simulate({ texto: 'tenéis parking?' });
    expect([...new Set(calls.map((c) => c.name))]).toEqual(['bot_disponibilidad']);
    expect(sent).toEqual([]);
  });

  it('solo Dirección', async () => {
    role = 'sala';
    expect((await simulate({ texto: 'hola' })).status).toBe(403);
  });
});

describe('GPT-6 Luna a prueba', () => {
  const app = async (body) => {
    const res = await handler(new Request('https://x/whatsapp', { method: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify(body) }));
    return { status: res.status, ...(await res.json()) };
  };

  it('mientras no se active, a los clientes los lee Gemini aunque haya clave', async () => {
    await says('mesa', FULL);
    reading = 'caída';
    await post(message({ type: 'text', text: { body: 'para 4' } }));
    expect(lunaAsks).toEqual([]);
  });

  it('activada, lee ella; si falla, contesta Gemini y queda apuntado', async () => {
    secrets.WHATSAPP_IA = 'luna';
    expect((await says('mesa', FULL)).text).toMatch(/resumen/);
    expect(asksAI).toBe(0);
    lunaFails = 'insufficient_quota';
    expect((await says('mejor 5', { personas: 5 })).text).toMatch(/5 personas/);
    expect(asksAI).toBe(1);
    expect(asked('app_logs')[0].mensaje).toMatch(/OpenAI no tiene saldo/);
  });

  it('pide a OpenAI el formato cerrado, sin pensar y sin guardar', async () => {
    reading = { ...EMPTY, personas: 4 };
    expect(await app({ accion: 'examen', ia: 'luna', texto: 'semos 4' })).toMatchObject({ ok: true, leido: { personas: 4 }, entrada: 1500, salida: 90 });
    const { model, store, reasoning_effort, response_format: { json_schema: { strict, schema } } } = lunaAsks[0];
    expect({ model, store, reasoning_effort, strict }).toEqual({ model: 'gpt-6-luna', store: false, reasoning_effort: 'none', strict: true });
    expect(schema).toMatchObject({ type: 'object', additionalProperties: false, properties: { personas: { type: 'integer' }, temas: { type: 'array', items: { type: 'integer' } } } });
    expect(Object.keys(schema.properties).sort()).toEqual([...schema.required].sort());
    expect(calls).toEqual([]);
  });

  it('el examen no usa recambio y dice qué falla; solo Dirección', async () => {
    delete secrets.OPENAI_API_KEY;
    expect(await app({ accion: 'examen', ia: 'luna', texto: 'x' })).toMatchObject({ ok: true, fallo: expect.stringMatching(/falta el secreto OPENAI_API_KEY/) });
    expect(asksAI).toBe(0);
    role = 'sala';
    expect((await app({ accion: 'examen', ia: 'luna', texto: 'x' })).status).toBe(403);
  });

  it('sin saldo lo dice claro, en las dos', async () => {
    reading = 'sin saldo';
    expect((await app({ accion: 'examen', ia: 'gemini', texto: 'x' })).fallo).toBe('Gemini no tiene saldo (402)');
    for (lunaFails of ['insufficient_quota', 'credit_balance_exhausted']) {
      expect((await app({ accion: 'examen', ia: 'luna', texto: 'x' })).fallo).toBe('OpenAI no tiene saldo');
    }
  });

  it('en el simulador se elige con cuál hablar', async () => {
    reading = { ...EMPTY, ...FULL };
    expect(await app({ texto: 'mesa', ia: 'luna' })).toMatchObject({ con: 'gpt-6-luna' });
    expect(await app({ texto: 'mesa', ia: 'gemini' })).toMatchObject({ con: 'gemini-3.5-flash-lite' });
  });
});

describe('avisar al aprobar un grupo', () => {
  const tell = async (id = 7) => {
    const res = await handler(new Request('https://x/whatsapp', { method: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify({ accion: 'grupo', id }) }));
    return { status: res.status, ...(await res.json()) };
  };

  it('le llega al cliente, y también puede aprobarlo Sala', async () => {
    role = 'sala';
    expect(await tell()).toMatchObject({ ok: true });
    expect(sent).toEqual([expect.objectContaining({ to: '34655000111', text: expect.stringMatching(/confirmada:[\s\S]*14:30[\s\S]*16 personas[\s\S]*La Casona/) })]);
    expect(asked('leer')[0]).toMatch(/origen=eq\.WhatsApp&estado=eq\.Confirmada.*tenant_id=eq\.el-guerra-granada/);
  });

  it('no escribe si no toca', async () => {
    chatRow[0].updated_at = new Date(Date.now() - 25 * 36e5).toISOString();
    expect((await tell()).status).toBe(409);
    chatRow = [];
    expect((await tell()).status).toBe(409);
    group = [];
    expect((await tell()).status).toBe(404);
    expect((await tell('7&x=1')).status).toBe(400);
    role = '';
    expect((await tell()).status).toBe(403);
    expect(sent).toEqual([]);
  });

  it('la conversación recuerda por qué número escribió', async () => {
    await says('mesa', FULL);
    expect(session.memoria.linea).toBe('99');
  });
});

describe('conectar el número desde la app', () => {
  const connect = async (cuenta = '12345678901') => {
    const res = await handler(new Request('https://x/whatsapp', { method: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify({ accion: 'conectar', cuenta }) }));
    return { status: res.status, ...(await res.json()) };
  };

  it('enlaza la cuenta y manda los mensajes a esta función', async () => {
    const { pasos } = await connect();
    expect(pasos.every((p) => p.ok)).toBe(true);
    expect(graphCalls.map((c) => c.what)).toEqual([
      'GET app', 'GET app clave', 'GET 12345678901/phone_numbers', 'POST 12345678901/subscribed_apps', 'POST 12345678901/subscribed_apps dirección']);
    expect(graphCalls.at(-1).body).toEqual({ override_callback_uri: 'https://db/functions/v1/whatsapp', verify_token: 'palabra' });
    expect(JSON.stringify(pasos)).not.toMatch(/palabra|secreto-de-meta/);
  });

  it('dice qué clave está mal y no toca nada más', async () => {
    graphFails = 'GET app clave';
    const { pasos } = await connect();
    expect(pasos.at(-1)).toMatchObject({ ok: false, texto: expect.stringMatching(/WHATSAPP_APP_SECRET no es/) });
    graphFails = 'GET app';
    expect((await connect()).pasos).toEqual([{ ok: false, texto: expect.stringMatching(/caducado/) }]);
    expect(graphCalls.some((c) => c.what.startsWith('POST'))).toBe(false);
  });

  it('solo Dirección, y solo con números', async () => {
    expect((await connect('1/../me')).status).toBe(400);
    role = 'sala';
    expect((await connect()).status).toBe(403);
    expect(graphCalls).toEqual([]);
  });
});
