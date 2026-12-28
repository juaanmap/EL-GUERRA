-- El Guerra · Lo que usa el asistente de WhatsApp (y después el de voz). Se puede ejecutar varias veces.
-- Solo pueden llamarlo las funciones de Supabase: ni la app ni nadie de fuera.
begin;

-- Los móviles españoles se guardan con 9 cifras, como los apunta el equipo; los demás, con su prefijo
create or replace function public.telefono_normal(p_telefono text) returns text
language sql immutable set search_path to 'public'
as $function$
  select case when d ~ '^(0034|34)[0-9]{9}$' then right(d, 9) when d ~ '^[0-9]{9}$' then d
    else '+' || regexp_replace(d, '^00', '') end
  from (select regexp_replace(coalesce(p_telefono, ''), '[^0-9]', '', 'g') d) x;
$function$;

-- Horario del turno y un salón abierto donde quepan. zona = null: ese turno está completo.
create or replace function public.bot_disponibilidad(
  p_tenant text, p_fecha date, p_turno text, p_personas integer, p_ambiente text
) returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  h record;
  v_zona text;
begin
  select * into h from public.horario_turno(p_tenant, p_fecha, p_turno);
  select z.nombre into v_zona
  from public.zonas z
  left join public.cierres_zona c on c.tenant_id = z.tenant_id and c.zona_nombre = z.nombre and c.fecha = p_fecha
  where z.tenant_id = p_tenant
    and not coalesce(c.cerrada, not z.activa)
    and (coalesce(p_ambiente, '') = '' or z.ambiente = p_ambiente)
    and z.aforo_orientativo >= p_personas + coalesce((select sum(r.personas) from public.reservas r
      where r.tenant_id = p_tenant and r.fecha = p_fecha and r.turno = p_turno and r.zona = z.nombre and r.estado <> 'Cancelada'), 0)
  order by (z.ambiente = 'Interior') desc, z.id
  limit 1;
  return jsonb_build_object('abierto', h.abierto, 'desde', to_char(h.desde, 'HH24:MI'), 'hasta', to_char(h.hasta, 'HH24:MI'), 'zona', v_zona);
end;
$function$;

create or replace function public.bot_crear_reserva(
  p_tenant text, p_origen text, p_fecha date, p_turno text, p_hora text, p_nombre text, p_telefono text,
  p_personas integer, p_ambiente text, p_notas text, p_alergias text, p_celebracion text
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tel text := public.telefono_normal(p_telefono);
  v_nombre text := left(trim(coalesce(p_nombre, '')), 80);
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_zona text;
  v_estado text;
  v_id bigint;
begin
  if p_origen not in ('WhatsApp', 'Voz IA') then raise exception 'Origen desconocido'; end if;
  if p_turno not in ('Mediodía', 'Noche') then raise exception 'Turno inválido'; end if;
  if v_nombre = '' then raise exception 'Nombre requerido'; end if;
  if p_personas not between 1 and 200 then raise exception 'Personas debe ser entre 1 y 200'; end if;
  if p_fecha not between v_hoy and v_hoy + 90 then return jsonb_build_object('ok', false, 'motivo', 'fecha'); end if;
  if p_fecha + p_hora::time < (now() at time zone 'Europe/Madrid') + interval '30 minutes' then
    return jsonb_build_object('ok', false, 'motivo', 'pronto');
  end if;

  -- De una en una por turno: dos conversaciones a la vez no pueden llevarse el mismo sitio
  perform pg_advisory_xact_lock(hashtext(p_tenant || '|bot|' || p_fecha::text || '|' || p_turno));
  if (select count(*) from public.reservas where tenant_id = p_tenant and public.telefono_normal(telefono) = v_tel
      and fecha >= v_hoy and estado <> 'Cancelada') >= 3 then
    return jsonb_build_object('ok', false, 'motivo', 'demasiadas');
  end if;
  v_zona := public.bot_disponibilidad(p_tenant, p_fecha, p_turno, p_personas, p_ambiente) ->> 'zona';
  if v_zona is null then return jsonb_build_object('ok', false, 'motivo', 'completo'); end if;

  -- El nombre y las notas de un cliente conocido no los cambia un mensaje
  insert into public.clientes (tenant_id, telefono, nombre, visitas, zona_favorita, notas)
  values (p_tenant, v_tel, v_nombre, 1, v_zona, '')
  on conflict (tenant_id, telefono) do update set visitas = clientes.visitas + 1;

  v_estado := case when p_personas >= 12 then 'Pendiente grupo' else 'Confirmada' end;
  insert into public.reservas (tenant_id, fecha, turno, hora, nombre, telefono, personas, zona, estado, origen, notas, alergias, celebracion)
  values (p_tenant, p_fecha, p_turno, p_hora, v_nombre, v_tel, p_personas, v_zona, v_estado, p_origen,
    left(coalesce(p_notas, ''), 200), left(coalesce(p_alergias, ''), 120), left(coalesce(p_celebracion, ''), 80))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'zona', v_zona, 'estado', v_estado);
end;
$function$;

