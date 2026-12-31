// scripts/restaurar-copia.mjs — Convierte una copia en un SQL que recupera lo que falte.
//   node scripts/restaurar-copia.mjs el-guerra-2027-01-01.json.gz restaurar.sql [clientes,reservas]
// El SQL solo añade filas que no estén: nunca borra ni cambia lo que hay. O entra todo o nada.
// (si se borró una bebida, sus movimientos antiguos siguen ahí pero ya sin enlazar con ella).
// En una base recién creada con supabase/esquema.sql, antes: delete from public.zonas;
// Lleva datos de clientes: no se sube al repositorio y se borra al terminar.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { BACKUP_TABLES, keyOf } from './copia-tablas.mjs';

const [, , input, output, only] = process.argv;
if (!input || !output) {
  console.error('Uso: node scripts/restaurar-copia.mjs copia.json.gz restaurar.sql [tabla,tabla]');
  process.exit(1);
}

const raw = readFileSync(input);
const backup = JSON.parse(raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw);
const wanted = only ? only.split(',').map((t) => t.trim()) : BACKUP_TABLES;
const unknown = wanted.filter((t) => !BACKUP_TABLES.includes(t));
if (unknown.length > 0) {
  console.error(`Tablas desconocidas: ${unknown.join(', ')}`);
  process.exit(1);
}

const tables = BACKUP_TABLES.filter((t) => wanted.includes(t) && backup.tables[t]?.length > 0);
const tag = `$c${randomBytes(8).toString('hex')}$`;
const CHUNK = 500;
const out = [`-- Copia del ${backup.fecha}${backup.completa === false ? ' (INCOMPLETA)' : ''}`, 'begin;'];

// Sin auditoría, horario ni contadores de visitas: los datos vuelven tal como estaban
tables.forEach((t) => out.push(`alter table public.${t} disable trigger user;`));
// Una regla puesta más tarde no puede impedir que vuelva una fila antigua: se quitan y se ponen otra vez al final
const list = tables.map((t) => `'public.${t}'::regclass`).join(', ');
if (tables.length > 0) {
  out.push(`create temp table reglas_copia on commit drop as
  select conrelid::regclass::text tabla, conname nombre, pg_get_constraintdef(oid) regla, convalidated comprobada
  from pg_constraint where contype = 'c' and conrelid in (${list});
do $$ declare r record; begin
  for r in select * from reglas_copia loop execute format('alter table %s drop constraint %I', r.tabla, r.nombre); end loop;
end $$;`);
}
for (const t of tables) {
  const rows = backup.tables[t];
  const cols = Object.keys(rows[0]).map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
  // Un usuario sin cuenta en Supabase no se puede recuperar: se le crea antes en Authentication
  const filter = t === 'perfiles' ? ' where exists (select 1 from auth.users u where u.id = r.id)' : '';
  for (let i = 0; i < rows.length; i += CHUNK) {
    out.push(
      `insert into public.${t} (${cols}) overriding system value select ${cols} from ` +
      `jsonb_populate_recordset(null::public.${t}, ${tag}${JSON.stringify(rows.slice(i, i + CHUNK))}${tag}::jsonb) r${filter} on conflict do nothing;`
    );
  }
  if (typeof rows[0][keyOf(t)] === 'number' && keyOf(t) === 'id') {
    out.push(`select setval(pg_get_serial_sequence('public.${t}', 'id'), (select max(id) from public.${t}));`);
  }
}
if (tables.length > 0) {
  out.push(`do $$ declare r record; begin
  for r in select * from reglas_copia loop
    execute format('alter table %s add constraint %I %s not valid', r.tabla, r.nombre, regexp_replace(r.regla, ' NOT VALID$', ''));
    begin
      if r.comprobada then execute format('alter table %s validate constraint %I', r.tabla, r.nombre); end if;
    exception when check_violation then null; -- hay filas antiguas que no la cumplen: solo se exige a las nuevas
    end;
  end loop;
end $$;`);
}
tables.forEach((t) => out.push(`alter table public.${t} enable trigger user;`));
out.push('commit;', '');
writeFileSync(output, out.join('\n'), { mode: 0o600 });
console.log(`${output}: ${tables.length} tablas de la copia del ${backup.fecha}.`);
