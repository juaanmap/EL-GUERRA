// @vitest-environment node
// La función "avisos": quién puede usarla, a quién llega y que el móvil sea capaz de descifrarlo
import { createECDH, createDecipheriv, hkdfSync, webcrypto } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const JEFE = 'jefe', ANA = 'ana', FUERA = 'fuera';
const profiles = [
  { id: JEFE, tenant_id: 'guerra', rol: 'superadmin' },
  { id: ANA, tenant_id: 'guerra', rol: 'sala' },
  { id: FUERA, tenant_id: 'otro', rol: 'superadmin' },
];
const phone = createECDH('prime256v1');
phone.generateKeys();
const auth = Buffer.alloc(16, 7);
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const SUBSCRIPTION = { endpoint: ENDPOINT, keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } };

let handler, devices, keys, notes, pushed, pushStatus, noTables;
const json = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const call = async (as, body) => {
  const res = await handler(new Request('https://x/avisos', { method: 'POST', headers: { Authorization: `Bearer ${as}` }, body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};

/** Lo que hace el navegador al recibirla (comprobado con el ejemplo de la RFC 8291). */
function decrypt(body) {
  const salt = body.subarray(0, 16);
  const server = body.subarray(21, 21 + body[20]);
  const sealed = body.subarray(21 + body[20]);
  const derive = (ikm, s, info, n) => Buffer.from(hkdfSync('sha256', ikm, s, info, n));
  const secret = derive(phone.computeSecret(server), auth, Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), server]), 32);
  const d = createDecipheriv('aes-128-gcm', derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16), derive(secret, salt, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(sealed.subarray(-16));
  const text = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
  expect(text.at(-1)).toBe(2);
  return JSON.parse(text.subarray(0, -1).toString());
}

beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (k) => ({ SUPABASE_URL: 'https://db', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'todo' })[k] }, serve: (fn) => { handler = fn; } });
  vi.stubGlobal('fetch', async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname !== 'db') {
      pushed.push({ url: url.href, headers: init.headers, body: Buffer.from(init.body) });
      return json(null, pushStatus);
    }
    const as = init.headers.Authorization.replace('Bearer ', '');
    const method = init.method || 'GET';
    if (url.pathname === '/auth/v1/user') return as === 'nadie' ? json({}, 401) : json({ id: as });
    const table = url.pathname.split('/').pop();
    const eq = (key) => url.searchParams.get(key)?.replace('eq.', '');
    if (table === 'perfiles') return json(profiles.filter((p) => (eq('id') ? p.id === eq('id') : p.rol === eq('rol') && p.tenant_id === eq('tenant_id'))));
    expect(as).toBe('todo');
    if (noTables) return json({ code: 'PGRST205' }, 404);
    const body = init.body && JSON.parse(init.body);
    if (table === 'avisos_claves') {
      if (method === 'POST') { keys ??= body; return json(null, 201); }
      return json(keys ? [keys] : []);
    }
    if (table === 'avisos_dispositivos') {
      if (method === 'POST') { devices = [...devices.filter((d) => d.endpoint !== body.endpoint), body]; return json(null, 201); }
      const users = url.searchParams.get('user_id')?.replace(/^(eq\.|in\.\()|\)$/g, '').split(',');
      const match = (d) => (!eq('endpoint') || d.endpoint === eq('endpoint')) && (!users || users.includes(d.user_id)) && (!eq('tenant_id') || d.tenant_id === eq('tenant_id'));
      if (method === 'DELETE') { devices = devices.filter((d) => !match(d)); return json(null, 204); }
      return json(devices.filter(match));
    }
    if (table === 'avisos_equipo') {
      const mine = notes.filter((n) => !n.notificado && n.tenant_id === eq('tenant_id'));
      mine.forEach((n) => { n.notificado = true; });
      return json(mine);
    }
    throw new Error(`Sin preparar: ${url}`);
  });
  await import('../supabase/functions/avisos/index.ts');
});

beforeEach(() => { devices = []; keys = undefined; notes = []; pushed = []; pushStatus = 201; noTables = false; });
const note = (texto, o) => notes.push({ tenant_id: 'guerra', texto, vista: 'servicio', notificado: false, ...o });
const activate = () => call(JEFE, { accion: 'activar', dispositivo: SUBSCRIPTION });

describe('notificaciones de "Algo no va bien"', () => {
  it('sala avisa y a Dirección le llega cifrado, una sola vez y sin teléfonos', async () => {
    await activate();
    note('No guarda la reserva del 655 000 111');
    expect(await call(ANA, { accion: 'avisar' })).toMatchObject({ ok: true, enviados: 1 });
    expect(pushed).toHaveLength(1);
    expect(pushed[0].body.toString('latin1')).not.toMatch(/reserva/);
    expect(decrypt(pushed[0].body)).toEqual({ title: 'Algo no va bien', body: 'Servicio: No guarda la reserva del [teléfono]' });
    await call(ANA, { accion: 'avisar' });
    expect(pushed).toHaveLength(1);
  });

  it('va firmada con la clave del restaurante, que no cambia', async () => {
    const { clave } = await call(JEFE, { accion: 'clave' });
    expect((await call(JEFE, { accion: 'clave' })).clave).toBe(clave);
    await activate();
    await call(JEFE, { accion: 'probar', dispositivo: { endpoint: ENDPOINT } });
    const [, token, k] = pushed[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
    expect(k).toBe(clave);
    const [head, claims, signature] = token.split('.');
    expect(JSON.parse(Buffer.from(claims, 'base64url'))).toMatchObject({ aud: 'https://fcm.googleapis.com' });
    const key = await webcrypto.subtle.importKey('raw', Buffer.from(clave, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(signature, 'base64url'), Buffer.from(`${head}.${claims}`))).toBe(true);
  });

  it('solo Dirección las activa, y quien deja de serlo deja de recibirlas', async () => {
    expect((await call(ANA, { accion: 'activar', dispositivo: SUBSCRIPTION })).status).toBe(403);
    expect((await call('nadie', { accion: 'avisar' })).status).toBe(403);
    devices = [{ ...SUBSCRIPTION.keys, endpoint: ENDPOINT, user_id: ANA, tenant_id: 'guerra' }];
    note('x');
    expect((await call(ANA, { accion: 'avisar' })).enviados).toBe(0);
    expect(pushed).toEqual([]);
  });

  it('un restaurante no avisa a otro', async () => {
    await activate();
    note('x');
    await call(FUERA, { accion: 'avisar' });
    expect(pushed).toEqual([]);
    expect(notes[0].notificado).toBe(false);
  });

  it('no manda nada a direcciones que no sean de notificaciones', async () => {
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://db/x', 'https://fcm.googleapis.com.malo.es/x', 'https://malopush.apple.com/x', 'https://fcm.googleapis.com:8443/x', 'x']) {
      expect((await call(JEFE, { accion: 'activar', dispositivo: { ...SUBSCRIPTION, endpoint } })).status).toBe(400);
    }
    expect((await call(JEFE, { accion: 'activar', dispositivo: { ...SUBSCRIPTION, endpoint: 'https://web.push.apple.com/x' } })).ok).toBe(true);
  });

  it('olvida el móvil que ya no las quiere', async () => {
    await activate();
    pushStatus = 410;
    expect((await call(JEFE, { accion: 'probar', dispositivo: { endpoint: ENDPOINT } })).status).toBe(502);
    expect(devices).toEqual([]);
  });

  it('si falta el SQL, lo dice', async () => {
    noTables = true;
    expect((await activate()).error).toMatch(/PONER_AL_DIA/);
  });
});
