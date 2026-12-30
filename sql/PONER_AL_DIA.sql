-- El Guerra · PONER AL DÍA. Junta los archivos 02c, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13 y 14: con este no hace falta ninguno de los otros.
-- Se puede ejecutar varias veces. No borra datos. Si algo falla, no se aplica nada.
begin;

-- ==================== 02c_permisos_finos ====================
-- Sobra: trg_protect_perfil_fields ya impedía cambiarse el rol
drop trigger if exists proteger_rol_perfil on public.perfiles;
drop function if exists public.proteger_rol_perfil();

-- Solo el historial y las cantidades quedan cerrados: se cambian mediante las funciones stock_*.
-- Las políticas nuevas son: leer, cualquiera del restaurante; escribir el catálogo, solo superadmin.
drop policy if exists tenant_all_bebidas_movimientos on public.bebidas_movimientos;
drop policy if exists tenant_read_bebidas_movimientos on public.bebidas_movimientos;
create policy tenant_read_bebidas_movimientos on public.bebidas_movimientos
  for select to authenticated using (tenant_id = public.current_tenant_id());

do $$
declare t text;
begin
  foreach t in array array['bebidas_productos', 'bebidas_ubicaciones', 'bebidas_frigo_stock', 'eventos_semana'] loop
    execute format('drop policy if exists %I on public.%I', 'tenant_all_' || t, t);
    execute format('drop policy if exists %I on public.%I', 'tenant_read_' || t, t);
    execute format('drop policy if exists %I on public.%I', 'superadmin_write_' || t, t);
    execute format('create policy %I on public.%I for select to authenticated using (tenant_id = public.current_tenant_id())', 'tenant_read_' || t, t);
    execute format('create policy %I on public.%I for all to authenticated
      using (tenant_id = public.current_tenant_id() and public.current_user_role() = ''superadmin'')
      with check (tenant_id = public.current_tenant_id() and public.current_user_role() = ''superadmin'')', 'superadmin_write_' || t, t);
  end loop;
end $$;

-- Lotes: desde la app solo se puede tocar directamente la marca "Prioridad barra"
drop policy if exists tenant_all_bebidas_camara_lotes on public.bebidas_camara_lotes;
drop policy if exists tenant_read_bebidas_camara_lotes on public.bebidas_camara_lotes;
drop policy if exists tenant_prioridad_bebidas_camara_lotes on public.bebidas_camara_lotes;
create policy tenant_read_bebidas_camara_lotes on public.bebidas_camara_lotes
  for select to authenticated using (tenant_id = public.current_tenant_id());
create policy tenant_prioridad_bebidas_camara_lotes on public.bebidas_camara_lotes
  for update to authenticated using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());
revoke insert, update, delete, truncate on public.bebidas_camara_lotes from authenticated;
grant update (prioridad_barra) on public.bebidas_camara_lotes to authenticated;

-- Sin sesión no se toca nada (RLS ya lo impedía; esto es un segundo cerrojo)
revoke all on all tables in schema public from anon;
revoke execute on function public.crear_reserva_con_cliente(date, text, time, text, text, integer, text, text, text) from public, anon;
grant execute on function public.crear_reserva_con_cliente(date, text, time, text, text, integer, text, text, text) to authenticated, service_role;

