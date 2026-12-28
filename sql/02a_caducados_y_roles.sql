-- El Guerra · Tarea 2, parte 1. Se puede ejecutar varias veces sin problema.
-- 1) El conteo solo cuadra lotes válidos (antes contaba también los caducados).
-- 2) La merma retira primero lo caducado, aunque haya otro lote con prioridad de barra.
-- 3) Nadie puede cambiarse el rol ni el restaurante desde la app, salvo un superadmin.
begin;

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

create or replace function public.proteger_rol_perfil()
returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
begin
  -- Solo se vigila a quien entra desde la app. El panel de Supabase, las altas
  -- de Auth y la clave de servicio siguen funcionando igual.
  if coalesce(auth.jwt() ->> 'role', '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.id = old.id
     and new.rol is not distinct from old.rol
     and new.tenant_id is not distinct from old.tenant_id then
    return new;
  end if;

  -- Un superadmin puede gestionar perfiles, pero solo de su restaurante
  if exists (
    select 1 from public.perfiles p
    where p.id = auth.uid() and p.rol = 'superadmin' and p.tenant_id = new.tenant_id
      and (tg_op = 'INSERT' or p.tenant_id = old.tenant_id)
  ) then
    return new;
  end if;

  raise exception 'No autorizado: solo un superadmin puede cambiar roles';
end;
$function$;

drop trigger if exists proteger_rol_perfil on public.perfiles;
create trigger proteger_rol_perfil
  before insert or update on public.perfiles
  for each row execute function public.proteger_rol_perfil();

commit;
