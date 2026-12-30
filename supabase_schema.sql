-- ============================================================
-- ESQUEMA DE EL GUERRA · Supabase
-- Reconstruido el 28/12/2026 a partir del diagnóstico de producción (sql/02b)
-- con los arreglos sql/02a y sql/02c ya incluidos.
-- Es para montar un proyecto NUEVO y vacío. NO ejecutar en producción:
-- allí los cambios van con los archivos de la carpeta sql/.
-- No incluye la tabla antigua "bebidas", que la app ya no usa, ni las Edge Functions.
-- ============================================================
begin;

-- 1. TABLAS (todas con RLS activado)
create table public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  tenant_id text not null default 'el-guerra-granada',
  email text not null,
  rol text not null default 'sala' check (rol in ('superadmin', 'sala')),
  debe_cambiar_password boolean not null default true,
  created_at timestamptz default now()
);
alter table public.perfiles enable row level security;

create table public.zonas (
  id serial primary key,
  tenant_id text not null default 'el-guerra-granada',
  nombre text not null,
  ambiente text not null,
  aforo_orientativo integer not null constraint chk_zonas_aforo check (aforo_orientativo > 0),
  activa boolean not null default true
);
alter table public.zonas enable row level security;

create table public.cierres_zona (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  fecha date not null,
  zona_nombre text not null,
  cerrada boolean not null default true,
  created_at timestamptz default now(),
  unique (tenant_id, fecha, zona_nombre)
);
alter table public.cierres_zona enable row level security;

create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null default 'el-guerra-granada',
  telefono text not null constraint chk_clientes_telefono check (telefono ~ '^\+?[0-9]{9,15}$'),
  nombre text not null,
  visitas integer not null default 1,
  zona_favorita text default 'La Casona',
  notas text default '',
  updated_at timestamptz default now(),
  unique (tenant_id, telefono)
);
alter table public.clientes enable row level security;

create table public.reservas (
  id bigint generated always as identity primary key,
  tenant_id text not null default 'el-guerra-granada',
  fecha date not null default current_date,
  turno text not null,
  hora text not null,
  nombre text not null,
  telefono text not null constraint chk_reservas_telefono check (telefono ~ '^\+?[0-9]{9,15}$'),
  personas integer not null constraint chk_reservas_personas check (personas > 0 and personas <= 500),
  zona text not null,
  estado text not null default 'Confirmada',
  origen text not null default 'Teléfono',
  confirmada_wa boolean not null default false,
  notas text default '',
  created_at timestamptz default now()
);
alter table public.reservas enable row level security;

create table public.lista_espera (
  id bigint generated always as identity primary key,
  tenant_id text not null default 'el-guerra-granada',
  fecha date not null default current_date,
  turno text not null,
  hora text not null,
  nombre text not null,
  telefono text not null constraint chk_espera_telefono check (telefono ~ '^\+?[0-9]{9,15}$'),
  personas integer not null constraint chk_espera_personas check (personas > 0 and personas <= 500),
  zona text not null,
  notas text default ''
);
alter table public.lista_espera enable row level security;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  tabla text not null,
  registro_id text not null,
  accion text not null check (accion in ('INSERT', 'UPDATE', 'DELETE')),
  usuario_id uuid,
  usuario_email text not null default 'sistema/whatsapp',
  datos_anteriores jsonb,
  datos_nuevos jsonb,
  created_at timestamptz not null default now()
);
alter table public.audit_logs enable row level security;

create table public.app_logs (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  nivel text not null default 'error' check (nivel in ('error', 'warn', 'info')),
  origen text not null default 'frontend',
  mensaje text not null,
  detalle jsonb not null default '{}',
  vista text,
  dispositivo text,
  usuario_email text,
  usuario_rol text,
  resuelto boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.app_logs enable row level security;

create table public.daily_reports (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  fecha date not null,
  estado_salud text not null default 'ok' check (estado_salud in ('ok', 'aviso', 'critico')),
  resumen text not null,
  errores_dia integer not null default 0,
  mejoras jsonb not null default '[]',
  ajustes_ratios jsonb not null default '[]',
  created_at timestamptz not null default now(),
  copia jsonb,
  unique (tenant_id, fecha)
);
alter table public.daily_reports enable row level security;

create table public.whatsapp_mensajes (
  message_id text primary key,
  tenant_id text not null default 'el-guerra-granada',
  telefono text not null,
  created_at timestamptz not null default now()
);
alter table public.whatsapp_mensajes enable row level security;

create table public.whatsapp_sesiones (
  id bigint generated always as identity primary key,
  tenant_id text not null default 'el-guerra-granada',
  telefono text not null,
  paso text not null default 'INICIO',
  datos jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  unique (tenant_id, telefono)
);
alter table public.whatsapp_sesiones enable row level security;

create table public.bebidas_proveedores (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  nombre text not null,
  telefono_wa text not null default '',
  dias_reparto text not null default 'Lunes y Jueves',
  pedido_minimo_eur numeric(10,2) not null default 0 check (pedido_minimo_eur >= 0),
  notas text not null default '',
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, nombre)
);
alter table public.bebidas_proveedores enable row level security;