-- ==================== 03_apuntar_sin_cobertura ====================
-- Apuntes hechos en el móvil, con o sin cobertura. Cada uno trae una clave única (si llega dos
-- veces solo cuenta una) y los segundos que lleva esperando, para saber cuándo se hizo de verdad
-- aunque el reloj del móvil vaya mal. Un mismo móvil los envía en orden, así que solo hay que
-- corregir por lo que hayan apuntado otros móviles mientras tanto.
create or replace function public.stock_sincronizar(
  p_clave uuid, p_dispositivo text, p_operacion text, p_datos jsonb, p_hace_segundos numeric default 0
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant text;
  v_hecho timestamptz := now() - make_interval(secs => least(greatest(coalesce(p_hace_segundos, 0), 0), 2592000)::double precision);
  v_prod bigint := (p_datos ->> 'producto_id')::bigint;
  v_ubi bigint := (p_datos ->> 'ubicacion_id')::bigint;
  v_cant integer := (p_datos ->> 'cantidad')::integer;
  v_cached jsonb;
  v_res jsonb;
  v_ubis bigint[];
  v_contadas integer;
  v_ajuste integer := 0;
  v_mov bigint;
begin
  select tenant_id into v_tenant from public.perfiles where id = auth.uid();
  if v_tenant is null then raise exception 'No autorizado'; end if;
  if p_operacion = 'comprobar' then return jsonb_build_object('ok', true); end if;
  if p_clave is null or v_prod is null then raise exception 'Apunte incompleto'; end if;

  -- De uno en uno por bebida, para que dos móviles no se pisen
  perform pg_advisory_xact_lock(hashtext(v_tenant || ':stock:' || v_prod));

  select respuesta into v_cached from public.bebidas_operaciones
  where tenant_id = v_tenant and idempotency_key = p_clave;
  if found then return v_cached || jsonb_build_object('reintento_idempotente', true); end if;

  if p_operacion = 'mover' then
    v_ubis := array[
      (select id from public.bebidas_ubicaciones where tenant_id = v_tenant and tipo = 'patio' and activa order by orden limit 1),
      (select id from public.bebidas_ubicaciones where tenant_id = v_tenant and tipo = 'camara' and activa order by orden limit 1)
    ];
  else
    v_ubis := array[v_ubi];
  end if;

  -- Sitios que otro móvil contó después de hacerse este apunte: ese conteo ya lo refleja
  select count(distinct (respuesta ->> 'ubicacion_id')::bigint) into v_contadas
  from public.bebidas_operaciones
  where tenant_id = v_tenant and operacion = 'conteo'
    and respuesta ->> 'producto_id' = v_prod::text
    and (respuesta ->> 'ubicacion_id')::bigint = any (v_ubis)
    and (respuesta ->> 'hecho_en')::timestamptz > v_hecho
    and respuesta ->> 'dispositivo' is distinct from p_dispositivo;

  if v_contadas = cardinality(v_ubis) then
    v_res := jsonb_build_object('ok', true, 'omitido', true);
  elsif p_operacion = 'salida' then
    v_res := public.stock_salida_rapida(v_prod, v_ubi, v_cant,
      case when p_datos ->> 'motivo' = 'merma' then 'merma' else 'salida_barra' end, p_clave);
  elsif p_operacion = 'mover' then
    v_res := public.stock_mover_patio_camara(v_prod, v_cant, p_clave);
    if v_contadas > 0 then v_res := v_res || jsonb_build_object('revisar', true); end if;
  elsif p_operacion = 'entrada' then
    v_res := public.stock_entrada_lote(v_prod, v_ubi, v_cant, (p_datos ->> 'caducidad')::date, 'entrada_manual');
  elsif p_operacion = 'conteo' then
    -- Al conteo se le suma lo que otros móviles movieron después de contar
    select coalesce(sum(case when m.ubicacion_destino_id = v_ubi then abs(m.cantidad) else -abs(m.cantidad) end), 0)
    into v_ajuste
    from public.bebidas_movimientos m
    where m.tenant_id = v_tenant and m.producto_id = v_prod and m.created_at > v_hecho
      and m.motivo <> 'cuadre_semanal'
      and v_ubi in (m.ubicacion_origen_id, m.ubicacion_destino_id)
      and not exists (
        select 1 from public.bebidas_operaciones o
        where o.tenant_id = v_tenant and (o.respuesta ->> 'movimiento_id')::bigint = m.id
          and o.respuesta ->> 'dispositivo' = p_dispositivo
      );
    if v_cant is null or v_cant < 0 then raise exception 'Cantidad inválida'; end if;
    v_res := public.stock_fijar_conteo(v_prod, v_ubi, greatest(0, v_cant + v_ajuste), null)
      || jsonb_build_object('actual', greatest(0, v_cant + v_ajuste), 'ajuste', v_ajuste);
  else
    raise exception 'Apunte desconocido';
  end if;

  -- Un apunte rechazado (sin stock) no se guarda: la app avisa
  if (v_res ->> 'ok')::boolean is not true then return v_res; end if;

  if not coalesce((v_res ->> 'omitido')::boolean, false) then
    select id into v_mov from public.bebidas_movimientos
    where tenant_id = v_tenant and producto_id = v_prod and created_at = now() and usuario_id = auth.uid()
    order by id desc limit 1;
    update public.bebidas_movimientos set created_at = v_hecho where id = v_mov;
  end if;

  v_res := v_res || jsonb_build_object(
    'producto_id', v_prod, 'ubicacion_id', v_ubi, 'hecho_en', v_hecho,
    'dispositivo', p_dispositivo, 'movimiento_id', v_mov);
  insert into public.bebidas_operaciones (tenant_id, idempotency_key, operacion, usuario_id, respuesta)
  values (v_tenant, p_clave, p_operacion, auth.uid(), v_res)
  on conflict (tenant_id, idempotency_key) do update set operacion = excluded.operacion, respuesta = excluded.respuesta;
  return v_res;
end;
$function$;

create index if not exists bebidas_operaciones_conteos_idx
  on public.bebidas_operaciones (tenant_id, ((respuesta ->> 'producto_id'))) where operacion = 'conteo';

revoke execute on function public.stock_sincronizar(uuid, text, text, jsonb, numeric) from public, anon;
grant execute on function public.stock_sincronizar(uuid, text, text, jsonb, numeric) to authenticated, service_role;

-- ==================== 04_horarios_y_relevo (el horario lo amplía el 06) ====================
-- 1) HORARIO. Vale para todo lo que entre: app, WhatsApp y llamadas.
--    Mediodía de 13:30 a 16:00, todos los días. Noche de 20:00 a 23:00, solo viernes y sábado.
create or replace function public.comprobar_horario_reserva()
returns trigger
language plpgsql set search_path to 'public'
as $function$
declare
  v_hora time;
