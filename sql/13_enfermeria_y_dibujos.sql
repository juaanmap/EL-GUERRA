-- El Guerra · Enfermería (donde se guarda el alcohol), dibujo de cada bebida y alcohol sin caducidad. Se puede ejecutar varias veces.
begin;

-- 1) Enfermería: un cuarto del patio. Va después de Patio, así "Pasar a Cámara" sigue saliendo del Patio
insert into public.bebidas_ubicaciones (tenant_id, nombre, tipo, orden)
select u.tenant_id, 'Enfermería', 'patio', max(u.orden) + 10
from public.bebidas_ubicaciones u
group by u.tenant_id having bool_or(u.tipo = 'patio' and u.activa)
on conflict (tenant_id, nombre) do nothing;

-- 2) El dibujo, si Dirección quiere otro distinto del que sale solo ("forma:color:etiqueta")
alter table public.bebidas_productos add column if not exists dibujo text check (length(dibujo) <= 40);

-- 3) El alcohol se cuenta por botellas. Solo cambia las que no tienen nada apuntado: 3 cajas no son 3 botellas
update public.bebidas_productos p set unidad = 'botellas'
where p.familia = 'Destilados' and p.unidad = 'cajas'
  and not exists (select 1 from public.bebidas_camara_lotes l where l.producto_id = p.id and l.cantidad > 0);

-- 4) El alcohol no caduca: sin esto, a los seis meses la app lo daría por caducado
create or replace function public.destilado_sin_caducidad() returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if exists (select 1 from public.bebidas_productos where id = new.producto_id and familia = 'Destilados') then
    new.caducidad := date '2099-12-31';
  end if;
  return new;
end;
$function$;
revoke execute on function public.destilado_sin_caducidad() from public, anon, authenticated;
drop trigger if exists trg_destilado_sin_caducidad on public.bebidas_camara_lotes;
create trigger trg_destilado_sin_caducidad before insert or update of caducidad on public.bebidas_camara_lotes
  for each row execute function public.destilado_sin_caducidad();
update public.bebidas_camara_lotes l set caducidad = date '2099-12-31'
from public.bebidas_productos p
where p.id = l.producto_id and p.familia = 'Destilados' and l.caducidad <> date '2099-12-31';

commit;

notify pgrst, 'reload schema';

-- Debe salir: listo
select case when exists (select 1 from public.bebidas_ubicaciones where nombre = 'Enfermería')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bebidas_productos' and column_name = 'dibujo')
  and exists (select 1 from pg_trigger where tgname = 'trg_destilado_sin_caducidad') then 'listo' else 'FALTA' end as resultado;