create table public.bebidas_productos (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  nombre text not null,
  familia text not null default 'Cervezas',
  proveedor text not null default 'Distribuidor General',
  unidad text not null default 'cajas',
  stock_minimo_camara integer not null default 5 check (stock_minimo_camara >= 0),
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  proveedor_id bigint references public.bebidas_proveedores(id) on delete set null,
  unidades_por_caja integer not null default 24 check (unidades_por_caja >= 1),
  ratio_por_100_pax numeric(6,2) not null default 2.00 check (ratio_por_100_pax >= 0),
  unique (tenant_id, nombre)
);
alter table public.bebidas_productos enable row level security;

create table public.bebidas_costes (
  producto_id bigint primary key references public.bebidas_productos(id) on delete cascade,
  tenant_id text not null,
  precio_caja numeric(10,2) not null default 0 check (precio_caja >= 0),
  iva_pct numeric(4,2) not null default 10.00 check (iva_pct >= 0 and iva_pct <= 30),
  updated_at timestamptz not null default now()
);
alter table public.bebidas_costes enable row level security;

create table public.bebidas_ubicaciones (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  nombre text not null,
  tipo text not null check (tipo in ('patio', 'camara', 'frigo')),
  orden integer not null default 10,
  activa boolean not null default true,
  unique (tenant_id, nombre)
);
alter table public.bebidas_ubicaciones enable row level security;

create table public.bebidas_camara_lotes (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  producto_id bigint not null references public.bebidas_productos(id) on delete cascade,
  ubicacion_id bigint not null references public.bebidas_ubicaciones(id) on delete cascade,
  cantidad integer not null default 0 check (cantidad >= 0),
  caducidad date not null,
  prioridad_barra boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.bebidas_camara_lotes enable row level security;

create table public.bebidas_frigo_stock (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  ubicacion_id bigint not null references public.bebidas_ubicaciones(id) on delete cascade,
  producto_id bigint not null references public.bebidas_productos(id) on delete cascade,
  actual integer not null default 0 check (actual >= 0),
  objetivo integer not null default 4 check (objetivo >= 1),
  updated_at timestamptz not null default now(),
  unique (tenant_id, ubicacion_id, producto_id)
);
alter table public.bebidas_frigo_stock enable row level security;

create table public.bebidas_pedidos (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  proveedor text not null,
  estado text not null default 'Borrador' check (estado in ('Borrador', 'Pedido', 'Parcial', 'Recibido', 'Cancelado')),
  fecha_pedido date not null default current_date,
  fecha_recepcion date,
  notas text not null default '',
  lineas jsonb not null default '[]',
  created_at timestamptz not null default now(),
  proveedor_id bigint references public.bebidas_proveedores(id) on delete set null,
  subtotal_eur numeric(10,2) not null default 0,
  iva_eur numeric(10,2) not null default 0,
  total_eur numeric(10,2) not null default 0
);
alter table public.bebidas_pedidos enable row level security;

create table public.bebidas_movimientos (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  tipo text not null,
  producto_nombre text not null,
  cantidad integer not null,
  unidad text not null default 'cajas',
  detalle text not null default '',
  usuario text not null default '',
  created_at timestamptz not null default now(),
  producto_id bigint references public.bebidas_productos(id) on delete set null,
  ubicacion_origen_id bigint references public.bebidas_ubicaciones(id) on delete set null,
  ubicacion_destino_id bigint references public.bebidas_ubicaciones(id) on delete set null,
  motivo text not null default '',
  usuario_id uuid
);
alter table public.bebidas_movimientos enable row level security;

create table public.bebidas_operaciones (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  idempotency_key uuid not null,
  operacion text not null,
  usuario_id uuid,
  respuesta jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key)
);
alter table public.bebidas_operaciones enable row level security;

create table public.eventos_semana (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  fecha date not null,
  titulo text not null,
  comensales_extra integer not null default 0 check (comensales_extra >= 0),
  notas text not null default '',
  created_at timestamptz not null default now()
);
alter table public.eventos_semana enable row level security;

-- 2. ÍNDICES
create index idx_cierres_zona_tenant_fecha on public.cierres_zona (tenant_id, fecha);
create index idx_reservas_tenant_fecha_turno on public.reservas (tenant_id, fecha, turno);
create index idx_lista_espera_tenant_fecha on public.lista_espera (tenant_id, fecha);
create index idx_audit_logs_tenant_fecha on public.audit_logs (tenant_id, created_at desc);
create index idx_app_logs_tenant_fecha on public.app_logs (tenant_id, created_at desc);
create index idx_app_logs_tenant_resuelto on public.app_logs (tenant_id, resuelto);
create index idx_beb_costes_tenant on public.bebidas_costes (tenant_id);
create index idx_beb_lotes_tenant on public.bebidas_camara_lotes (tenant_id, caducidad);
create index idx_beb_frigo_tenant on public.bebidas_frigo_stock (tenant_id, ubicacion_id);
create index idx_beb_pedidos_tenant on public.bebidas_pedidos (tenant_id, estado);
create index idx_beb_movs_tenant on public.bebidas_movimientos (tenant_id, created_at desc);
create index idx_beb_ops_created on public.bebidas_operaciones (created_at desc);
create index idx_eventos_semana_tenant_fecha on public.eventos_semana (tenant_id, fecha);

-- 3. FUNCIONES Y TRIGGERS
create or replace function public.current_tenant_id() returns text
language sql stable security definer set search_path to 'public'
as $$ select tenant_id from public.perfiles where id = auth.uid() limit 1; $$;