begin
  -- Cancelar, mover de salón o corregir una reserva antigua no se comprueba
  if tg_op = 'UPDATE' and new.fecha = old.fecha and new.turno = old.turno
    and left(new.hora, 5) = left(old.hora, 5) then return new; end if;
  if new.fecha < (now() at time zone 'Europe/Madrid')::date - 1 then return new; end if;

  if new.hora !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]' then raise exception 'Hora inválida: %', new.hora; end if;
  v_hora := substring(new.hora from '^[0-9]{1,2}:[0-9]{2}')::time;

  if new.turno = 'Noche' then
    if extract(isodow from new.fecha) not in (5, 6) then
      raise exception 'Ese día no hay cenas: solo viernes y sábado';
    end if;
    if v_hora not between time '20:00' and time '23:00' then
      raise exception 'Las reservas de noche son de 20:00 a 23:00';
    end if;
  elsif v_hora not between time '13:30' and time '16:00' then
    raise exception 'Las reservas de mediodía son de 13:30 a 16:00';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_horario_reservas on public.reservas;
create trigger trg_horario_reservas before insert or update of fecha, turno, hora on public.reservas
  for each row execute function public.comprobar_horario_reserva();
drop trigger if exists trg_horario_espera on public.lista_espera;
create trigger trg_horario_espera before insert or update of fecha, turno, hora on public.lista_espera
  for each row execute function public.comprobar_horario_reserva();

