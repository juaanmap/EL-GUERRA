-- El Guerra · El asistente termina de contestar un mensaje antes de leer el siguiente. Se puede ejecutar varias veces.
-- Antes hay que actualizar la función "whatsapp" de Supabase.
begin;

-- Si llegan varios mensajes seguidos solo responde el último, y con todos juntos.
-- Mientras se contesta uno, el siguiente espera: así no se pierde lo que se acababa de entender.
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

commit;

notify pgrst, 'reload schema';

-- Debe salir: listo
select case when pg_get_functiondef('public.bot_tomar(text,text,text)'::regprocedure) like '%ocupado%' then 'listo' else 'FALTA' end as resultado;
