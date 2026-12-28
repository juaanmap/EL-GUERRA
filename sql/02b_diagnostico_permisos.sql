-- El Guerra · Tarea 2, diagnóstico. SOLO LECTURA: no cambia nada ni muestra datos de clientes.
-- Devuelve una única celda con la estructura y los permisos. Las claves conocidas salen como [OCULTO].
select regexp_replace(jsonb_build_object(
  'tablas', (
    select jsonb_object_agg(c.relname, jsonb_build_object(
      'rls', c.relrowsecurity,
      'tipo', c.relkind,
      'columnas', (
        select jsonb_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod),
          case when a.attnotnull then 'not null' end,
          case when a.attidentity <> '' then 'identity' end,
          'default ' || pg_get_expr(d.adbin, d.adrelid)) order by a.attnum)
        from pg_attribute a
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
      'restricciones', (
        select jsonb_agg(conname || ': ' || pg_get_constraintdef(oid) order by conname)
        from pg_constraint where conrelid = c.oid),
      'indices', (
        select jsonb_agg(indexdef order by indexname)
        from pg_indexes where schemaname = 'public' and tablename = c.relname),
      'triggers', (
        select jsonb_agg(pg_get_triggerdef(t.oid) order by t.tgname)
        from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal),
      'permisos_anon', concat_ws(',',
        case when has_table_privilege('anon', c.oid, 'select') then 'select' end,
        case when has_table_privilege('anon', c.oid, 'insert') then 'insert' end,
        case when has_table_privilege('anon', c.oid, 'update') then 'update' end,
        case when has_table_privilege('anon', c.oid, 'delete') then 'delete' end)
    ))
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')),
  'politicas', (
    select jsonb_agg(jsonb_build_object('tabla', schemaname || '.' || tablename, 'nombre', policyname,
      'accion', cmd, 'modo', permissive, 'roles', roles, 'using', qual, 'check', with_check) order by schemaname, tablename, policyname)
    from pg_policies where schemaname in ('public', 'storage')),
  'funciones', (
    select jsonb_agg(jsonb_build_object(
      'firma', p.oid::regprocedure::text,
      'anon', has_function_privilege('anon', p.oid, 'execute'),
      'authenticated', has_function_privilege('authenticated', p.oid, 'execute'),
      'codigo', case when p.proname not in ('stock_fijar_conteo', 'stock_salida_rapida', 'stock_mover_patio_camara')
        then pg_get_functiondef(p.oid) end) order by p.proname)
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and not exists (select 1 from pg_depend x
        where x.classid = 'pg_proc'::regclass and x.objid = p.oid and x.deptype = 'e')),
  'triggers_auth', (
    select jsonb_agg(pg_get_triggerdef(t.oid))
    from pg_trigger t where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal),
  'realtime', (
    select jsonb_agg(tablename order by tablename)
    from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'),
  'usuarios_por_rol', (
    select jsonb_object_agg(rol, n) from (select rol, count(*) n from public.perfiles group by rol) r)
)::text, '(eyJ[A-Za-z0-9_-]{8,}[A-Za-z0-9._-]*|sb_secret_[A-Za-z0-9_-]+|AIza[A-Za-z0-9_-]{20,}|Bearer +[A-Za-z0-9._-]+)', '[OCULTO]', 'g') as diagnostico;
