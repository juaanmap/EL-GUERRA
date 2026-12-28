-- El Guerra · Bloque C: horario de reservas y notas de relevo. Se puede ejecutar varias veces.
-- No toca las reservas que ya existen. Después hay que ejecutar el 06, que hace editable el horario.
begin;

-- 1) HORARIO. Vale para todo lo que entre: app, WhatsApp y llamadas.
--    Mediodía de 13:30 a 16:00, todos los días. Noche de 20:00 a 23:00, solo viernes y sábado.
create or replace function public.comprobar_horario_reserva()
returns trigger
language plpgsql set search_path to 'public'
as $function$
declare
  v_hora time;
begin
  -- Cancelar, mover de salón o corregir una reserva antigua no se comprueba
  if tg_op = 'UPDATE' and new.fecha = old.fecha and new.turno = old.turno
    and left(new.hora, 5) = left(old.hora, 5) then return new; end if;
  if new.fecha < (now() at time zone 'Europe/Madrid')::date - 1 then return new; end if;

  if new.hora !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]' then raise exception 'Hora inválida: %', new.hora; end if;
  v_hora := substring(new.hora from '^[0-9]{1,2}:[0-9]{2}')::time;

  if new.turno = 'Noche' then
    if extract(isodow from new.fecha) not in (5, 6) then
      raise exception 'Ese día no hay cenas: solo viernes y sábado';
    end if;
    if v_hora not between time '20:00' and time '23:00' then
      raise exception 'Las reservas de noche son de 20:00 a 23:00';
    end if;
  elsif v_hora not between time '13:30' and time '16:00' then
    raise exception 'Las reservas de mediodía son de 13:30 a 16:00';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_horario_reservas on public.reservas;
create trigger trg_horario_reservas before insert or update of fecha, turno, hora on public.reservas
  for each row execute function public.comprobar_horario_reserva();
drop trigger if exists trg_horario_espera on public.lista_espera;
create trigger trg_horario_espera before insert or update of fecha, turno, hora on public.lista_espera
  for each row execute function public.comprobar_horario_reserva();

-- 2) NOTAS DE RELEVO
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

do $$ begin
  if not exists (select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notas_relevo') then
    alter publication supabase_realtime add table public.notas_relevo;
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

-- Reservas futuras que ya están fuera de horario, para llamarles. Lo normal es que salga vacío.
select fecha, turno, hora, nombre, personas from public.reservas
where fecha >= current_date and estado <> 'Cancelada'
  and ((turno = 'Noche' and (extract(isodow from fecha) not in (5, 6) or left(hora, 5) not between '20:00' and '23:00'))
    or (turno = 'Mediodía' and left(hora, 5) not between '13:30' and '16:00'))
order by fecha, hora;
