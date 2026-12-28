// La función "equipo" tiene todos los permisos: aquí se comprueba quién puede usarla y sobre quién
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const JEFE = '00000000-0000-0000-0000-000000000001';
const ANA = '00000000-0000-0000-0000-000000000002';
const DE_FUERA = '00000000-0000-0000-0000-000000000003';
const profiles = [
  { id: JEFE, tenant_id: 'guerra', rol: 'superadmin' },
  { id: ANA, tenant_id: 'guerra', rol: 'sala' },
  { id: DE_FUERA, tenant_id: 'otro', rol: 'sala' },
];
let handler;
let writes;
let profileFails;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const call = async (as, body) => {
  const res = await handler(new Request('https://x/equipo', { method: 'POST', headers: { Authorization: `Bearer ${as}` }, body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};

beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (k) => ({ SUPABASE_URL: 'https://db', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'todo' })[k] }, serve: (fn) => { handler = fn; } });
  vi.stubGlobal('fetch', async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || 'GET';
    const token = init.headers.Authorization.replace('Bearer ', '');
    if (method !== 'GET') {
      expect(token).toBe('todo');
      writes.push({ method, path: url.pathname, query: url.search, body: init.body ? JSON.parse(init.body) : null });
      if (url.pathname === '/auth/v1/admin/users') return init.body.includes('repetido') ? json({ msg: 'already been registered' }, 422) : json({ id: 'nuevo' });
      if (url.pathname === '/rest/v1/perfiles' && method === 'POST' && profileFails) return json({}, 500);
      return json({});
    }
    if (url.pathname === '/auth/v1/user') return profiles.some((p) => p.id === token) ? json({ id: token }) : json({}, 401);
    const id = url.searchParams.get('id').slice(3);
    const tenant = url.searchParams.get('tenant_id')?.slice(3);
    return json(profiles.filter((p) => p.id === id && (!tenant || p.tenant_id === tenant)));
  });
  await import('../supabase/functions/equipo/index.ts');
});
beforeEach(() => { writes = []; profileFails = false; });

describe('función equipo', () => {
  it('ni sala ni quien no ha entrado pueden hacer nada', async () => {
    for (const who of [ANA, 'nadie', 'anon']) {
      for (const body of [{ accion: 'crear', email: 'x@x.es', rol: 'superadmin' }, { accion: 'rol', id: ANA, rol: 'superadmin' }, { accion: 'quitar', id: JEFE }]) {
        expect((await call(who, body)).status).toBe(403);
      }
    }
    expect(writes).toEqual([]);
  });

  it('no deja tocarse a uno mismo ni a gente de otro restaurante', async () => {
    for (const accion of ['clave', 'rol', 'quitar']) {
      expect((await call(JEFE, { accion, id: JEFE, rol: 'sala' })).ok).toBe(false);
      expect((await call(JEFE, { accion, id: DE_FUERA, rol: 'sala' })).status).toBe(404);
      expect((await call(JEFE, { accion, id: `${ANA}&or=1`, rol: 'sala' })).ok).toBe(false);
    }
    expect(writes).toEqual([]);
  });

  it('da de alta en el mismo restaurante, con clave provisional', async () => {
    const res = await call(JEFE, { accion: 'crear', email: ' Eva@X.es ', rol: 'sala', tenant_id: 'otro' });
    expect(res.clave).toMatch(/^[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}$/);
    expect(writes[0].body).toEqual({ email: 'eva@x.es', password: res.clave, email_confirm: true });
    expect(writes[1].body).toEqual({ id: 'nuevo', email: 'eva@x.es', rol: 'sala', tenant_id: 'guerra', debe_cambiar_password: true });
  });

  it('no deja cuentas a medias ni acepta datos raros', async () => {
    profileFails = true;
    expect((await call(JEFE, { accion: 'crear', email: 'eva@x.es', rol: 'sala' })).ok).toBe(false);
    expect(writes.at(-1)).toMatchObject({ method: 'DELETE', path: '/auth/v1/admin/users/nuevo' });
    expect((await call(JEFE, { accion: 'crear', email: 'repetido@x.es', rol: 'sala' })).error).toMatch(/ya tiene cuenta/);
    expect((await call(JEFE, { accion: 'crear', email: 'eva', rol: 'sala' })).ok).toBe(false);
    expect((await call(JEFE, { accion: 'crear', email: 'eva@x.es', rol: 'dios' })).ok).toBe(false);
  });

  it('cambia la clave, el permiso y quita el acceso', async () => {
    expect((await call(JEFE, { accion: 'clave', id: ANA })).clave).toBeTruthy();
    expect((await call(JEFE, { accion: 'rol', id: ANA, rol: 'superadmin' })).ok).toBe(true);
    expect((await call(JEFE, { accion: 'quitar', id: ANA })).ok).toBe(true);
    expect(writes.map((w) => w.method)).toEqual(['PATCH', 'PUT', 'PATCH', 'DELETE']);
  });
});
