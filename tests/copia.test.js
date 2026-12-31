// @vitest-environment node
// Ejecuta el vigía nocturno de verdad contra un Supabase de mentira.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { BACKUP_TABLES, SKIPPED_TABLES, keyOf } from '../scripts/copia-tablas.mjs';

let server, url, db, files, reports, previous, mode;

const reply = (res, body, status = 200, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

function handle(req, res, body) {
  const { pathname, searchParams: q } = new URL(req.url, url);
  if (pathname === '/rest/v1/') return reply(res, { definitions: db });
  const table = pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
  if (table) {
    if (req.method === 'POST') { reports.push(JSON.parse(body)); return reply(res, null, 201); }
    if (q.get('copia->>completa')) return reply(res, previous ? [{ copia: previous }] : []);
    if (mode === 'sin permiso' && table === 'bebidas_productos') return reply(res, { message: 'denied' }, 403);
    const key = keyOf(table);
    const after = Number(q.get(key)?.slice(3) || 0);
    if (req.method === 'HEAD') return reply(res, '', 200, { 'content-range': `0-0/${db[table].length}` });
    return reply(res, db[table].filter(r => r[key] > after).slice(0, Math.min(1000, Number(q.get('limit')))));
  }
  if (pathname.startsWith('/storage/v1/bucket')) return reply(res, { public: false });
  if (pathname.includes('/object/list/')) return reply(res, Object.keys(files).sort().reverse().map(name => ({ name })));
  if (req.method === 'DELETE') { JSON.parse(body).prefixes.forEach(f => delete files[f]); return reply(res, []); }
  const name = pathname.split('/').at(-1);
  if (req.method === 'POST') { files[name] = body; return reply(res, {}); }
  return reply(res, mode === 'dañada' ? files[name].subarray(0, 40) : files[name]);
}

const run = () => new Promise((resolve) => {
  execFile(process.execPath, ['scripts/nightly-ops.mjs'], {
    env: { PATH: process.env.PATH, SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: 'k', TENANT_ID: 't', RETRY_MS: '1' },
  }, (err) => resolve(err?.code ?? 0));
});
const names = () => Object.keys(files).sort();

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c)).on('end', () => handle(req, res, Buffer.concat(chunks)));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server.close());
beforeEach(() => {
  db = Object.fromEntries([...BACKUP_TABLES, ...SKIPPED_TABLES].map(t => [t, [{ [keyOf(t)]: 1 }]]));
  db.clientes = Array.from({ length: 2300 }, (_, i) => ({ id: i + 1, nombre: `Cliente ${i}` }));
  files = {};
  reports = [];
  previous = null;
  mode = '';
});

it('todas las tablas de la base de datos están en la copia o descartadas a propósito', () => {
  const tables = [...readFileSync('supabase/esquema.sql', 'utf8').matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map(m => m[1]);
  expect(tables.length).toBeGreaterThan(15);
  expect(tables.filter(t => !BACKUP_TABLES.includes(t) && !SKIPPED_TABLES.includes(t))).toEqual([]);
});

it('copia todas las filas y borra solo las antiguas que sobran', async () => {
  const old = Array.from({ length: 9 }, (_, i) => `el-guerra-2020-01-0${i + 1}.json.gz`);
  [...old, 'otro.txt'].forEach(f => { files[f] = Buffer.from('x'); });
  expect(await run()).toBe(0);
  const { copia } = reports[0];
  expect(copia).toMatchObject({ completa: true, avisos: [], alertas: [], guardadas: 7 });
  expect(JSON.parse(gunzipSync(files[copia.archivo])).tables.clientes).toEqual(db.clientes);
  expect(names()).toEqual([...old.slice(3), copia.archivo, 'otro.txt'].sort());
});

it('una copia a medias se marca y no pisa a la buena', async () => {
  await run();
  const good = files[names()[0]];
  mode = 'sin permiso';
  expect(await run()).toBe(1);
  expect(reports[1]).toMatchObject({ estado_salud: 'critico', copia: { completa: false } });
  expect(names()).toHaveLength(2);
  expect(files[reports[0].copia.archivo]).toBe(good);
});

it('una copia dañada no se queda guardada', async () => {
  mode = 'dañada';
  expect(await run()).toBe(1);
  expect(names()).toEqual([]);
  expect(reports[0].copia.completa).toBe(false);
});

it('si desaparecen datos, avisa y no borra ninguna copia', async () => {
  previous = { filas: { clientes: 2300 } };
  db.clientes = db.clientes.slice(0, 5);
  files['el-guerra-2020-01-01-incompleta.json.gz'] = Buffer.from('x');
  expect(await run()).toBe(1);
  expect(reports[0].copia.alertas).toHaveLength(1);
  expect(names()).toContain('el-guerra-2020-01-01-incompleta.json.gz');
});
