// Altas, claves y permisos del equipo. Se pega en Supabase > Edge Functions > equipo.
// No necesita ningún secreto: las claves SUPABASE_* las pone Supabase.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const URL_BASE = Deno.env.get('SUPABASE_URL') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ROLES = ['sala', 'superadmin'];

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => reply({ ok: false, error }, status);

/** Con todos los permisos. Solo se usa después de comprobar que quien llama es Dirección. */
const asAdmin = (path: string, method = 'GET', body?: unknown) =>
  fetch(`${URL_BASE}${path}`, {
    method,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

type Profile = { id: string; tenant_id: string; rol: string };

/** Perfil de quien llama, leído con su propia sesión. */
async function getCaller(authorization: string): Promise<Profile | null> {
  const headers = { apikey: ANON, Authorization: authorization };
  const userRes = await fetch(`${URL_BASE}/auth/v1/user`, { headers });
  if (!userRes.ok) return null;
  const { id } = await userRes.json();
  if (!id) return null;
  const res = await fetch(`${URL_BASE}/rest/v1/perfiles?select=id,tenant_id,rol&id=eq.${encodeURIComponent(id)}`, { headers });
  return res.ok ? (await res.json())[0] ?? null : null;
}

/** Clave provisional fácil de dictar: sin letras que se confundan (0/O, 1/l). */
function makePassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const out: string[] = [];
  while (out.length < 12) {
    for (const byte of crypto.getRandomValues(new Uint8Array(24))) {
      if (byte < letters.length * 4 && out.length < 12) out.push(letters[byte % letters.length]);
    }
  }
  return `${out.slice(0, 4).join('')}-${out.slice(4, 8).join('')}-${out.slice(8).join('')}`;
}

async function create(caller: Profile, emailRaw: unknown, rol: string) {
  const email = String(emailRaw ?? '').trim().toLowerCase();
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Ese correo no es válido');
  if (!ROLES.includes(rol)) return fail('Permiso desconocido');

  const clave = makePassword();
  const res = await asAdmin('/auth/v1/admin/users', 'POST', { email, password: clave, email_confirm: true });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 422 && /exist|registered/i.test(text)) return fail('Ese correo ya tiene cuenta', 409);
    console.error('crear', res.status, text.slice(0, 200));
    return fail('No se ha podido crear la cuenta', 502);
  }
  const { id } = await res.json();
  const profile = await asAdmin('/rest/v1/perfiles', 'POST', {
    id, email, rol, tenant_id: caller.tenant_id, debe_cambiar_password: true,
  });
  if (!profile.ok) {
    console.error('perfil', profile.status, (await profile.text()).slice(0, 200));
    await asAdmin(`/auth/v1/admin/users/${id}`, 'DELETE'); // sin perfil la cuenta no sirve y bloquearía el correo
    return fail('No se ha podido crear el perfil', 502);
  }
  return reply({ ok: true, email, clave });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('Método no permitido', 405);

  try {
    const caller = await getCaller(req.headers.get('Authorization') ?? '');
    if (caller?.rol !== 'superadmin') return fail('Solo Dirección puede gestionar el equipo', 403);

    const { accion, id, email, rol } = await req.json();
    if (accion === 'crear') return await create(caller, email, String(rol));

    // Las demás acciones son sobre alguien del mismo restaurante, y nunca sobre uno mismo:
    // así siempre queda al menos una persona de Dirección
    if (!/^[0-9a-f-]{36}$/i.test(String(id))) return fail('Falta la persona');
    if (id === caller.id) return fail('No puedes cambiar tu propia cuenta desde aquí');
    const found = await asAdmin(`/rest/v1/perfiles?select=id&id=eq.${id}&tenant_id=eq.${encodeURIComponent(caller.tenant_id)}`);
    if (!found.ok || (await found.json()).length !== 1) return fail('Esa persona no está en tu equipo', 404);

    if (accion === 'clave') {
      const clave = makePassword();
      const mark = await asAdmin(`/rest/v1/perfiles?id=eq.${id}`, 'PATCH', { debe_cambiar_password: true });
      const res = mark.ok ? await asAdmin(`/auth/v1/admin/users/${id}`, 'PUT', { password: clave }) : mark;
      return res.ok ? reply({ ok: true, clave }) : fail('No se ha podido cambiar la clave', 502);
    }
    if (accion === 'rol') {
      if (!ROLES.includes(rol)) return fail('Permiso desconocido');
      const res = await asAdmin(`/rest/v1/perfiles?id=eq.${id}`, 'PATCH', { rol });
      return res.ok ? reply({ ok: true }) : fail('No se ha podido cambiar el permiso', 502);
    }
    if (accion === 'quitar') {
      // El perfil se borra con la cuenta, y sin perfil la base de datos no enseña nada desde ese momento
      const res = await asAdmin(`/auth/v1/admin/users/${id}`, 'DELETE');
      return res.ok ? reply({ ok: true }) : fail('No se ha podido quitar el acceso', 502);
    }
    return fail('Acción desconocida');
  } catch (err) {
    console.error(err);
    return fail('No se ha podido completar. Prueba otra vez.', 500);
  }
});