create or replace function public.current_user_role() returns text
language sql stable security definer set search_path to 'public'
as $$ select rol from public.perfiles where id = auth.uid() limit 1; $$;

-- Impide que alguien se cambie el rol, el restaurante o el correo desde la app
create or replace function public.protect_perfil_privileged_fields() returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is null then return new; end if; -- SQL Editor / service_role
  if public.current_user_role() is distinct from 'superadmin' then
    if new.rol is distinct from old.rol
       or new.tenant_id is distinct from old.tenant_id
       or new.email is distinct from old.email then
      raise exception 'No autorizado para modificar rol, restaurante o correo';
    end if;
  end if;
  return new;
end;
$function$;

create trigger trg_protect_perfil_fields before update on public.perfiles
  for each row execute function public.protect_perfil_privileged_fields();

create or replace function public.log_reservas_changes() returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_email text := coalesce(nullif(auth.jwt() ->> 'email', ''), 'sistema/whatsapp');
begin
  if tg_op = 'INSERT' then
    insert into public.audit_logs (tenant_id, tabla, registro_id, accion, usuario_id, usuario_email, datos_nuevos)
    values (new.tenant_id, tg_table_name, new.id::text, 'INSERT', auth.uid(), v_email, to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.audit_logs (tenant_id, tabla, registro_id, accion, usuario_id, usuario_email, datos_anteriores, datos_nuevos)
    values (new.tenant_id, tg_table_name, new.id::text, 'UPDATE', auth.uid(), v_email, to_jsonb(old), to_jsonb(new));
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.audit_logs (tenant_id, tabla, registro_id, accion, usuario_id, usuario_email, datos_anteriores)
    values (old.tenant_id, tg_table_name, old.id::text, 'DELETE', auth.uid(), v_email, to_jsonb(old));
    return old;
  end if;
  return null;
end;
$function$;

create trigger trg_audit_reservas after insert or delete or update on public.reservas
  for each row execute function public.log_reservas_changes();

create or replace function public.crear_reserva_con_cliente(
  p_fecha date, p_turno text, p_hora time, p_nombre text, p_telefono text,
  p_personas integer, p_zona text, p_notas_reserva text, p_notas_crm text
) returns bigint
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant_id text := public.current_tenant_id();
  v_role text := public.current_user_role();
  v_telefono text := regexp_replace(coalesce(p_telefono, ''), '\s+', '', 'g');
  v_estado text;
  v_zona_cerrada boolean;
  v_reserva_id bigint;
begin
  if v_tenant_id is null or v_role not in ('superadmin', 'reservas', 'sala') then
    raise exception 'No autorizado para crear reservas';
  end if;
  if p_fecha is null then raise exception 'Fecha requerida'; end if;
  if p_personas is null or p_personas < 1 or p_personas > 200 then
    raise exception 'Personas debe ser entre 1 y 200';
  end if;
  if v_telefono !~ '^\+?\d{9,15}$' then raise exception 'Teléfono inválido (9-15 dígitos)'; end if;
  if p_nombre is null or length(trim(p_nombre)) = 0 then raise exception 'Nombre requerido'; end if;
  if p_zona is null or length(trim(p_zona)) = 0 then raise exception 'Zona requerida'; end if;
  if p_turno not in ('Mediodía', 'Noche') then raise exception 'Turno inválido'; end if;

  -- Bloqueo por salón/fecha/turno para evitar condiciones de carrera
  perform pg_advisory_xact_lock(hashtext(v_tenant_id || '|' || p_fecha::text || '|' || p_turno || '|' || p_zona));

  select coalesce(
    (select cz.cerrada from public.cierres_zona cz
     where cz.tenant_id = v_tenant_id and cz.fecha = p_fecha and cz.zona_nombre = z.nombre limit 1),
    not z.activa)
  into v_zona_cerrada
  from public.zonas z
  where z.tenant_id = v_tenant_id and z.nombre = p_zona
  limit 1;

  if not found then raise exception 'La zona "%" no existe', p_zona; end if;
  if v_zona_cerrada then
    raise exception 'La zona "%" está cerrada para el %. Reactívala o elige otro salón.', p_zona, p_fecha;
  end if;

  insert into public.clientes (tenant_id, telefono, nombre, visitas, zona_favorita, notas)
  values (v_tenant_id, v_telefono, trim(p_nombre), 1, p_zona, coalesce(p_notas_crm, ''))
  on conflict (tenant_id, telefono) do update set
    visitas = clientes.visitas + 1,
    nombre = coalesce(nullif(trim(p_nombre), ''), clientes.nombre),
    zona_favorita = p_zona,
    notas = coalesce(nullif(p_notas_crm, ''), clientes.notas);

  v_estado := case when p_personas >= 12 then 'Pendiente grupo' else 'Confirmada' end;

  insert into public.reservas (
    tenant_id, fecha, turno, hora, nombre, telefono, personas, zona, estado, origen, confirmada_wa, notas
  ) values (
    v_tenant_id, p_fecha, p_turno, p_hora, trim(p_nombre), v_telefono, p_personas,
    p_zona, v_estado, 'Teléfono', false, coalesce(p_notas_reserva, '')
  ) returning id into v_reserva_id;

  return v_reserva_id;
end;
$function$;

create or replace function public.get_prevision_semanal(p_fecha_inicio date default current_date, p_dias integer default 7)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant text;
  v_days integer := greatest(1, least(coalesce(p_dias, 7), 31));
  v_end date := p_fecha_inicio + (v_days - 1);
  v_dias_json jsonb;
  v_pax_res integer := 0;
  v_pax_ev integer := 0;
  v_grupos jsonb;
begin
  select tenant_id into v_tenant from public.perfiles where id = auth.uid();
  if v_tenant is null then raise exception 'No autorizado'; end if;

  with serie as (
    select gs::date as fecha from generate_series(p_fecha_inicio, v_end, interval '1 day') as gs
  ),
  res_agg as (
    select fecha,
      coalesce(sum(personas), 0)::integer as pax_reservas,
      count(*)::integer as num_reservas,
      count(*) filter (where personas >= 12 or estado = 'Pendiente grupo')::integer as grupos_grandes
    from public.reservas
    where tenant_id = v_tenant and fecha between p_fecha_inicio and v_end and estado <> 'Cancelada'
    group by fecha
  ),
  ev_agg as (
    select fecha,
      coalesce(sum(comensales_extra), 0)::integer as pax_eventos,
      jsonb_agg(jsonb_build_object('id', id, 'titulo', titulo, 'comensales_extra', comensales_extra, 'notas', notas) order by id) as eventos
    from public.eventos_semana
    where tenant_id = v_tenant and fecha between p_fecha_inicio and v_end
    group by fecha
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'fecha', s.fecha,
      'pax_reservas', coalesce(r.pax_reservas, 0),
      'num_reservas', coalesce(r.num_reservas, 0),
      'grupos_grandes', coalesce(r.grupos_grandes, 0),
      'pax_eventos', coalesce(e.pax_eventos, 0),
      'total_dia', coalesce(r.pax_reservas, 0) + coalesce(e.pax_eventos, 0),
      'eventos', coalesce(e.eventos, '[]'::jsonb)
    ) order by s.fecha), '[]'::jsonb),
    coalesce(sum(coalesce(r.pax_reservas, 0)), 0)::integer,
    coalesce(sum(coalesce(e.pax_eventos, 0)), 0)::integer
  into v_dias_json, v_pax_res, v_pax_ev
  from serie s
  left join res_agg r on r.fecha = s.fecha
  left join ev_agg e on e.fecha = s.fecha;

  select coalesce(jsonb_agg(jsonb_build_object(
    'fecha', fecha, 'turno', turno, 'nombre', nombre, 'personas', personas, 'zona', zona, 'notas', notas
  ) order by fecha, hora), '[]'::jsonb)
  into v_grupos
  from public.reservas
  where tenant_id = v_tenant and fecha between p_fecha_inicio and v_end and estado <> 'Cancelada'
    and (personas >= 12 or estado = 'Pendiente grupo' or notas ilike '%menú%' or notas ilike '%cumple%');

  return jsonb_build_object(
    'fecha_inicio', p_fecha_inicio, 'fecha_fin', v_end,
    'pax_reservas', v_pax_res, 'pax_eventos', v_pax_ev, 'total_pax', v_pax_res + v_pax_ev,
    'dias', v_dias_json, 'grupos_destacados', v_grupos);