-- 2) NOTAS DE RELEVO
create table if not exists public.notas_relevo (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  fecha date not null,
  turno text not null check (turno in ('Mediodía', 'Noche')),
  texto text not null check (length(trim(texto)) between 1 and 500),
  autor text not null default coalesce(auth.jwt() ->> 'email', 'usuario'),
  visto_por text,
  visto_en timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notas_relevo_fecha_idx on public.notas_relevo (tenant_id, fecha);
alter table public.notas_relevo enable row level security;

drop policy if exists relevo_leer on public.notas_relevo;
create policy relevo_leer on public.notas_relevo for select to authenticated
  using (tenant_id = public.current_tenant_id());
drop policy if exists relevo_escribir on public.notas_relevo;
create policy relevo_escribir on public.notas_relevo for insert to authenticated
  with check (tenant_id = public.current_tenant_id());
drop policy if exists relevo_visto on public.notas_relevo;
create policy relevo_visto on public.notas_relevo for update to authenticated
  using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
drop policy if exists relevo_borrar on public.notas_relevo;
create policy relevo_borrar on public.notas_relevo for delete to authenticated
  using (tenant_id = public.current_tenant_id()
    and (autor = auth.jwt() ->> 'email' or public.current_user_role() = 'superadmin'));

-- El autor y quién la ha visto los pone la base de datos: nadie puede firmar por otro
revoke all on public.notas_relevo from anon, authenticated;
grant select, delete on public.notas_relevo to authenticated;
grant insert (tenant_id, fecha, turno, texto) on public.notas_relevo to authenticated;
grant update (visto_en) on public.notas_relevo to authenticated;

create or replace function public.firmar_visto_relevo()
returns trigger
language plpgsql set search_path to 'public'
as $function$
begin
  if old.visto_en is not null then return old; end if;
  new.visto_en := now();
  new.visto_por := coalesce(auth.jwt() ->> 'email', 'usuario');
  return new;
end;
$function$;
drop trigger if exists trg_firmar_visto_relevo on public.notas_relevo;
create trigger trg_firmar_visto_relevo before update on public.notas_relevo
  for each row execute function public.firmar_visto_relevo();

do $$ begin
  if not exists (select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notas_relevo') then
    alter publication supabase_realtime add table public.notas_relevo;
  end if;
end $$;

-- ==================== 05_copia_y_salud ====================
-- 1) El parte diario guarda cómo fue la copia de esa noche
alter table public.daily_reports add column if not exists copia jsonb;

-- 2) Dirección puede descargar las copias desde la app. Solo leer: ni sala ni nadie de fuera.
do $$ begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists superadmin_descarga_copias on storage.objects;
    create policy superadmin_descarga_copias on storage.objects for select to authenticated
      using (
        bucket_id = 'backups'
        and public.current_tenant_id() = 'el-guerra-granada'
        and public.current_user_role() = 'superadmin'
      );
  end if;
end $$;

-- ==================== 06_horarios_y_preparacion ====================
-- 1) HORARIO EDITABLE desde Dirección. Manda el día especial; si no hay, la temporada; si no, lo de siempre:
--    comidas de 13:30 a 16:00 todos los días y cenas de 20:00 a 23:00 viernes y sábado, menos en las fiestas de festivo().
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

-- Estos días se cierra a las 8 de la tarde, caigan en el día que caigan: no hay cenas. La misma lista está en schedule.js.
create or replace function public.festivo(p_fecha date) returns boolean
language sql immutable set search_path to 'public'
as $function$ select to_char(p_fecha, 'MM-DD') in ('12-24', '12-25', '12-31', '01-01', '01-06'); $function$;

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

-- ==================== 08_asistente_reservas ====================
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
  if (v_sesion.datos ->> 'ocupado')::timestamptz > now() then return jsonb_build_object('ocupado', true); end if;
  update public.whatsapp_sesiones set datos = (datos - 'pendientes') || jsonb_build_object('ocupado', now() + interval '50 seconds')
  where id = v_sesion.id;
  return jsonb_build_object('paso', v_sesion.paso, 'textos', v_sesion.datos -> 'pendientes', 'memoria', coalesce(v_sesion.datos -> 'memoria', '{}'));
end;
$function$;

create or replace function public.bot_guardar(p_tenant text, p_telefono text, p_paso text, p_memoria jsonb) returns void
language sql security definer set search_path to 'public'
as $function$
  update public.whatsapp_sesiones set paso = p_paso, datos = (datos - 'ocupado') || jsonb_build_object('memoria', p_memoria), updated_at = now()
  where tenant_id = p_tenant and telefono = p_telefono;
$function$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and (p.proname like 'bot\_%' or p.proname = 'telefono_normal') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ==================== 10_asistente_respuestas ====================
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

