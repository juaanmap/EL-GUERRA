-- El Guerra · Bloque D: estado de la copia de seguridad en la app. Se puede ejecutar varias veces.
-- No borra ni cambia ningún dato.
begin;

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

commit;

notify pgrst, 'reload schema';

-- Debe salir: true, true
select
  exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'daily_reports' and column_name = 'copia') as parte_listo,
  exists (select 1 from pg_policies
    where schemaname = 'storage' and policyname = 'superadmin_descarga_copias') as descarga_lista;
