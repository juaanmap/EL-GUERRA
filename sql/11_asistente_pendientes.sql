-- El Guerra · Las preguntas sin respuesta y los fallos del asistente van a Superadmin, no a las notas del turno. Se puede ejecutar varias veces.
begin;

create table if not exists public.asistente_pendientes (
  id bigint generated always as identity primary key,
  tenant_id text not null,
  tipo text not null check (tipo in ('pregunta', 'sin_atender')),
  texto text not null check (length(texto) between 1 and 300),
  telefono text not null default '', -- solo en 'sin_atender', para poder llamar
  veces integer not null default 1,
  resuelto boolean not null default false,
  ultima timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists asistente_pendientes_idx on public.asistente_pendientes (tenant_id, resuelto, ultima);
alter table public.asistente_pendientes enable row level security;
drop policy if exists pendientes_direccion on public.asistente_pendientes;
create policy pendientes_direccion on public.asistente_pendientes for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin')
  with check (tenant_id = public.current_tenant_id() and public.current_user_role() = 'superadmin');
revoke all on public.asistente_pendientes from anon, authenticated;
grant select on public.asistente_pendientes to authenticated;
grant update (resuelto) on public.asistente_pendientes to authenticated;

-- Lo mismo otra vez suma una vez más, no otra fila
create or replace function public.bot_pendiente(p_tenant text, p_tipo text, p_texto text, p_telefono text) returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare v_texto text := left(trim(p_texto), 300);
begin
  if v_texto = '' then return; end if;
  delete from public.asistente_pendientes where ultima < now() - interval '90 days';
  update public.asistente_pendientes set veces = veces + 1, ultima = now(), texto = v_texto
  where tenant_id = p_tenant and tipo = p_tipo and not resuelto and telefono = p_telefono
    and (p_tipo = 'sin_atender' or lower(texto) = lower(v_texto));
  if not found then
    insert into public.asistente_pendientes (tenant_id, tipo, texto, telefono) values (p_tenant, p_tipo, v_texto, p_telefono);
  end if;
end;
$function$;
revoke execute on function public.bot_pendiente(text, text, text, text) from public, anon, authenticated;
grant execute on function public.bot_pendiente(text, text, text, text) to service_role;

-- Las que ya habían caído en las notas del turno: las preguntas se pasan aquí y todas quedan como vistas
insert into public.asistente_pendientes (tenant_id, tipo, texto, ultima)
select tenant_id, 'pregunta', left(split_part(texto, 'Escribe: ', 2), 300), max(created_at) from public.notas_relevo
where autor = 'WhatsApp' and visto_en is null and texto like 'Pregunta algo que el asistente no sabe.%Escribe: _%'
group by 1, 3;
update public.notas_relevo set visto_en = now()
where autor = 'WhatsApp' and visto_en is null and (texto like 'Pregunta algo que el asistente no sabe.%'
  or texto like 'A un cliente no le ha llegado la respuesta del asistente%' or texto like 'El asistente ha fallado con un cliente%');

commit;

notify pgrst, 'reload schema';

-- Debe salir: listo
select case when to_regclass('public.asistente_pendientes') is not null
  and to_regprocedure('public.bot_pendiente(text,text,text,text)') is not null then 'listo' else 'FALTA' end as resultado;