create or replace function public.bot_mis_reservas(p_tenant text, p_telefono text) returns jsonb
language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'fecha', fecha, 'hora', left(hora, 5), 'personas', personas, 'nombre', nombre)
    order by fecha, hora), '[]')
  from public.reservas
  where tenant_id = p_tenant and public.telefono_normal(telefono) = public.telefono_normal(p_telefono)
    and fecha >= (now() at time zone 'Europe/Madrid')::date and estado <> 'Cancelada';
$function$;

-- Solo cancela reservas de ese mismo teléfono
create or replace function public.bot_cancelar(p_tenant text, p_telefono text, p_id bigint) returns boolean
language plpgsql security definer set search_path to 'public'
as $function$
begin
  update public.reservas set estado = 'Cancelada'
  where id = p_id and tenant_id = p_tenant and public.telefono_normal(telefono) = public.telefono_normal(p_telefono)
    and fecha >= (now() at time zone 'Europe/Madrid')::date and estado <> 'Cancelada';
  return found;
end;
$function$;

-- Un aviso para el equipo, en "Notas para el siguiente turno"
create or replace function public.bot_avisar(p_tenant text, p_autor text, p_texto text) returns void
language sql security definer set search_path to 'public'
as $function$
  insert into public.notas_relevo (tenant_id, fecha, turno, texto, autor)
  select p_tenant, l::date, case when extract(hour from l) < 17 then 'Mediodía' else 'Noche' end, left(p_texto, 500), p_autor
  from (select now() at time zone 'Europe/Madrid' l) x;
$function$;

-- Guarda un mensaje que llega. 'nuevo', 'repetido' (Meta reenvía), 'freno' (demasiados de ese teléfono) o 'tope' (gasto del mes).
create or replace function public.bot_recibir(p_tenant text, p_telefono text, p_mensaje_id text, p_texto text, p_tope integer) returns text
language plpgsql security definer set search_path to 'public'
as $function$
begin
  insert into public.whatsapp_mensajes (message_id, tenant_id, telefono) values (p_mensaje_id, p_tenant, p_telefono) on conflict do nothing;
  if not found then return 'repetido'; end if;
  delete from public.whatsapp_mensajes where created_at < now() - interval '60 days';
  delete from public.whatsapp_sesiones where updated_at < now() - interval '7 days';
  if (select count(*) from public.whatsapp_mensajes where tenant_id = p_tenant and telefono = p_telefono
      and created_at > now() - interval '1 hour') > 40 then return 'freno'; end if;
  if (select count(*) from public.whatsapp_mensajes where tenant_id = p_tenant and created_at >= date_trunc('month', now())) > p_tope then return 'tope'; end if;

  insert into public.whatsapp_sesiones as s (tenant_id, telefono, datos)
  values (p_tenant, p_telefono, jsonb_build_object('pendientes', jsonb_build_array(p_texto), 'ultimo', p_mensaje_id))
  on conflict (tenant_id, telefono) do update set
    -- Tras 3 horas de silencio se empieza de nuevo
    paso = case when s.updated_at < now() - interval '3 hours' then 'INICIO' else s.paso end,
    datos = (case when s.updated_at < now() - interval '3 hours' then '{}' else s.datos end)
      || jsonb_build_object('ultimo', p_mensaje_id, 'pendientes',
        (case when s.updated_at < now() - interval '3 hours' then '[]' else coalesce(s.datos -> 'pendientes', '[]') end) || jsonb_build_array(p_texto)),
    updated_at = now();
  return 'nuevo';
end;
$function$;

-- Si llegan varios mensajes seguidos solo responde el último, y con todos juntos
create or replace function public.bot_tomar(p_tenant text, p_telefono text, p_mensaje_id text) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare v_sesion public.whatsapp_sesiones;
begin
  select * into v_sesion from public.whatsapp_sesiones
  where tenant_id = p_tenant and telefono = p_telefono and datos ->> 'ultimo' = p_mensaje_id for update;
  if not found or jsonb_array_length(coalesce(v_sesion.datos -> 'pendientes', '[]')) = 0 then return null; end if;
  update public.whatsapp_sesiones set datos = datos - 'pendientes' where id = v_sesion.id;
  return jsonb_build_object('paso', v_sesion.paso, 'textos', v_sesion.datos -> 'pendientes', 'memoria', coalesce(v_sesion.datos -> 'memoria', '{}'));
end;
$function$;

create or replace function public.bot_guardar(p_tenant text, p_telefono text, p_paso text, p_memoria jsonb) returns void
language sql security definer set search_path to 'public'
as $function$
  update public.whatsapp_sesiones set paso = p_paso, datos = datos || jsonb_build_object('memoria', p_memoria), updated_at = now()
  where tenant_id = p_tenant and telefono = p_telefono;
$function$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and (p.proname like 'bot\_%' or p.proname = 'telefono_normal') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- Debe salir: listo
select case when to_regprocedure('public.bot_guardar(text,text,text,jsonb)') is not null
  and not has_function_privilege('authenticated', 'public.bot_mis_reservas(text,text)', 'execute') then 'listo' else 'FALTA' end as resultado;
