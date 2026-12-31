-- Lo mínimo de Supabase para cargar supabase/esquema.sql en un Postgres normal
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
alter role service_role bypassrls; -- como en Supabase
create schema auth;
create table auth.users (id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
create schema storage;
create table storage.objects (id int, bucket_id text, name text);
alter table storage.objects enable row level security;
insert into storage.objects values (1, 'backups', 'copia'), (2, 'otro', 'x');
grant usage on schema auth, public, storage to anon, authenticated, service_role;
grant select on storage.objects to anon, authenticated;
create publication supabase_realtime;
-- Supabase da estos permisos por defecto: lo que proteja la app tiene que quitarlos
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
