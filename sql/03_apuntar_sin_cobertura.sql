-- El Guerra · Bloque B: apuntar sin cobertura. Se puede ejecutar varias veces sin problema.
-- Solo añade una función y un índice: no cambia ni borra ningún dato.
begin;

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

commit;

-- La app detecta la función en cuanto se vuelve a abrir
notify pgrst, 'reload schema';

-- Debe salir: listo
select case when to_regprocedure('public.stock_sincronizar(uuid,text,text,jsonb,numeric)') is not null
  then 'listo' else 'falta algo' end as resultado;
