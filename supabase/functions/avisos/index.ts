// Notificaciones al móvil de Dirección cuando alguien pulsa "Algo no va bien". Se pega en Supabase > Edge Functions > avisos.
// No necesita ningún secreto: las claves SUPABASE_* las pone Supabase y la de firmar se crea sola la primera vez.
// El texto viaja cifrado para ese móvil (RFC 8291): Google o Apple lo entregan, pero no pueden leerlo.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const URL_BASE = Deno.env.get('SUPABASE_URL') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const APP = 'https://juaanmap.github.io/EL-GUERRA/'; // quién firma, por si Google o Apple quieren contactar
// Solo se manda a los servicios de notificaciones de los navegadores, nunca a otra dirección
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => reply({ ok: false, error }, status);

type Bytes = Uint8Array<ArrayBuffer>;
type Profile = { id: string; tenant_id: string; rol: string };
type Device = { endpoint: string; p256dh: string; auth: string };
type Keys = { publica: string; privada: JsonWebKey };

/** Con todos los permisos: solo después de comprobar quién llama. */
async function asAdmin(path: string, method = 'GET', body?: unknown, prefer = '') {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, {
    method,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(/PGRST205|42P01/.test(text) ? 'Falta ejecutar sql/14_algo_no_va_bien.sql en Supabase' : `Base de datos: ${res.status}`);
  return text ? JSON.parse(text) : null;
}

/** Perfil de quien llama, leído con su propia sesión. */
async function getCaller(authorization: string): Promise<Profile | null> {
  const headers = { apikey: ANON, Authorization: authorization };
  const user = await fetch(`${URL_BASE}/auth/v1/user`, { headers });
  const id = user.ok ? (await user.json()).id : '';
  if (!id) return null;
  const res = await fetch(`${URL_BASE}/rest/v1/perfiles?select=id,tenant_id,rol&id=eq.${encodeURIComponent(id)}`, { headers });
  return res.ok ? (await res.json())[0] ?? null : null;
}

// ==================== CIFRADO Y FIRMA ====================
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const SIGNING = { name: 'ECDSA', namedCurve: 'P-256' };
const utf8 = (s: string): Bytes => new TextEncoder().encode(s);
const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function hkdf(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

async function encrypt(message: string, device: Device): Promise<Bytes> {
  const theirs = fromB64(device.p256dh);
  const mine = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']) as CryptoKeyPair;
  const minePublic = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, CURVE, false, []) }, mine.privateKey, 256));
  const secret = await hkdf(shared, fromB64(device.auth), join(utf8('WebPush: info\0'), theirs, minePublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(secret, salt, utf8('Content-Encoding: nonce\0'), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, minePublic.length]), minePublic, sealed);
}

async function sign(endpoint: string, keys: Keys): Promise<string> {
  const part = (o: unknown) => toB64(utf8(JSON.stringify(o)));
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privada, SIGNING, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(text)));
  return `vapid t=${text}.${toB64(signature)}, k=${keys.publica}`;
}

/** La clave del restaurante. La primera vez se crea; si dos la crean a la vez, vale la que llegó antes. */
async function getKeys(tenant: string): Promise<Keys> {
  const path = `avisos_claves?select=publica,privada&tenant_id=eq.${encodeURIComponent(tenant)}`;
  const [found] = await asAdmin(path);
  if (found) return found;
  const pair = await crypto.subtle.generateKey(SIGNING, true, ['sign', 'verify']) as CryptoKeyPair;
  await asAdmin('avisos_claves', 'POST', {
    tenant_id: tenant,
    publica: toB64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privada: await crypto.subtle.exportKey('jwk', pair.privateKey),
  }, 'resolution=ignore-duplicates');
  return (await asAdmin(path))[0];
}

// ==================== ENVÍO ====================
async function sendTo(devices: Device[], keys: Keys, title: string, body: string): Promise<number> {
  const sent = await Promise.all(devices.map(async (device) => {
    try {
      const res = await fetch(device.endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
        headers: { Authorization: await sign(device.endpoint, keys), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
        body: await encrypt(JSON.stringify({ title, body }), device),
      });
      // Ese móvil ya no las quiere: desinstaló la app o las quitó
      if (res.status === 404 || res.status === 410) await asAdmin(`avisos_dispositivos?endpoint=eq.${encodeURIComponent(device.endpoint)}`, 'DELETE');
      else if (!res.ok) console.error('notificación', res.status, (await res.text()).slice(0, 200));
      return res.ok;
    } catch (err) {
      console.error('notificación', err instanceof Error ? err.message : err);
      return false;
    }
  }));
  return sent.filter(Boolean).length;
}

