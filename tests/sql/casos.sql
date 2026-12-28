-- Comprueba horario, permisos y stock en la base de datos. Si algo no cuadra, se para con error.
\set ON_ERROR_STOP 1
create schema prueba;
grant usage on schema prueba to anon, authenticated;

-- Entrar como el usuario u (1 sala, 2 dirección, 3 dirección de otro restaurante)
create function prueba.entrar(u int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated', 'email', 'u' || u || '@x.es')::text, false) $$;
create function prueba.igual(que text, sale anyelement, esperado anyelement) returns void language plpgsql as $$
begin
  if sale is distinct from esperado then raise exception 'MAL: % (sale %, debía ser %)', que, sale, esperado; end if;
end $$;
create function prueba.falla(que text, orden text) returns void language plpgsql as $$
begin
  begin
    execute orden;
  exception when others then return;
  end;
  raise exception 'MAL: % debía rechazarse', que;
end $$;
create function prueba.funciona(que text, orden text) returns void language plpgsql as $$
begin
  execute orden;
exception when others then raise exception 'MAL: % (%)', que, sqlerrm;
end $$;

insert into auth.users select ('00000000-0000-0000-0000-00000000000' || g)::uuid from generate_series(1, 3) g;
insert into perfiles (id, email, rol, tenant_id) values
  ('00000000-0000-0000-0000-000000000001', 'u1@x.es', 'sala', 'el-guerra-granada'),
  ('00000000-0000-0000-0000-000000000002', 'u2@x.es', 'superadmin', 'el-guerra-granada'),
  ('00000000-0000-0000-0000-000000000003', 'u3@x.es', 'superadmin', 'otro');
insert into bebidas_productos (tenant_id, nombre) values ('el-guerra-granada', 'Alhambra');
insert into bebidas_costes (producto_id, tenant_id, precio_caja) values (1, 'el-guerra-granada', 12.5);
insert into bebidas_ubicaciones (tenant_id, nombre, tipo) values
  ('el-guerra-granada', 'Cámara', 'camara'), ('el-guerra-granada', 'Patio', 'patio');
insert into bebidas_camara_lotes (tenant_id, producto_id, ubicacion_id, cantidad, caducidad) values
  ('el-guerra-granada', 1, 1, 5, current_date + 90), ('el-guerra-granada', 1, 1, 3, current_date + 10),
  ('el-guerra-granada', 1, 1, 7, current_date - 1), ('el-guerra-granada', 1, 2, 6, current_date + 60);
insert into daily_reports (tenant_id, fecha, resumen) values ('el-guerra-granada', current_date, 'x');

-- ========== HORARIO: la base de datos y la app tienen que decir lo mismo (horario.mjs) ==========
do $$ declare r record; pasa boolean; begin
  for r in select * from horario_app loop
    begin
      insert into reservas (fecha, turno, hora, nombre, telefono, personas, zona)
      values (r.fecha, r.turno, r.hora, 'Horario', '611222333', 2, 'La Casona');
      pasa := true;
    exception when raise_exception then pasa := false;
    end;
    perform prueba.igual(format('horario %s %s %s', r.fecha, r.turno, r.hora), pasa, r.permitida);
  end loop;
end $$;
delete from reservas;
delete from dias_especiales;
delete from temporadas;
select prueba.igual('los festivos son los mismos en la app (10 años)', (select count(*)::int from generate_series(0, 3659) n
  where public.festivo(current_date + n) <> exists (select 1 from festivos_app where fecha = current_date + n)), 0);

-- ========== SALA ==========
select prueba.entrar(1);
set role authenticated;
select prueba.funciona('sala apunta una reserva',
  $$select crear_reserva_con_cliente(current_date + 1, 'Mediodía', '14:30', 'Eva', '611 222 333', 4, 'La Casona', '', '')$$);
select prueba.igual('la reserva se guarda', (select count(*)::int from reservas), 1);
select prueba.igual('y crea la ficha del cliente', (select count(*)::int from clientes), 1);
select prueba.igual('sala no ve precios', (select count(*)::int from bebidas_costes), 0);
select prueba.falla('sala no cambia el horario', $$insert into dias_especiales (tenant_id, fecha, noche) values ('el-guerra-granada', current_date, true)$$);
select prueba.funciona('sala apunta menú y alergias', $$update reservas set menu = 'Navidad', num_menus = 4, senal_eur = 50, alergias = 'marisco'$$);
select prueba.falla('una señal negativa', $$update reservas set senal_eur = -1$$);
select prueba.igual('sala no ve los partes', (select count(*)::int from daily_reports), 0);
select prueba.igual('sala no ve las copias', (select count(*)::int from storage.objects), 0);
select prueba.falla('cambiar cantidades a mano', 'update bebidas_camara_lotes set cantidad = 99');
select prueba.falla('borrar lotes', 'delete from bebidas_camara_lotes');
do $$ begin
  begin update perfiles set rol = 'superadmin' where id = auth.uid(); exception when others then null; end;
  perform prueba.igual('sala no puede hacerse jefe', current_user_role(), 'sala');
end $$;

-- ========== STOCK ==========
create temp view lotes as select ubicacion_id u, caducidad - current_date dias, cantidad c from bebidas_camara_lotes where cantidad > 0;
create function pg_temp.lotes() returns text language sql as
  $$ select string_agg(format('%s/%s=%s', u, dias, c), ' ' order by u, dias) from lotes $$;
create function pg_temp.apunte(clave int, op text, datos jsonb, movil text default 'a', hace numeric default 0) returns jsonb language sql as
  $$ select stock_sincronizar(('00000000-0000-0000-0000-0000000001' || clave)::uuid, movil, op, datos || '{"producto_id":1}', hace) $$;

select pg_temp.apunte(10, 'salida', '{"ubicacion_id":1,"cantidad":4}');
select prueba.igual('sale primero lo que antes caduca, no lo caducado', pg_temp.lotes(), '1/-1=7 1/90=4 2/60=6');
select pg_temp.apunte(10, 'salida', '{"ubicacion_id":1,"cantidad":4}');
select prueba.igual('el mismo apunte dos veces cuenta una', pg_temp.lotes(), '1/-1=7 1/90=4 2/60=6');
select prueba.falla('sacar de un sitio que no existe', $$select pg_temp.apunte(12, 'salida', '{"ubicacion_id":9,"cantidad":1}')$$);
select pg_temp.apunte(13, 'mover', '{"cantidad":2}');
select prueba.igual('de Patio a Cámara', pg_temp.lotes(), '1/-1=7 1/60=2 1/90=4 2/60=4');
select pg_temp.apunte(14, 'conteo', '{"ubicacion_id":1,"cantidad":1}');
select prueba.igual('el conteo respeta lo caducado', pg_temp.lotes(), '1/-1=7 1/90=1 2/60=4');
select pg_temp.apunte(15, 'salida', '{"ubicacion_id":1,"cantidad":1}', 'b', 3600);
select prueba.igual('un apunte de antes del conteo de otro móvil no resta', pg_temp.lotes(), '1/-1=7 1/90=1 2/60=4');
select pg_temp.apunte(16, 'salida', '{"ubicacion_id":1,"cantidad":2,"motivo":"merma"}');
select prueba.igual('al tirar, primero lo caducado', pg_temp.lotes(), '1/-1=5 1/90=1 2/60=4');

-- ========== DIRECCIÓN: pedido recibido en dos veces ==========
reset role;
insert into bebidas_pedidos (tenant_id, proveedor, estado, lineas)
values ('el-guerra-granada', 'Dist', 'Pedido', '[{"producto_id":1,"nombre":"Alhambra","cantidad_pedida":10,"cantidad_recibida":0}]');
set role authenticated;
select prueba.falla('sala no recibe pedidos', $$select stock_recibir_pedido(1, 1, '[{"producto_id":1,"cantidad_recibida":1}]')$$);
select prueba.entrar(2);
select prueba.igual('recibo una parte', stock_recibir_pedido(1, 1, jsonb_build_array(jsonb_build_object('producto_id', 1, 'cantidad_recibida', 6, 'caducidad', current_date + 90))) ->> 'estado', 'Parcial');
select prueba.igual('recibo el resto', stock_recibir_pedido(1, 1, jsonb_build_array(jsonb_build_object('producto_id', 1, 'cantidad_recibida', 4, 'caducidad', current_date + 90))) ->> 'estado', 'Recibido');
select prueba.igual('las cajas entran en Cámara', pg_temp.lotes(), '1/-1=5 1/90=11 2/60=4');
select prueba.funciona('dirección abre un día', $$insert into dias_especiales (tenant_id, fecha, nombre, noche) values ('el-guerra-granada', current_date + 9, 'Fiesta', true)$$);
select prueba.funciona('y crea una temporada', $$insert into temporadas (tenant_id, nombre, desde, hasta) values ('el-guerra-granada', 'Verano', current_date + 90, current_date + 150)$$);
select prueba.falla('un horario del revés', $$insert into temporadas (tenant_id, nombre, desde, hasta) values ('el-guerra-granada', 'Mal', current_date, current_date - 1)$$);
select prueba.falla('un día para otro restaurante', $$insert into dias_especiales (tenant_id, fecha) values ('otro', current_date)$$);
select prueba.igual('dirección ve precios', (select count(*)::int from bebidas_costes), 1);
select prueba.igual('dirección ve solo las copias', (select string_agg(name, ',') from storage.objects), 'copia');

-- ========== OTRO RESTAURANTE Y SIN SESIÓN ==========
select prueba.entrar(3);
select prueba.igual('otro restaurante no ve reservas', (select count(*)::int from reservas), 0);
select prueba.igual('ni clientes', (select count(*)::int from clientes), 0);
select prueba.igual('ni stock', (select count(*)::int from bebidas_camara_lotes), 0);
select prueba.igual('ni horarios', (select count(*)::int from dias_especiales), 0);
select prueba.igual('ni copias', (select count(*)::int from storage.objects), 0);
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ declare t text; begin
  foreach t in array array['reservas', 'clientes', 'perfiles', 'bebidas_camara_lotes', 'notas_relevo', 'daily_reports', 'dias_especiales', 'temporadas'] loop
    perform prueba.falla('leer ' || t || ' sin sesión', 'select * from ' || t);
  end loop;
end $$;
select prueba.falla('reservar sin sesión',
  $$select crear_reserva_con_cliente(current_date + 1, 'Mediodía', '14:30', 'X', '611222333', 4, 'La Casona', '', '')$$);
reset role;