-- ==================== 11_asistente_pendientes ====================
create table if not exists public.asistente_pendientes (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  tipo text not null check (tipo in ('pregunta', 'sin_atender')),
  texto text not null check (length(texto) between 1 and 300),
  telefono text not null default '', -- solo en 'sin_atender', para poder llamar
  veces integer not null default 1,
  resuelto boolean not null default false,
  ultima timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists asistente_pendientes_idx on public.asistente_pendientes (tenant_id, resuelto, ultima);
alter table public.asistente_pendientes enable row level security;
drop policy if exists pendientes_direccion on public.asistente_pendientes;
create policy pendientes_direccion on public.asistente_pendientes for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
revoke all on public.asistente_pendientes from anon, authenticated;
grant select on public.asistente_pendientes to authenticated;
grant update (resuelto) on public.asistente_pendientes to authenticated;

-- Lo mismo otra vez suma una vez más, no otra fila
create or replace function public.bot_pendiente(p_tenant text, p_tipo text, p_texto text, p_telefono text) returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare v_texto text := left(trim(p_texto), 300);
begin
  if v_texto = '' then return; end if;
  delete from public.asistente_pendientes where ultima < now() - interval '90 days';
  update public.asistente_pendientes set veces = veces + 1, ultima = now(), texto = v_texto
  where tenant_id = p_tenant and tipo = p_tipo and not resuelto and telefono = p_telefono
    and (p_tipo = 'sin_atender' or lower(texto) = lower(v_texto));
  if not found then
    insert into public.asistente_pendientes (tenant_id, tipo, texto, telefono) values (p_tenant, p_tipo, v_texto, p_telefono);
  end if;
end;
$function$;
revoke execute on function public.bot_pendiente(text, text, text, text) from public, anon, authenticated;
grant execute on function public.bot_pendiente(text, text, text, text) to service_role;

-- Las que ya habían caído en las notas del turno: las preguntas se pasan aquí y todas quedan como vistas
insert into public.asistente_pendientes (tenant_id, tipo, texto, ultima)
select tenant_id, 'pregunta', left(split_part(texto, 'Escribe: ', 2), 300), max(created_at) from public.notas_relevo
where autor = 'WhatsApp' and visto_en is null and texto like 'Pregunta algo que el asistente no sabe.%Escribe: _%'
group by 1, 3;
update public.notas_relevo set visto_en = now()
where autor = 'WhatsApp' and visto_en is null and (texto like 'Pregunta algo que el asistente no sabe.%'
  or texto like 'A un cliente no le ha llegado la respuesta del asistente%' or texto like 'El asistente ha fallado con un cliente%');

-- ==================== 12_impresion_y_avisos ====================
-- 1) Lo impreso. 'papel': el de cada reserva; 'lista': el listado del turno. huella = 'baja' cuando ya ha salido el papel de cancelada
create table if not exists public.reservas_impresas (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  reserva_id bigint not null references public.reservas(id) on delete cascade,
  fecha date not null,
  turno text not null check (turno in ('Mediodía', 'Noche')),
  tipo text not null check (tipo in ('papel', 'lista')),
  huella text not null check (length(huella) <= 40),
  impresa_en timestamptz not null default now(),
  unique (reserva_id, fecha, turno, tipo)
);
create index if not exists reservas_impresas_fecha_idx on public.reservas_impresas (tenant_id, fecha);
alter table public.reservas_impresas enable row level security;
drop policy if exists impresas_equipo on public.reservas_impresas;
create policy impresas_equipo on public.reservas_impresas for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'))
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala')
    and exists (select 1 from public.reservas r where r.id = reserva_id and r.tenant_id = reservas_impresas.tenant_id));
revoke all on public.reservas_impresas from anon, authenticated;
grant select, insert, update on public.reservas_impresas to authenticated;

