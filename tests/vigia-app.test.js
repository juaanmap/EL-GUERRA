import { afterEach, describe, expect, it, vi } from 'vitest';
import { TITLE, findFailures, getChecks, report } from '../scripts/vigia-app.mjs';

const checks = getChecks({ app: 'https://app/', supabase: 'https://db', key: 'k' });
/** Todo bien salvo lo que se cambie. */
const serve = (change = {}) => vi.stubGlobal('fetch', vi.fn(async (url) => {
  const all = { 'https://app/': [200, '<div id="auth-screen">'], rest: [401, ''], auth: [200, '{}'], functions: [403, ''], ...change };
  const [status, text] = all[url] ?? all[new URL(url).pathname.split('/')[1]];
  if (!status) throw new TypeError('sin red');
  return new Response(text, { status });
}));
afterEach(() => vi.unstubAllGlobals());

describe('vigía de la app', () => {
  it('calla si todo responde', async () => {
    serve();
    expect(await findFailures(checks, 0)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('dice qué se ha caído', async () => {
    serve({ rest: [540, ''], auth: [0], 'https://app/': [200, 'otra página'] });
    expect(await findFailures(checks, 0)).toEqual(['La página de la app no abre', 'La base de datos no responde', 'No se puede entrar con correo y contraseña']);
  });

  it('un tropiezo suelto no cuenta', async () => {
    serve();
    fetch.mockImplementationOnce(async () => new Response('', { status: 503 }));
    expect(await findFailures(checks, 0)).toEqual([]);
  });

  it('avisa una vez al caerse y otra al volver', async () => {
    const issues = [];
    const github = async (method, path, body) => {
      if (method === 'GET') return issues.filter((i) => i.state === 'open');
      if (path === 'issues') issues.push({ number: 1, state: 'open', ...body });
      if (method === 'PATCH') Object.assign(issues[0], body);
      return {};
    };
    expect(await report([], github)).toBe('sin cambios');
    expect(await report(['x'], github)).toBe('abierta');
    expect(await report(['x'], github)).toBe('sin cambios');
    expect(issues).toHaveLength(1);
    expect(issues[0].title).toBe(TITLE);
    expect(await report([], github)).toBe('cerrada');
    expect(issues[0].state).toBe('closed');
  });
});
