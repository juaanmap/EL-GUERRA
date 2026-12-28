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
let unseen;
let graphCalls;
let graphFails;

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
  const secrets = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'todo', WHATSAPP_TOKEN: 't', WHATSAPP_APP_SECRET: SECRET, WHATSAPP_VERIFY_TOKEN: 'palabra', GEMINI_API_KEY: 'g', WHATSAPP_ESPERA_MS: '1', WHATSAPP_REINTENTO_MS: '1', SUPABASE_ANON_KEY: 'anon' };
  vi.stubGlobal('Deno', { env: { get: (k) => secrets[k] }, serve: (fn) => { handler = fn; } });
  vi.stubGlobal('EdgeRuntime', { waitUntil: (p) => { work = p; } });
  vi.stubGlobal('fetch', async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/auth/v1/user') return json({ id: 'u1' });
    if (url.pathname.endsWith('/perfiles')) return json([{ rol: role, tenant_id: 'el-guerra-granada' }]);
    if (url.pathname.endsWith('/reservas')) { calls.push({ name: 'leer', args: url.search }); return json(group); }
    if (url.pathname.endsWith('/notas_relevo')) return json(unseen);
    if (url.pathname.endsWith('/whatsapp_sesiones')) return json(chatRow);
    if (url.hostname === 'graph.facebook.com' && !url.pathname.endsWith('/messages')) {
      const what = `${init.method} ${url.pathname.replace('/v25.0/', '')}${url.searchParams.has('appsecret_proof') ? ' clave' : ''}${init.body ? ' dirección' : ''}`;
      graphCalls.push({ what, body: init.body && JSON.parse(init.body) });
      if (what === graphFails) return json({ error: { message: 'No', code: 100 } }, 400);
      return json({ id: '1', name: 'ElGuerra', data: [{ display_phone_number: '+1 555' }], success: true });
    }
    const body = JSON.parse(init.body);
    if (url.hostname === 'graph.facebook.com') {
      if (sendStatus !== 200) return json({ error: { code: sendCode, error_subcode: sendSubcode } }, sendStatus);
      sent.push({ text: body.text?.body ?? body.interactive.body.text, buttons: body.interactive?.action.buttons.map((b) => b.reply), to: body.to });
      return json({});
    }
    if (url.hostname.startsWith('generativelanguage')) asksAI++;
    if (url.hostname.startsWith('generativelanguage')) return reading === 'caída' ? json({}, 503) : json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reading) }] } }] });
    const name = url.pathname.split('/').pop();
    calls.push({ name, args: body });
    if (name === 'bot_recibir') { session.textos = [body.p_texto]; return json(inbox); }
    if (name === 'bot_tomar' && busyTurns-- > 0) return json({ ocupado: true });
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
  work = null; sent = []; calls = []; mine = []; sendStatus = 200; sendCode = 190; busyTurns = 0; asksAI = 0; role = 'superadmin'; inbox = 'nuevo'; sendSubcode = undefined; unseen = []; graphCalls = []; graphFails = '';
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

  it('si la base de datos falla, avisa al equipo y al cliente, y la caja negra no lleva datos', async () => {
    slots = {};
    reading = { ...EMPTY, ...FULL };
    await post(message({ from: '34655000999', type: 'text', text: { body: 'Soy Eva, para el 30 de diciembre' } }));
    expect(sent.at(-1).text).toMatch(/no puedo atenderte/);
    expect(asked('bot_avisar')).toHaveLength(1);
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
    expect((await says('Hola! como estamos', {})).text).toMatch(/Dime día, hora/);
    expect(asksAI).toBe(0);
  });

  it('otra reserva después de la primera', async () => {
    await says('mesa', FULL);
    await taps('confirmar');
    expect((await says('me gustaria hacer otra reserva')).text).toMatch(/qué día/);
  });

  it('los botones de un resumen antiguo no engañan', async () => {
    await says('mesa', FULL);
    await taps('confirmar');
    expect((await taps('cambiar')).text).toMatch(/ya no está a medias/);
    expect((await taps('dejarlo')).text).not.toMatch(/no reservo nada/);
  });

  it('si no entiende lo dice, y a la segunda ofrece una persona', async () => {
    await says('para 4', { personas: 4 });
    expect((await says('asdf', { intencion: 'otro' })).text).toMatch(/no te he entendido/);
    expect((await says('qwer', { intencion: 'otro' })).text).toMatch(/escribe "persona"/);
  });

  it('espera a terminar con el mensaje anterior', async () => {
    busyTurns = 3;
    expect((await says('mesa', FULL)).text).toMatch(/Te resumo/);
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
    expect(asked('bot_avisar')[0].p_texto).toMatch(/no le ha llegado.*Motivo: .*lista de destinatarios/);
  });

  it('un token de otro número lo dice, con el número que toca', async () => {
    sendStatus = 400;
    sendCode = 100;
    sendSubcode = 33;
    await post(message({ from: '34655000777', type: 'text', text: { body: 'hola' } }));
    expect(asked('app_logs')[0].mensaje).toMatch(/no tiene permiso para el número.*identificador 99/);
  });

  it('no repite un aviso que el equipo aún no ha visto', async () => {
    sendStatus = 401;
    unseen = [{ id: 1 }];
    await post(message({ from: '34655000666', type: 'text', text: { body: 'hola' } }));
    expect(asked('app_logs')).toHaveLength(1);
    expect(asked('bot_avisar')).toEqual([]);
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
    expect(second.texto).toMatch(/^Reserva confirmada/);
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

describe('avisar al aprobar un grupo', () => {
  const tell = async (id = 7) => {
    const res = await handler(new Request('https://x/whatsapp', { method: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify({ accion: 'grupo', id }) }));
    return { status: res.status, ...(await res.json()) };
  };

  it('le llega al cliente, y también puede aprobarlo Sala', async () => {
    role = 'sala';
    expect(await tell()).toMatchObject({ ok: true });
    expect(sent).toEqual([expect.objectContaining({ to: '34655000111', text: expect.stringMatching(/confirmado: .* a las 14:30, 16 personas, La Casona/) })]);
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