-- 2) Avisos: siguen en pantalla hasta que alguien pulsa Visto
create table if not exists public.reservas_avisos (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  reserva_id bigint not null references public.reservas(id) on delete cascade,
  tipo text not null check (tipo in ('cancelada', 'cambiada')),
  detalle text not null default '',
  visto_por text,
  visto_en timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists reservas_avisos_idx on public.reservas_avisos (tenant_id, created_at) where visto_en is null;
alter table public.reservas_avisos enable row level security;
drop policy if exists avisos_leer on public.reservas_avisos;
create policy avisos_leer on public.reservas_avisos for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
drop policy if exists avisos_visto on public.reservas_avisos;
create policy avisos_visto on public.reservas_avisos for update to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'))
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
revoke all on public.reservas_avisos from anon, authenticated;
grant select on public.reservas_avisos to authenticated;
grant update (visto_en) on public.reservas_avisos to authenticated;
drop trigger if exists trg_firmar_visto_aviso on public.reservas_avisos;
create trigger trg_firmar_visto_aviso before update on public.reservas_avisos
  for each row execute function public.firmar_visto_relevo();

-- Solo avisa de lo que hace el asistente (llega por la API y sin usuario); lo que cambia el equipo ya lo sabe el equipo
create or replace function public.avisar_cambio_reserva() returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare v_detalle text;
begin
  if auth.uid() is not null or coalesce(current_setting('request.method', true), '') = '' then return new; end if;
  if new.estado = 'Cancelada' then
    if old.estado = 'Cancelada' then return new; end if;
    delete from public.reservas_avisos where reserva_id = new.id and visto_en is null; -- ya no importa qué había cambiado
    insert into public.reservas_avisos (tenant_id, reserva_id, tipo) values (new.tenant_id, new.id, 'cancelada');
    return new;
  end if;
  v_detalle := concat_ws(' · ',
    case when new.fecha <> old.fecha then 'Día: ' || to_char(old.fecha, 'DD/MM') || ' a ' || to_char(new.fecha, 'DD/MM') end,
    case when new.turno <> old.turno then 'Turno: ' || old.turno || ' a ' || new.turno end,
    case when left(new.hora, 5) <> left(old.hora, 5) then 'Hora: ' || left(old.hora, 5) || ' a ' || left(new.hora, 5) end,
    case when new.personas <> old.personas then 'Personas: ' || old.personas || ' a ' || new.personas end,
    case when new.zona <> old.zona then 'Salón: ' || old.zona || ' a ' || new.zona end,
    case when new.alergias is distinct from old.alergias then 'Alergias: ' || coalesce(nullif(new.alergias, ''), 'ninguna') end,
    case when new.celebracion is distinct from old.celebracion then 'Celebración: ' || coalesce(nullif(new.celebracion, ''), 'ninguna') end,
    case when new.notas is distinct from old.notas then 'Notas nuevas' end,
    case when new.nombre <> old.nombre then 'Otro nombre' end,
    case when new.estado = 'Pendiente grupo' and old.estado <> new.estado then 'Falta aprobarla' end);
  if v_detalle <> '' then
    insert into public.reservas_avisos (tenant_id, reserva_id, tipo, detalle) values (new.tenant_id, new.id, 'cambiada', v_detalle);
  end if;
  return new;
end;
$function$;
revoke execute on function public.avisar_cambio_reserva() from public, anon, authenticated;
drop trigger if exists trg_avisar_cambio_reserva on public.reservas;
create trigger trg_avisar_cambio_reserva after update on public.reservas
  for each row execute function public.avisar_cambio_reserva();

do $$
declare t text;
begin
  foreach t in array array['reservas_impresas', 'reservas_avisos'] loop
    if not exists (select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ==================== 13_enfermeria_y_dibujos ====================
-- 1) Enfermería: un cuarto del patio. Va después de Patio, así "Pasar a Cámara" sigue saliendo del Patio
insert into public.bebidas_ubicaciones (tenant_id, nombre, tipo, orden)
select u.tenant_id, 'Enfermería', 'patio', max(u.orden) + 10
from public.bebidas_ubicaciones u
group by u.tenant_id having bool_or(u.tipo = 'patio' and u.activa)
on conflict (tenant_id, nombre) do nothing;

-- 2) El dibujo, si Dirección quiere otro distinto del que sale solo ("forma:color:etiqueta")
alter table public.bebidas_productos add column if not exists dibujo text check (length(dibujo) <= 40);

-- 3) El alcohol se cuenta por botellas. Solo cambia las que no tienen nada apuntado: 3 cajas no son 3 botellas
update public.bebidas_productos p set unidad = 'botellas'
where p.familia = 'Destilados' and p.unidad = 'cajas'
  and not exists (select 1 from public.bebidas_camara_lotes l where l.producto_id = p.id and l.cantidad > 0);

-- 4) El alcohol no caduca: sin esto, a los seis meses la app lo daría por caducado
create or replace function public.destilado_sin_caducidad() returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if exists (select 1 from public.bebidas_productos where id = new.producto_id and familia = 'Destilados') then
    new.caducidad := date '2099-12-31';
  end if;
  return new;
end;
$function$;
revoke execute on function public.destilado_sin_caducidad() from public, anon, authenticated;
drop trigger if exists trg_destilado_sin_caducidad on public.bebidas_camara_lotes;
create trigger trg_destilado_sin_caducidad before insert or update of caducidad on public.bebidas_camara_lotes
  for each row execute function public.destilado_sin_caducidad();
