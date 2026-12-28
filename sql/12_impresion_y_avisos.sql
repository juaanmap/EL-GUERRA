-- El Guerra · Qué reservas están ya impresas (lo ven todos) y avisos cuando un cliente cancela o cambia por WhatsApp. Se puede ejecutar varias veces.
begin;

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

commit;

notify pgrst, 'reload schema';

-- Debe salir: listo
select case when to_regclass('public.reservas_impresas') is not null and to_regclass('public.reservas_avisos') is not null
  and exists (select 1 from pg_trigger where tgname = 'trg_avisar_cambio_reserva') then 'listo' else 'FALTA' end as resultado;
