// scripts/ensayar-copia.mjs — Ensayo de verdad: baja la última copia, la restaura en un Postgres vacío y compara.
// Los registros de GitHub son públicos: aquí solo se escriben tablas, cantidades y códigos de error, nunca datos.
//   PGHOST=… PGUSER=… PGPASSWORD=… SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/ensayar-copia.mjs
// Con COPIA=fichero.json.gz usa ese fichero en vez de bajarla.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { BACKUP_TABLES } from './copia-tablas.mjs';

const DB = 'eg_ensayo';
if (/supabase/.test(process.env.PGHOST || '')) throw new Error('El ensayo no se hace contra Supabase');
const dir = mkdtempSync(join(tmpdir(), 'ensayo-'));

async function download() {
  if (process.env.COPIA) return { name: 'fichero local', raw: readFileSync(process.env.COPIA) };
  const base = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!base || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  const call = async (path, init = {}) => {
    const res = await fetch(`${base}/storage/v1/object/${path}`, {
      ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    });
    if (!res.ok) throw new Error(`El almacén de copias responde ${res.status}`);
    return res;
  };
  const list = await (await call('list/backups', {
    method: 'POST', body: JSON.stringify({ prefix: '', limit: 1000, sortBy: { column: 'name', order: 'desc' } }),
  })).json();
  const latest = list.map((f) => f.name).find((n) => /^el-guerra-\d{4}-\d{2}-\d{2}(-\d{6})?\.json\.gz$/.test(n));
  if (!latest) throw new Error('No hay ninguna copia completa');
  return { name: latest, raw: Buffer.from(await (await call(`authenticated/backups/${encodeURIComponent(latest)}`)).arrayBuffer()) };
}

/** Los errores de Postgres pueden citar una fila entera: solo se enseñan el código y los nombres de tabla y regla. */
function psql(db, args, step) {
  const run = spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-d', db, ...args], {
    encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PGOPTIONS: '-c client_min_messages=error' },
  });
  if (run.status !== 0) {
    const pick = (re) => (run.stderr || '').match(re)?.[1] || '';
    throw new Error(`${step}: código ${pick(/ERROR:\s+([0-9A-Z]{5}):/) || 'desconocido'} ${pick(/^TABLE NAME:\s+(\w+)$/m)} ${pick(/^CONSTRAINT NAME:\s+(\w+)$/m)}`.trim());
  }
  return run.stdout.trim();
}

async function rehearse() {
  const { name, raw } = await download();
  const zipped = raw[0] === 0x1f && raw[1] === 0x8b;
  const copy = JSON.parse(zipped ? gunzipSync(raw) : raw);
  const input = join(dir, 'copia.json');
  const output = join(dir, 'restaurar.sql');
  writeFileSync(input, JSON.stringify(copy), { mode: 0o600 });

  psql('postgres', ['-c', `drop database if exists ${DB}`, '-c', `create database ${DB}`], 'Crear la base vacía');
  psql(DB, ['-f', 'tests/sql/preparar.sql', '-f', 'supabase/esquema.sql'], 'Cargar el esquema');
  psql(DB, ['-c', 'delete from public.zonas'], 'Vaciar los salones de serie'); // si no, taparían los de la copia
  const users = (copy.tables.perfiles || []).map((p) => String(p.id)).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (users.length) psql(DB, ['-c', `insert into auth.users values ${users.map((id) => `('${id}')`).join(',')}`], 'Crear las cuentas');

  const make = spawnSync('node', ['scripts/restaurar-copia.mjs', input, output], { encoding: 'utf8' });
  if (make.status !== 0) throw new Error('No se ha podido generar el SQL de restauración');
  psql(DB, ['-f', output], 'Restaurar');

  // Fila a fila: todo lo que hay en la copia tiene que estar igual en la base restaurada.
  // Las columnas creadas después de la copia no se miran: ahí no podían estar.
  let bad = 0;
  for (const table of BACKUP_TABLES) {
    const rows = copy.tables[table] || [];
    const total = Number(psql(DB, ['-c', `select count(*) from public.${table} where true`], `Contar ${table}`));
    let same = 0;
    if (rows.length) {
      const file = join(dir, 'comparar.sql');
      const tag = '$ensayo_7f3a$';
      writeFileSync(file, `with c as (select r.v from jsonb_array_elements(${tag}${JSON.stringify(rows)}${tag}::jsonb) r(v)),
        sobran as (select coalesce(array_agg(attname::text), '{}') ks from pg_attribute
          where attrelid = 'public.${table}'::regclass and attnum > 0 and not (select v ? attname::text from c limit 1)),
        n as (select to_jsonb(x) - (select ks from sobran) v from c, jsonb_populate_record(null::public.${table}, c.v) x)
        select count(*) from (select v from n intersect all select to_jsonb(t) - (select ks from sobran) from public.${table} t) i;`, { mode: 0o600 });
      same = Number(psql(DB, ['-f', file], `Comparar ${table}`));
    }
    const ok = same === rows.length;
    if (!ok) bad += 1;
    console.log(`${ok ? 'bien ' : 'FALLA'} ${table}: ${rows.length} en la copia, ${same} iguales, ${total} en total`);
  }
  const loose = psql(DB, ['-c', "select string_agg(conrelid::regclass || '.' || conname, ', ') from pg_constraint where contype = 'c' and not convalidated"], 'Mirar las reglas');
  if (loose) console.log(`Aviso: hay filas antiguas que no cumplen estas reglas (vuelven igual): ${loose}`);
  if (bad) throw new Error(`${bad} tablas no han vuelto igual`);
  if (!copy.tables.clientes?.length) throw new Error('La copia no tiene clientes');
  console.log(`Ensayo superado con ${name}: la copia se puede restaurar entera.`);
}

try {
  await rehearse();
} catch (err) {
  console.error('Ensayo fallido:', err instanceof SyntaxError ? 'la copia no se puede leer' : err.message);
  process.exitCode = 1;
} finally {
  try { psql('postgres', ['-c', `drop database if exists ${DB}`], 'Limpiar'); } catch { /* base temporal */ }
  rmSync(dir, { recursive: true, force: true });
}
