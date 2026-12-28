-- El Guerra · El asistente cambia reservas y contesta con lo que Dirección escriba en la app. Se puede ejecutar varias veces.
begin;

-- Lo que el asistente puede contar del restaurante. Lo escribe Dirección y se envía tal cual.
create table if not exists public.asistente_respuestas (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  tema text not null check (length(trim(tema)) between 1 and 60),
  respuesta text not null check (length(trim(respuesta)) between 1 and 600),
  created_at timestamptz not null default now(),
  unique (tenant_id, tema)
);
alter table public.asistente_respuestas enable row level security;
drop policy if exists respuestas_direccion on public.asistente_respuestas;
create policy respuestas_direccion on public.asistente_respuestas for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
revoke all on public.asistente_respuestas from anon, authenticated;
grant select, insert, update, delete on public.asistente_respuestas to authenticated;
grant select on public.asistente_respuestas to service_role;

create or replace function public.bot_mis_reservas(p_tenant text, p_telefono text) returns jsonb
language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'fecha', fecha, 'turno', turno, 'hora', left(hora, 5), 'personas', personas,
    'nombre', nombre, 'zona', zona, 'estado', estado, 'alergias', alergias, 'celebracion', celebracion) order by fecha, hora), '[]')
  from public.reservas
  where tenant_id = p_tenant and public.telefono_normal(telefono) = public.telefono_normal(p_telefono)
    and fecha >= (now() at time zone 'Europe/Madrid')::date and estado <> 'Cancelada';
$function$;

-- Como bot_disponibilidad, pero sin contar la propia reserva y, si se puede, sin moverla de salón
create or replace function public.bot_disponibilidad_cambio(
  p_tenant text, p_telefono text, p_id bigint, p_fecha date, p_turno text, p_personas integer, p_ambiente text
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  h record;
  v_actual text;
  v_zona text;
begin
  select zona into v_actual from public.reservas
  where id = p_id and tenant_id = p_tenant and public.telefono_normal(telefono) = public.telefono_normal(p_telefono);
  if not found then raise exception 'Reserva desconocida'; end if;
  select * into h from public.horario_turno(p_tenant, p_fecha, p_turno);
  select z.nombre into v_zona
  from public.zonas z
  left join public.cierres_zona c on c.tenant_id = z.tenant_id and c.zona_nombre = z.nombre and c.fecha = p_fecha
  where z.tenant_id = p_tenant
    and not coalesce(c.cerrada, not z.activa)
    and (coalesce(p_ambiente, '') = '' or z.ambiente = p_ambiente)
    and z.aforo_orientativo >= p_personas + coalesce((select sum(r.personas) from public.reservas r
      where r.tenant_id = p_tenant and r.fecha = p_fecha and r.turno = p_turno and r.zona = z.nombre and r.estado <> 'Cancelada' and r.id <> p_id), 0)
  order by (z.nombre = v_actual) desc, (z.ambiente = 'Interior') desc, z.id
  limit 1;
  return jsonb_build_object('abierto', h.abierto, 'desde', to_char(h.desde, 'HH24:MI'), 'hasta', to_char(h.hasta, 'HH24:MI'), 'zona', v_zona);
end;
$function$;

create or replace function public.bot_cambiar(
  p_tenant text, p_telefono text, p_id bigint, p_fecha date, p_turno text, p_hora text, p_nombre text,
  p_personas integer, p_ambiente text, p_notas text, p_alergias text, p_celebracion text
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_ahora timestamp := now() at time zone 'Europe/Madrid';
  v_antes public.reservas;
  v_zona text;
  v_estado text;
begin
  if p_turno not in ('Mediodía', 'Noche') then raise exception 'Turno inválido'; end if;
  if p_personas not between 1 and 200 then raise exception 'Personas debe ser entre 1 y 200'; end if;
  if p_fecha not between v_ahora::date and v_ahora::date + 90 then return jsonb_build_object('ok', false, 'motivo', 'fecha'); end if;
  if p_fecha + p_hora::time < v_ahora + interval '30 minutes' then return jsonb_build_object('ok', false, 'motivo', 'pronto'); end if;

  perform pg_advisory_xact_lock(hashtext(p_tenant || '|bot|' || p_fecha::text || '|' || p_turno));
  select * into v_antes from public.reservas
  where id = p_id and tenant_id = p_tenant and public.telefono_normal(telefono) = public.telefono_normal(p_telefono)
    and fecha >= v_ahora::date and estado <> 'Cancelada' for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_esta'); end if;
  v_zona := public.bot_disponibilidad_cambio(p_tenant, p_telefono, p_id, p_fecha, p_turno, p_personas, p_ambiente) ->> 'zona';
  if v_zona is null then return jsonb_build_object('ok', false, 'motivo', 'completo'); end if;

  -- Un grupo ya aprobado vuelve a revisarse si cambia de día, de turno o de número
  v_estado := case when p_personas < 12 then 'Confirmada'
    when v_antes.estado = 'Confirmada' and (v_antes.fecha, v_antes.turno, v_antes.personas) = (p_fecha, p_turno, p_personas) then 'Confirmada'
    else 'Pendiente grupo' end;
  update public.reservas set fecha = p_fecha, turno = p_turno, hora = p_hora, personas = p_personas, zona = v_zona, estado = v_estado,
    nombre = coalesce(nullif(left(trim(p_nombre), 80), ''), nombre),
    -- Lo que apuntó el equipo no se borra: lo nuevo se añade
    notas = case when coalesce(p_notas, '') = '' or position(p_notas in coalesce(notas, '')) > 0 then notas else concat_ws(' · ', nullif(notas, ''), left(p_notas, 200)) end,
    alergias = coalesce(nullif(left(p_alergias, 120), ''), alergias),
    celebracion = coalesce(nullif(left(p_celebracion, 80), ''), celebracion)
  where id = p_id;
  return jsonb_build_object('ok', true, 'zona', v_zona, 'estado', v_estado);
end;
$function$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'bot\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- Debe salir: listo
select case when to_regclass('public.asistente_respuestas') is not null
  and to_regprocedure('public.bot_cambiar(text,text,bigint,date,text,text,text,integer,text,text,text,text)') is not null then 'listo' else 'FALTA' end as resultado;
