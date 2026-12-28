-- El Guerra · Tarea 2, parte 2 y última. Se puede ejecutar varias veces sin problema.
begin;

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

commit;
