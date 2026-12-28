-- El Guerra · Días especiales, temporadas y datos para preparar mesas. Se puede ejecutar varias veces.
-- Va después del 04. No toca las reservas que ya existen.
begin;

-- 1) HORARIO EDITABLE desde Dirección. Manda el día especial; si no hay, la temporada; si no, lo de siempre:
--    comidas de 13:30 a 16:00 todos los días y cenas de 20:00 a 23:00 viernes y sábado que no sean festivo.
create table if not exists public.temporadas (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  nombre text not null check (length(trim(nombre)) between 1 and 60),
  desde date not null,
  hasta date not null,
  dias_mediodia smallint[] not null default '{1,2,3,4,5,6,7}' check (dias_mediodia <@ '{1,2,3,4,5,6,7}'::smallint[]),
  dias_noche smallint[] not null default '{5,6}' check (dias_noche <@ '{1,2,3,4,5,6,7}'::smallint[]),
  mediodia_desde time not null default '13:30',
  mediodia_hasta time not null default '16:00',
  noche_desde time not null default '20:00',
  noche_hasta time not null default '23:00',
  created_at timestamptz not null default now(),
  check (desde <= hasta and mediodia_desde <= mediodia_hasta and noche_desde <= noche_hasta)
);
create index if not exists temporadas_fechas_idx on public.temporadas (tenant_id, desde, hasta);

create table if not exists public.dias_especiales (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  fecha date not null,
  nombre text not null default '' check (length(nombre) <= 60),
  mediodia boolean not null default true,
  noche boolean not null default false,
  mediodia_desde time not null default '13:30',
  mediodia_hasta time not null default '16:00',
  noche_desde time not null default '20:00',
  noche_hasta time not null default '23:00',
  created_at timestamptz not null default now(),
  unique (tenant_id, fecha),
  check (mediodia_desde <= mediodia_hasta and noche_desde <= noche_hasta)
);

do $$ declare t text; begin
  foreach t in array array['temporadas', 'dias_especiales'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists horario_leer on public.%I', t);
    execute format('create policy horario_leer on public.%I for select to authenticated
      using (tenant_id = public.current_tenant_id())', t);
    execute format('drop policy if exists horario_direccion on public.%I', t);
    execute format('create policy horario_direccion on public.%I for all to authenticated
      using (tenant_id = public.current_tenant_id() and public.current_user_role() = ''superadmin'')
      with check (tenant_id = public.current_tenant_id() and public.current_user_role() = ''superadmin'')', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if not exists (select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- En festivo se cierra a las 8 de la tarde: no hay cenas aunque sea viernes o sábado. La misma lista está en schedule.js.
create or replace function public.festivo(p_fecha date) returns boolean
language plpgsql immutable set search_path to 'public'
as $function$
declare
  y int := extract(year from p_fecha);
  a int := y % 19;
  c int := y / 100;
  h int := (19 * a + c - c / 4 - (8 * c + 13) / 25 + 15) % 30;
  i int := h - (h / 28) * (1 - (29 / (h + 1)) * ((21 - a) / 11));
  j int := (y + y / 4 + i + 2 - c + c / 4) % 7;
begin
  return to_char(p_fecha, 'MM-DD') in ('01-01', '01-02', '01-06', '02-28', '05-01', '08-15', '10-12', '11-01',
      '12-06', '12-08', '12-24', '12-25', '12-31')
    or p_fecha = make_date(y, 3, 28) + (i - j) - 2; -- Viernes Santo
end;
$function$;

-- Horario de un turno en una fecha. La app hace la misma cuenta en src/utils/schedule.js.
create or replace function public.horario_turno(
  p_tenant text, p_fecha date, p_turno text, out abierto boolean, out desde time, out hasta time
)
language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_dia public.dias_especiales;
  v_temp public.temporadas;
  v_noche boolean := p_turno = 'Noche';
begin
  select * into v_dia from public.dias_especiales where tenant_id = p_tenant and fecha = p_fecha;
  if found then
    abierto := case when v_noche then v_dia.noche else v_dia.mediodia end;
    desde := case when v_noche then v_dia.noche_desde else v_dia.mediodia_desde end;
    hasta := case when v_noche then v_dia.noche_hasta else v_dia.mediodia_hasta end;
    return;
  end if;
  -- Si dos temporadas se pisan, vale la que empezó más tarde
  select * into v_temp from public.temporadas t
  where t.tenant_id = p_tenant and p_fecha between t.desde and t.hasta order by t.desde desc, t.id desc limit 1;
  if found then
    abierto := not (v_noche and public.festivo(p_fecha)) and extract(isodow from p_fecha)::smallint = any (case when v_noche then v_temp.dias_noche else v_temp.dias_mediodia end);
    desde := case when v_noche then v_temp.noche_desde else v_temp.mediodia_desde end;
    hasta := case when v_noche then v_temp.noche_hasta else v_temp.mediodia_hasta end;
    return;
  end if;
  abierto := not v_noche or (extract(isodow from p_fecha) in (5, 6) and not public.festivo(p_fecha));
  desde := case when v_noche then '20:00' else '13:30' end;
  hasta := case when v_noche then '23:00' else '16:00' end;
end;
$function$;
revoke execute on function public.horario_turno(text, date, text) from public, anon, authenticated;

-- Vale para todo lo que entre: app, WhatsApp y llamadas
create or replace function public.comprobar_horario_reserva()
returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_hora time;
  v_horario record;
begin
  -- Cancelar, mover de salón o corregir una reserva antigua no se comprueba
  if tg_op = 'UPDATE' and new.fecha = old.fecha and new.turno = old.turno
    and left(new.hora, 5) = left(old.hora, 5) then return new; end if;
  if new.fecha < (now() at time zone 'Europe/Madrid')::date - 1 then return new; end if;

  if new.hora !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]' then raise exception 'Hora inválida: %', new.hora; end if;
  v_hora := substring(new.hora from '^[0-9]{1,2}:[0-9]{2}')::time;

  select * into v_horario from public.horario_turno(new.tenant_id, new.fecha, new.turno);
  if not v_horario.abierto then
    raise exception 'Ese día no hay %', case when new.turno = 'Noche' then 'cenas' else 'comidas' end;
  end if;
  if v_hora not between v_horario.desde and v_horario.hasta then
    raise exception 'Ese día las reservas de % son de % a %',
      lower(new.turno), to_char(v_horario.desde, 'HH24:MI'), to_char(v_horario.hasta, 'HH24:MI');
  end if;
  return new;
end;
$function$;
revoke execute on function public.comprobar_horario_reserva() from public, anon, authenticated;

-- 2) PREPARAR MESAS: menú cerrado, señal, celebración y alergias de cada reserva
alter table public.reservas
  add column if not exists menu text not null default '' check (length(menu) <= 60),
  add column if not exists num_menus integer check (num_menus between 1 and 500),
  add column if not exists senal_eur numeric(8,2) check (senal_eur > 0),
  add column if not exists senal_pagada boolean not null default false,
  add column if not exists celebracion text not null default '' check (length(celebracion) <= 80),
  add column if not exists alergias text not null default '' check (length(alergias) <= 120);

commit;

notify pgrst, 'reload schema';

-- Debe salir: listo
select case when to_regclass('public.dias_especiales') is not null and to_regclass('public.temporadas') is not null
  and exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'reservas' and column_name = 'alergias')
  then 'listo' else 'falta algo' end as resultado;
