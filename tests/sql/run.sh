#!/bin/bash
# Pruebas de la base de datos en un Postgres vacío (PGHOST, PGUSER, PGPASSWORD...). Nunca contra Supabase.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-}" in *supabase*) echo 'Esto no se ejecuta contra Supabase'; exit 1;; esac
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
export PGOPTIONS='-c client_min_messages=error'
sql() { psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }
nueva() { sql -d postgres -c "drop database if exists $1" -c "create database $1"; sql -d "$1" -f tests/sql/preparar.sql -f supabase/esquema.sql; }

echo '- El esquema carga y el SQL de puesta al día se puede repetir'
nueva eg_prueba
sql -d eg_prueba -f supabase/PONER_AL_DIA.sql -f supabase/PONER_AL_DIA.sql > "$TMP/dia"
if grep -q FALTA "$TMP/dia"; then cat "$TMP/dia"; exit 1; fi

echo '- Horario, permisos y stock'
TZ=Europe/Madrid node tests/sql/horario.mjs > "$TMP/horario.sql"
sql -d eg_prueba -f "$TMP/horario.sql" -f tests/sql/casos.sql > /dev/null

echo '- Una copia restaurada en una base vacía es idéntica'
tablas=$(node -e "import('./scripts/copia-tablas.mjs').then(m => console.log(m.BACKUP_TABLES.join(' ')))")
volcar() {
  local q="select json_build_object('fecha', 'prueba', 'tables', json_object_agg(t, j)) from ("
  for t in $tablas; do q+="select '$t' t, (select coalesce(json_agg(x order by x::text), '[]') from public.$t x where tenant_id = 'el-guerra-granada') j union all "; done
  sql -d "$1" -c "${q% union all })q"
}
# Una fila de antes de que existiera la regla del teléfono: también tiene que volver
sql -d eg_prueba -c "alter table reservas drop constraint chk_reservas_telefono; update reservas set telefono = '12' where id = (select min(id) from reservas); alter table reservas add constraint chk_reservas_telefono check (telefono ~ '^\\+?[0-9]{9,15}\$') not valid"
volcar eg_prueba > "$TMP/copia.json"
nueva eg_restaurada
sql -d eg_restaurada -c "insert into auth.users select ('00000000-0000-0000-0000-00000000000' || g)::uuid from generate_series(1, 3) g"
node scripts/restaurar-copia.mjs "$TMP/copia.json" "$TMP/restaurar.sql" > /dev/null
sql -d eg_restaurada -f "$TMP/restaurar.sql" -f "$TMP/restaurar.sql" > /dev/null
volcar eg_restaurada > "$TMP/copia2.json"
# Se comparan los valores: 50 y 50.00 son el mismo importe
node -e "const r = (f) => JSON.parse(require('fs').readFileSync(f)); require('assert').deepStrictEqual(r(process.argv[1]), r(process.argv[2]))" "$TMP/copia.json" "$TMP/copia2.json"
# El ensayo, con una copia de antes de que existieran las alergias
node -e "const fs = require('fs'), c = JSON.parse(fs.readFileSync(process.argv[1])); c.tables.reservas.forEach((r) => delete r.alergias); fs.writeFileSync(process.argv[1], JSON.stringify(c))" "$TMP/copia.json"
COPIA="$TMP/copia.json" node scripts/ensayar-copia.mjs > "$TMP/ensayo" 2>&1 || { cat "$TMP/ensayo"; exit 1; }
sql -d postgres -c 'drop database eg_prueba' -c 'drop database eg_restaurada'
echo 'Base de datos: todo bien'