end;
$function$;

create or replace function public.stock_entrada_lote(
  p_producto_id bigint, p_ubicacion_id bigint, p_cantidad integer, p_caducidad date, p_motivo text default 'entrada_manual'
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant text;
  v_email text;
  v_prod record;
  v_loc record;
  v_lote_id bigint;
begin
  select tenant_id into v_tenant from public.perfiles where id = auth.uid();
  if v_tenant is null then raise exception 'No autorizado'; end if;
  if p_cantidad is null or p_cantidad <= 0 then raise exception 'La cantidad debe ser mayor que 0'; end if;

  v_email := coalesce(auth.jwt() ->> 'email', 'usuario');

  select id, nombre, unidad into v_prod from public.bebidas_productos
  where id = p_producto_id and tenant_id = v_tenant and activo = true;
  if not found then raise exception 'Producto no encontrado'; end if;

  select id, nombre, tipo into v_loc from public.bebidas_ubicaciones
  where id = p_ubicacion_id and tenant_id = v_tenant and activa = true and tipo in ('patio', 'camara');
  if not found then raise exception 'Ubicación inválida (debe ser Cámara o Patio)'; end if;

  select id into v_lote_id from public.bebidas_camara_lotes
  where tenant_id = v_tenant and producto_id = p_producto_id
    and ubicacion_id = p_ubicacion_id and caducidad = p_caducidad
  for update;

  if v_lote_id is not null then
    update public.bebidas_camara_lotes set cantidad = cantidad + p_cantidad where id = v_lote_id;
  else
    insert into public.bebidas_camara_lotes (tenant_id, producto_id, ubicacion_id, cantidad, caducidad, prioridad_barra)
    values (v_tenant, p_producto_id, p_ubicacion_id, p_cantidad, p_caducidad, false);
  end if;

  insert into public.bebidas_movimientos (
    tenant_id, tipo, producto_id, producto_nombre, cantidad, unidad,
    ubicacion_destino_id, motivo, detalle, usuario, usuario_id
  ) values (
    v_tenant, p_motivo, v_prod.id, v_prod.nombre, p_cantidad, v_prod.unidad,
    v_loc.id, p_motivo, format('Entrada en %s (cad. %s)', v_loc.nombre, p_caducidad), v_email, auth.uid()
  );

  return jsonb_build_object('ok', true, 'cantidad', p_cantidad, 'ubicacion', v_loc.nombre);
end;
$function$;

create or replace function public.stock_mover_patio_camara(
  p_producto_id bigint, p_cantidad integer, p_idempotency_key uuid default null
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant text;
  v_email text;
  v_prod record;
  v_patio_id bigint;
  v_camara_id bigint;
  v_lote record;
  v_dest_id bigint;
  v_remaining integer;
  v_take integer;
  v_moved integer := 0;
  v_cached jsonb;
  v_result jsonb;
begin
  select tenant_id into v_tenant from public.perfiles where id = auth.uid();
  if v_tenant is null then raise exception 'No autorizado'; end if;
  if p_cantidad is null or p_cantidad <= 0 then raise exception 'Cantidad inválida'; end if;

  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtext(v_tenant || ':patio_cam:' || p_idempotency_key::text));
    select respuesta into v_cached from public.bebidas_operaciones
    where tenant_id = v_tenant and idempotency_key = p_idempotency_key;
    if found then return v_cached || jsonb_build_object('reintento_idempotente', true); end if;
  end if;

  v_email := coalesce(auth.jwt() ->> 'email', 'usuario');

  select id, nombre, unidad into v_prod
  from public.bebidas_productos where id = p_producto_id and tenant_id = v_tenant;
  if not found then raise exception 'Producto no encontrado'; end if;

  select id into v_patio_id from public.bebidas_ubicaciones
  where tenant_id = v_tenant and tipo = 'patio' and activa = true order by orden asc limit 1;
  select id into v_camara_id from public.bebidas_ubicaciones
  where tenant_id = v_tenant and tipo = 'camara' and activa = true order by orden asc limit 1;
  if v_patio_id is null or v_camara_id is null then
    raise exception 'Falta configurar Patio o Cámara Central';
  end if;

  v_remaining := p_cantidad;

  for v_lote in
    select id, cantidad, caducidad from public.bebidas_camara_lotes
    where tenant_id = v_tenant and producto_id = p_producto_id and ubicacion_id = v_patio_id
      and cantidad > 0 and caducidad >= current_date
    order by caducidad asc, id asc
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(v_lote.cantidad, v_remaining);
    update public.bebidas_camara_lotes set cantidad = cantidad - v_take where id = v_lote.id;

    select id into v_dest_id from public.bebidas_camara_lotes
    where tenant_id = v_tenant and producto_id = p_producto_id
      and ubicacion_id = v_camara_id and caducidad = v_lote.caducidad
    for update;

    if v_dest_id is not null then
      update public.bebidas_camara_lotes set cantidad = cantidad + v_take where id = v_dest_id;
    else
      insert into public.bebidas_camara_lotes (tenant_id, producto_id, ubicacion_id, cantidad, caducidad, prioridad_barra)
      values (v_tenant, p_producto_id, v_camara_id, v_take, v_lote.caducidad, false);
    end if;

    v_remaining := v_remaining - v_take;
    v_moved := v_moved + v_take;
  end loop;

  if v_moved = 0 then
    return jsonb_build_object('ok', false, 'mensaje', 'No hay stock disponible en Patio para trasladar.');
  end if;

  insert into public.bebidas_movimientos (
    tenant_id, tipo, producto_id, producto_nombre, cantidad, unidad,
    ubicacion_origen_id, ubicacion_destino_id, motivo, detalle, usuario, usuario_id
  ) values (
    v_tenant, 'traslado_patio_camara', v_prod.id, v_prod.nombre, v_moved, v_prod.unidad,
    v_patio_id, v_camara_id, 'enfriar', 'Traspaso Patio → Cámara Central', v_email, auth.uid()
  );

  v_result := jsonb_build_object('ok', true, 'movido', v_moved, 'faltante', v_remaining);
  if p_idempotency_key is not null then
    insert into public.bebidas_operaciones (tenant_id, idempotency_key, operacion, usuario_id, respuesta)
    values (v_tenant, p_idempotency_key, 'mover_patio_camara', auth.uid(), v_result)
    on conflict (tenant_id, idempotency_key) do nothing;
  end if;
  return v_result;
end;
$function$;

create or replace function public.stock_recibir_pedido(
  p_pedido_id bigint, p_ubicacion_id bigint, p_lineas_recibidas jsonb, p_idempotency_key uuid default null
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant text;
  v_rol text;
  v_email text;
  v_order record;
  v_loc record;
  v_line jsonb;
  v_in jsonb;
  v_updated_lineas jsonb := '[]'::jsonb;
  v_prod_id bigint;
  v_pedida integer;
  v_prev_rec integer;
  v_add_rec integer;
  v_new_rec integer;
  v_cad date;
  v_lote_id bigint;
  v_all_complete boolean := true;
  v_total_added integer := 0;
  v_next_state text;
  v_cached jsonb;
  v_result jsonb;
begin
  select tenant_id, rol into v_tenant, v_rol from public.perfiles where id = auth.uid();
  if v_tenant is null or v_rol <> 'superadmin' then
    raise exception 'Solo superadmin puede confirmar recepción de pedidos';
  end if;

  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtext(v_tenant || ':recibir:' || p_idempotency_key::text));
    select respuesta into v_cached from public.bebidas_operaciones
    where tenant_id = v_tenant and idempotency_key = p_idempotency_key;
    if found then return v_cached || jsonb_build_object('reintento_idempotente', true); end if;
  end if;

  v_email := coalesce(auth.jwt() ->> 'email', 'superadmin');

  select * into v_order from public.bebidas_pedidos
  where id = p_pedido_id and tenant_id = v_tenant for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if v_order.estado in ('Recibido', 'Cancelado') then
    return jsonb_build_object('ok', true, 'ya_procesado', true, 'estado', v_order.estado);
  end if;

  select id, nombre into v_loc from public.bebidas_ubicaciones
  where id = p_ubicacion_id and tenant_id = v_tenant and tipo in ('patio', 'camara');
  if not found then raise exception 'Ubicación de descarga inválida'; end if;

  for v_line in select * from jsonb_array_elements(coalesce(v_order.lineas, '[]'::jsonb))
  loop
    v_prod_id := (v_line ->> 'producto_id')::bigint;
    v_pedida := coalesce((v_line ->> 'cantidad_pedida')::integer, 0);
    v_prev_rec := coalesce((v_line ->> 'cantidad_recibida')::integer, 0);

    select elem into v_in
    from jsonb_array_elements(coalesce(p_lineas_recibidas, '[]'::jsonb)) as elem
    where (elem ->> 'producto_id')::bigint = v_prod_id limit 1;

    v_add_rec := greatest(0, coalesce((v_in ->> 'cantidad_recibida')::integer, 0));
    v_cad := coalesce(nullif(v_in ->> 'caducidad', '')::date, current_date + 180);
    v_new_rec := v_prev_rec + v_add_rec;

    if v_add_rec > 0 then
      select id into v_lote_id from public.bebidas_camara_lotes
      where tenant_id = v_tenant and producto_id = v_prod_id and ubicacion_id = v_loc.id and caducidad = v_cad
      for update;

      if v_lote_id is not null then
        update public.bebidas_camara_lotes set cantidad = cantidad + v_add_rec where id = v_lote_id;
      else
        insert into public.bebidas_camara_lotes (tenant_id, producto_id, ubicacion_id, cantidad, caducidad, prioridad_barra)
        values (v_tenant, v_prod_id, v_loc.id, v_add_rec, v_cad, false);
      end if;

      insert into public.bebidas_movimientos (
        tenant_id, tipo, producto_id, producto_nombre, cantidad, unidad,
        ubicacion_destino_id, motivo, detalle, usuario, usuario_id
      ) values (
        v_tenant, 'entrada_pedido', v_prod_id, coalesce(v_line ->> 'nombre', 'Producto'),
        v_add_rec, coalesce(v_line ->> 'unidad', 'cajas'), v_loc.id, 'albaran',
        format('Albarán #%s (%s) → %s (cad. %s)', v_order.id, v_order.proveedor, v_loc.nombre, v_cad),
        v_email, auth.uid()
      );
      v_total_added := v_total_added + v_add_rec;
    end if;

    if v_new_rec < v_pedida then v_all_complete := false; end if;
    v_updated_lineas := v_updated_lineas || jsonb_build_array(
      v_line || jsonb_build_object('cantidad_recibida', v_new_rec, 'caducidad', v_cad::text));
  end loop;

  v_next_state := case when v_all_complete then 'Recibido' else 'Parcial' end;
  update public.bebidas_pedidos
  set estado = v_next_state, fecha_recepcion = current_date, lineas = v_updated_lineas
  where id = v_order.id;

  v_result := jsonb_build_object('ok', true, 'estado', v_next_state, 'total_recibido', v_total_added);
  if p_idempotency_key is not null then
    insert into public.bebidas_operaciones (tenant_id, idempotency_key, operacion, usuario_id, respuesta)
    values (v_tenant, p_idempotency_key, 'recibir_pedido', auth.uid(), v_result)
    on conflict (tenant_id, idempotency_key) do nothing;
  end if;
  return v_result;
end;
$function$;

create or replace function public.stock_fijar_conteo(
  p_producto_id bigint, p_ubicacion_id bigint, p_cantidad_real integer, p_caducidad_defecto date default null
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant text;
  v_email text;
  v_prod record;
  v_loc record;
  v_actual integer := 0;
  v_diff integer;
  v_lote record;
  v_rem integer;
  v_take integer;
  v_cad date;
  v_last_id bigint;
begin
  select tenant_id into v_tenant from public.perfiles where id = auth.uid();
  if v_tenant is null then raise exception 'No autorizado'; end if;
  if p_cantidad_real is null or p_cantidad_real < 0 then raise exception 'Cantidad inválida'; end if;

  v_email := coalesce(auth.jwt() ->> 'email', 'usuario');

  select id, nombre, unidad into v_prod
  from public.bebidas_productos where id = p_producto_id and tenant_id = v_tenant;
  if not found then raise exception 'Producto no encontrado'; end if;

  select id, nombre into v_loc
  from public.bebidas_ubicaciones
  where id = p_ubicacion_id and tenant_id = v_tenant and tipo in ('patio', 'camara');
  if not found then raise exception 'Ubicación inválida'; end if;

  -- Solo lotes válidos: los caducados se retiran con merma, no con el conteo
  for v_lote in
    select id, cantidad from public.bebidas_camara_lotes
    where tenant_id = v_tenant and producto_id = p_producto_id and ubicacion_id = p_ubicacion_id
      and cantidad > 0 and caducidad >= current_date
    for update
  loop
    v_actual := v_actual + v_lote.cantidad;
  end loop;

  v_diff := p_cantidad_real - v_actual;
  if v_diff = 0 then
    return jsonb_build_object('ok', true, 'diferencia', 0);
  end if;

  if v_diff > 0 then
    select id into v_last_id
    from public.bebidas_camara_lotes
    where tenant_id = v_tenant and producto_id = p_producto_id and ubicacion_id = p_ubicacion_id
      and cantidad > 0 and caducidad >= current_date
    order by caducidad desc, id desc limit 1;

    if v_last_id is not null and p_caducidad_defecto is null then
      update public.bebidas_camara_lotes set cantidad = cantidad + v_diff where id = v_last_id;
    else
      v_cad := coalesce(p_caducidad_defecto, current_date + 180);
      insert into public.bebidas_camara_lotes (tenant_id, producto_id, ubicacion_id, cantidad, caducidad, prioridad_barra)
      values (v_tenant, p_producto_id, p_ubicacion_id, v_diff, v_cad, false);
    end if;
  else
    v_rem := abs(v_diff);
    for v_lote in
      select id, cantidad from public.bebidas_camara_lotes
      where tenant_id = v_tenant and producto_id = p_producto_id and ubicacion_id = p_ubicacion_id
        and cantidad > 0 and caducidad >= current_date
      order by prioridad_barra desc, caducidad asc, id asc
    loop
      exit when v_rem <= 0;
      v_take := least(v_lote.cantidad, v_rem);
      update public.bebidas_camara_lotes set cantidad = cantidad - v_take where id = v_lote.id;
      v_rem := v_rem - v_take;
    end loop;
  end if;

  insert into public.bebidas_movimientos (
    tenant_id, tipo, producto_id, producto_nombre, cantidad, unidad,
    ubicacion_destino_id, motivo, detalle, usuario, usuario_id
  ) values (
    v_tenant, 'conteo', v_prod.id, v_prod.nombre, v_diff, v_prod.unidad,
    v_loc.id, 'cuadre_semanal', format('Conteo en %s (%s → %s)', v_loc.nombre, v_actual, p_cantidad_real), v_email, auth.uid()
  );

  return jsonb_build_object('ok', true, 'anterior', v_actual, 'actual', p_cantidad_real, 'diferencia', v_diff);
end;
$function$;

create or replace function public.stock_salida_rapida(
  p_producto_id bigint, p_ubicacion_id bigint, p_cantidad integer,
  p_motivo text default 'salida_barra', p_idempotency_key uuid default null
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tenant text;
  v_email text;
  v_prod record;
  v_loc record;
  v_lote record;
  v_remaining integer;
  v_take integer;
  v_deducted integer := 0;
  v_cached jsonb;
  v_result jsonb;
begin
  select tenant_id into v_tenant from public.perfiles where id = auth.uid();
  if v_tenant is null then raise exception 'No autorizado'; end if;
  if p_cantidad is null or p_cantidad <= 0 then raise exception 'La cantidad debe ser mayor que 0'; end if;

  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtext(v_tenant || ':salida:' || p_idempotency_key::text));
    select respuesta into v_cached
    from public.bebidas_operaciones
    where tenant_id = v_tenant and idempotency_key = p_idempotency_key;
    if found then
      return v_cached || jsonb_build_object('reintento_idempotente', true);
    end if;
  end if;

  v_email := coalesce(auth.jwt() ->> 'email', 'usuario');

  select id, nombre, unidad into v_prod
  from public.bebidas_productos
  where id = p_producto_id and tenant_id = v_tenant;
  if not found then raise exception 'Producto no encontrado'; end if;

  select id, nombre into v_loc
  from public.bebidas_ubicaciones
  where id = p_ubicacion_id and tenant_id = v_tenant;
  if not found then raise exception 'Ubicación no encontrada'; end if;

  v_remaining := p_cantidad;

  -- La merma retira primero lo caducado; las salidas a barra nunca lo tocan
  for v_lote in
    select id, cantidad, caducidad
    from public.bebidas_camara_lotes
    where tenant_id = v_tenant
      and producto_id = p_producto_id
      and ubicacion_id = p_ubicacion_id
      and cantidad > 0
      and (p_motivo = 'merma' or caducidad >= current_date)
    order by (caducidad < current_date) desc, prioridad_barra desc, caducidad asc, id asc
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(v_lote.cantidad, v_remaining);
    update public.bebidas_camara_lotes
    set cantidad = cantidad - v_take
    where id = v_lote.id;

    v_remaining := v_remaining - v_take;
    v_deducted := v_deducted + v_take;
  end loop;

  if v_deducted = 0 then
    return jsonb_build_object(
      'ok', false,
      'mensaje', 'Sin stock válido disponible en esta ubicación (puede estar a 0 o caducado).'
    );
  end if;

  insert into public.bebidas_movimientos (
    tenant_id, tipo, producto_id, producto_nombre, cantidad, unidad,
    ubicacion_origen_id, motivo, detalle, usuario, usuario_id
  ) values (
    v_tenant, p_motivo, v_prod.id, v_prod.nombre, -v_deducted, v_prod.unidad,
    v_loc.id, p_motivo, format('%s desde %s (FEFO)', p_motivo, v_loc.nombre), v_email, auth.uid()
  );

  v_result := jsonb_build_object('ok', true, 'descontado', v_deducted, 'faltante', v_remaining);

  if p_idempotency_key is not null then
    insert into public.bebidas_operaciones (tenant_id, idempotency_key, operacion, usuario_id, respuesta)
    values (v_tenant, p_idempotency_key, 'salida_rapida', auth.uid(), v_result)
    on conflict (tenant_id, idempotency_key) do nothing;
  end if;

  return v_result;
end;
$function$;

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

create index bebidas_operaciones_conteos_idx
  on public.bebidas_operaciones (tenant_id, ((respuesta ->> 'producto_id'))) where operacion = 'conteo';

-- Las funciones de stock solo se pueden usar con sesión iniciada
revoke execute on function
  public.get_prevision_semanal(date, integer),
  public.stock_entrada_lote(bigint, bigint, integer, date, text),
  public.stock_salida_rapida(bigint, bigint, integer, text, uuid),
  public.stock_mover_patio_camara(bigint, integer, uuid),
  public.stock_fijar_conteo(bigint, bigint, integer, date),
  public.stock_recibir_pedido(bigint, bigint, jsonb, uuid),
  public.stock_sincronizar(uuid, text, text, jsonb, numeric)
from public, anon;
grant execute on function
  public.get_prevision_semanal(date, integer),
  public.stock_entrada_lote(bigint, bigint, integer, date, text),
  public.stock_salida_rapida(bigint, bigint, integer, text, uuid),
  public.stock_mover_patio_camara(bigint, integer, uuid),
  public.stock_fijar_conteo(bigint, bigint, integer, date),
  public.stock_recibir_pedido(bigint, bigint, jsonb, uuid),
  public.stock_sincronizar(uuid, text, text, jsonb, numeric)
to authenticated, service_role;

-- 4. PERMISOS POR FILA (RLS)
create policy audit_logs_select_superadmin on public.audit_logs for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy auth_insert_app_logs on public.app_logs for insert to authenticated
  with check (tenant_id = public.current_tenant_id());
create policy superadmin_manage_app_logs on public.app_logs for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy superadmin_read_daily_reports on public.daily_reports for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy superadmin_read_bebidas_operaciones on public.bebidas_operaciones for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy superadmin_only_bebidas_costes on public.bebidas_costes for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy superadmin_only_bebidas_pedidos on public.bebidas_pedidos for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy superadmin_only_bebidas_proveedores on public.bebidas_proveedores for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy cierres_zona_rw_reservas on public.cierres_zona for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'))
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy lista_espera_rw_reservas on public.lista_espera for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'))
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy clientes_select_reservas on public.clientes for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy clientes_insert_reservas on public.clientes for insert to authenticated
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy clientes_update_reservas on public.clientes for update to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'))
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy clientes_delete_superadmin on public.clientes for delete to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy reservas_select_reservas on public.reservas for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy reservas_insert_reservas on public.reservas for insert to authenticated
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy reservas_update_reservas on public.reservas for update to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'))
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy reservas_delete_superadmin on public.reservas for delete to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy perfiles_select_auth on public.perfiles for select to authenticated
  using (id = auth.uid() or (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin'));
create policy perfiles_insert_superadmin on public.perfiles for insert to authenticated
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
create policy perfiles_update_auth on public.perfiles for update to authenticated
  using (id = auth.uid() or (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin'))
  with check (id = auth.uid() or (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin'));
create policy perfiles_delete_superadmin on public.perfiles for delete to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin' and id <> auth.uid());
create policy zonas_select_auth on public.zonas for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() in ('superadmin', 'sala'));
create policy zonas_write_superadmin on public.zonas for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');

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

drop trigger if exists trg_horario_reservas on public.reservas;
create trigger trg_horario_reservas before insert or update of fecha, turno, hora on public.reservas
  for each row execute function public.comprobar_horario_reserva();
drop trigger if exists trg_horario_espera on public.lista_espera;
create trigger trg_horario_espera before insert or update of fecha, turno, hora on public.lista_espera
  for each row execute function public.comprobar_horario_reserva();

-- NOTAS DE RELEVO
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

-- ASISTENTE DE RESERVAS (WhatsApp y voz)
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

-- 2) El dibujo, si Dirección quiere otro distinto del que sale solo ("forma:color:etiqueta")
alter table public.bebidas_productos add column if not exists dibujo text check (length(dibujo) <= 40);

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

-- 5. TIEMPO REAL
alter publication supabase_realtime add table
  public.reservas, public.lista_espera, public.cierres_zona, public.eventos_semana,
  public.bebidas_productos, public.bebidas_camara_lotes, public.bebidas_frigo_stock,
  public.bebidas_pedidos, public.bebidas_movimientos, public.notas_relevo,
  public.temporadas, public.dias_especiales, public.reservas_impresas, public.reservas_avisos;

-- 6. SALONES INICIALES
insert into public.zonas (nombre, ambiente, aforo_orientativo) values
  ('La Casona', 'Interior', 130),
  ('Salón Andalucía', 'Interior', 400),
  ('Terraza', 'Exterior', 60),
  ('Los Toneles', 'Exterior', 35);

commit;

-- COPIAS DE SEGURIDAD. Dirección puede descargar las copias desde la app. Solo leer: ni sala ni nadie de fuera.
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
