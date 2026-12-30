-- El Guerra · Botón "Algo no va bien" y notificaciones en el móvil de Dirección. Se puede ejecutar varias veces.
begin;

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

-- Debe salir: listo
select case when to_regclass('public.avisos_equipo') is not null
  and to_regclass('public.avisos_dispositivos') is not null
  and to_regclass('public.avisos_claves') is not null then 'listo' else 'FALTA' end as resultado;