/** Los móviles de quien es Dirección ahora mismo, no de quien lo fue. */
async function getBossDevices(tenant: string): Promise<Device[]> {
  const of = `tenant_id=eq.${encodeURIComponent(tenant)}`;
  const bosses: { id: string }[] = await asAdmin(`perfiles?select=id&rol=eq.superadmin&${of}`);
  if (bosses.length === 0) return [];
  return await asAdmin(`avisos_dispositivos?select=endpoint,p256dh,auth&user_id=in.(${bosses.map((b) => b.id).join(',')})&${of}`);
}

// En la pantalla bloqueada no salen teléfonos ni correos
const hide = (s: string) => s.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[correo]').replace(/\+?\d[\d\s-]{7,}\d/g, '[teléfono]');
const VIEWS: Record<string, string> = { servicio: 'Servicio', stock: 'Stock', crm: 'Clientes', admin: 'Superadmin' };

async function notify(tenant: string) {
  // Se marcan al cogerlos: así dos llamadas a la vez no avisan dos veces
  const rows: { texto: string; vista: string }[] = await asAdmin(
    `avisos_equipo?notificado=eq.false&tenant_id=eq.${encodeURIComponent(tenant)}&select=texto,vista`, 'PATCH', { notificado: true }, 'return=representation');
  if (rows.length === 0) return 0;
  const devices = await getBossDevices(tenant);
  if (devices.length === 0) return 0;
  const lines = rows.slice(0, 4).map((r) => `${VIEWS[r.vista] ? `${VIEWS[r.vista]}: ` : ''}${hide(r.texto).slice(0, 300)}`);
  return await sendTo(devices, await getKeys(tenant), 'Algo no va bien', lines.join('\n'));
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('Método no permitido', 405);
  try {
    const caller = await getCaller(req.headers.get('Authorization') ?? '');
    if (!caller) return fail('Sesión no válida', 403);
    const { accion, dispositivo } = await req.json();
    if (accion === 'avisar') return reply({ ok: true, enviados: await notify(caller.tenant_id) });

    if (caller.rol !== 'superadmin') return fail('Las notificaciones son solo para Dirección', 403);
    if (accion === 'clave') return reply({ ok: true, clave: (await getKeys(caller.tenant_id)).publica });

    const endpoint = String(dispositivo?.endpoint ?? '');
    let url: URL | null = null;
    try { url = new URL(endpoint); } catch { /* se rechaza abajo */ }
    if (url?.protocol !== 'https:' || url.port || !PUSH_HOSTS.test(url.hostname) || endpoint.length > 1000) return fail('Este navegador no se puede usar para las notificaciones');
    const mine = `avisos_dispositivos?endpoint=eq.${encodeURIComponent(endpoint)}&user_id=eq.${caller.id}`;

    if (accion === 'activar') {
      const p256dh = String(dispositivo.keys?.p256dh ?? '');
      const auth = String(dispositivo.keys?.auth ?? '');
      if (!/^[\w-]{87}=?$/.test(p256dh) || !/^[\w-]{22}(==)?$/.test(auth)) return fail('Faltan datos del móvil');
      await asAdmin('avisos_dispositivos', 'POST', { endpoint, tenant_id: caller.tenant_id, user_id: caller.id, p256dh, auth }, 'resolution=merge-duplicates');
      return reply({ ok: true });
    }
    if (accion === 'quitar') {
      await asAdmin(mine, 'DELETE');
      return reply({ ok: true });
    }
    if (accion === 'probar') {
      const devices = await asAdmin(`${mine}&select=endpoint,p256dh,auth`);
      const sent = await sendTo(devices, await getKeys(caller.tenant_id), 'Notificación de prueba', 'Así te llegarán los avisos del equipo.');
      return sent ? reply({ ok: true }) : fail('No ha salido. Desactívalas y vuelve a activarlas.', 502);
    }
    return fail('Acción desconocida');
  } catch (err) {
    console.error(err);
    return fail(err instanceof Error && err.message.startsWith('Falta ') ? err.message : 'No se ha podido completar. Prueba otra vez.', 500);
  }
});