update public.bebidas_camara_lotes l set caducidad = date '2099-12-31'
from public.bebidas_productos p
where p.id = l.producto_id and p.familia = 'Destilados' and l.caducidad <> date '2099-12-31';

-- ==================== 14_algo_no_va_bien ====================
-- Lo que escribe el equipo. Quién lo escribe lo pone la base de datos, no la app
create table if not exists public.avisos_equipo (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  texto text not null check (length(trim(texto)) between 1 and 500),
  vista text not null default '' check (length(vista) <= 40),
  dispositivo text not null default '' check (length(dispositivo) <= 80),
  autor text not null default coalesce(auth.jwt() ->> 'email', ''),
  ocurrido_en timestamptz not null default now(), -- sin cobertura se escribe antes de poder mandarse
  notificado boolean not null default false,
  resuelto boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists avisos_equipo_idx on public.avisos_equipo (tenant_id, resuelto, ocurrido_en);
alter table public.avisos_equipo enable row level security;
drop policy if exists avisos_equipo_escribir on public.avisos_equipo;
create policy avisos_equipo_escribir on public.avisos_equipo for insert to authenticated
  with check (tenant_id = public.current_tenant_id());
drop policy if exists avisos_equipo_leer on public.avisos_equipo;
create policy avisos_equipo_leer on public.avisos_equipo for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
drop policy if exists avisos_equipo_resolver on public.avisos_equipo;
create policy avisos_equipo_resolver on public.avisos_equipo for update to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
revoke all on public.avisos_equipo from anon, authenticated;
grant select on public.avisos_equipo to authenticated;
grant insert (tenant_id, texto, vista, dispositivo, ocurrido_en) on public.avisos_equipo to authenticated;
grant update (resuelto) on public.avisos_equipo to authenticated;

-- Móviles que reciben notificaciones y la clave con la que se firman. Solo los toca la función "avisos"
create table if not exists public.avisos_dispositivos (
  endpoint text primary key,
  tenant_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.avisos_dispositivos enable row level security;
revoke all on public.avisos_dispositivos from anon, authenticated;
create table if not exists public.avisos_claves (
  tenant_id text primary key,
  publica text not null,
  privada jsonb not null
);
alter table public.avisos_claves enable row level security;
revoke all on public.avisos_claves from anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- Deben salir varias filas con "listo" y la última con 0
select 'Permisos de stock' as que, case when not has_table_privilege('authenticated', 'public.bebidas_camara_lotes', 'delete')
  and not has_table_privilege('anon', 'public.reservas', 'select') then 'listo' else 'FALTA' end as resultado
union all
select 'Apuntar sin cobertura', case when to_regprocedure('public.stock_sincronizar(uuid,text,text,jsonb,numeric)') is not null then 'listo' else 'FALTA' end
union all
select 'Horario y notas de relevo', case when to_regclass('public.notas_relevo') is not null
  and to_regprocedure('public.comprobar_horario_reserva()') is not null then 'listo' else 'FALTA' end
union all
select 'Copia de seguridad', case when exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'daily_reports' and column_name = 'copia')
  and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'superadmin_descarga_copias') then 'listo' else 'FALTA' end
union all
select 'Días especiales y preparar mesas', case when to_regclass('public.dias_especiales') is not null
  and exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'reservas' and column_name = 'alergias') then 'listo' else 'FALTA' end
union all
select 'Asistente de reservas', case when to_regclass('public.asistente_pendientes') is not null then 'listo' else 'FALTA' end
union all
select 'Impresión y avisos', case when to_regclass('public.reservas_avisos') is not null then 'listo' else 'FALTA' end
union all
select 'Enfermería y dibujos', case when exists (select 1 from pg_trigger where tgname = 'trg_destilado_sin_caducidad') then 'listo' else 'FALTA' end
union all
select 'Algo no va bien', case when to_regclass('public.avisos_equipo') is not null then 'listo' else 'FALTA' end
union all
select 'Reservas futuras fuera de horario', count(*)::text
from public.reservas r cross join lateral public.horario_turno(r.tenant_id, r.fecha, r.turno) h
where r.fecha >= current_date and r.estado <> 'Cancelada'
  and (not h.abierto or left(r.hora, 5) not between to_char(h.desde, 'HH24:MI') and to_char(h.hasta, 'HH24:MI'));
