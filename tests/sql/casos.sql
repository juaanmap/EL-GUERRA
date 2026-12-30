-- Comprueba horario, permisos y stock en la base de datos. Si algo no cuadra, se para con error.
\set ON_ERROR_STOP 1
create schema prueba;
grant usage on schema prueba to anon, authenticated, service_role;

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
select pg_temp.apunte(20, 'conteo', '{"ubicacion_id":1,"cantidad":1}');
select prueba.igual('sala no ve el registro de conteos', (select count(*)::int from bebidas_operaciones), 0);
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
select prueba.igual('dirección ve para el resumen también el conteo que coincidía',
  (select concat_ws('/', respuesta ->> 'actual', respuesta ->> 'diferencia', respuesta ->> 'producto_id') from bebidas_operaciones where operacion = 'conteo' order by id desc limit 1), '1/0/1');
select prueba.igual('dirección ve precios', (select count(*)::int from bebidas_costes), 1);
select prueba.igual('dirección ve solo las copias', (select string_agg(name, ',') from storage.objects), 'copia');

-- ========== ASISTENTE DE WHATSAPP ==========
select prueba.falla('el equipo no llama a las funciones del asistente', $$select bot_mis_reservas('el-guerra-granada', '34655000111')$$);
reset role;
select set_config('request.jwt.claims', '', false);
set role service_role;
create temp table bot (que text, r jsonb);
create function pg_temp.reserva(personas int, tel text, ambiente text default '', dia int default 3) returns jsonb language sql as
  $$ select bot_crear_reserva('el-guerra-granada', 'WhatsApp', current_date + dia, 'Mediodía', '14:30', 'Bot', tel, personas, ambiente, '', 'gluten', '') $$;
insert into cierres_zona (tenant_id, fecha, zona_nombre, cerrada) values ('el-guerra-granada', current_date + 3, 'La Casona', true);
insert into bot select 'uno', pg_temp.reserva(4, '34655000111');
select prueba.igual('salta el salón cerrado', (select r ->> 'zona' from bot where que = 'uno'), 'Salón Andalucía');
select prueba.igual('teléfono como lo apunta el equipo', (select telefono || '/' || origen || '/' || alergias from reservas where id = (select (r ->> 'id')::bigint from bot where que = 'uno')), '655000111/WhatsApp/gluten');
select prueba.igual('un grupo queda pendiente', pg_temp.reserva(12, '34655000222') ->> 'estado', 'Pendiente grupo');
select prueba.igual('fuera, en Terraza', pg_temp.reserva(50, '34655000333', 'Exterior') ->> 'zona', 'Terraza');
select prueba.igual('si no cabe, el siguiente salón de fuera', pg_temp.reserva(30, '34655000444', 'Exterior') ->> 'zona', 'Los Toneles');
select prueba.igual('fuera ya no cabe nadie más', pg_temp.reserva(30, '34655000555', 'Exterior') ->> 'motivo', 'completo');
select prueba.igual('ni con fecha pasada', pg_temp.reserva(2, '34655000555', '', -1) ->> 'motivo', 'fecha');
select prueba.igual('ni para dentro de un año', pg_temp.reserva(2, '34655000555', '', 365) ->> 'motivo', 'fecha');
select pg_temp.reserva(2, '34655000111', '', 6), pg_temp.reserva(2, '34655000111', '', 7);
select prueba.igual('máximo 3 reservas por teléfono', pg_temp.reserva(2, '+34 655 000 111', '', 10) ->> 'motivo', 'demasiadas');
select prueba.falla('el horario también vale para el bot', $$select bot_crear_reserva('el-guerra-granada', 'WhatsApp', current_date + 6, 'Mediodía', '18:00', 'Bot', '34655000666', 2, '', '', '', '')$$);
select prueba.igual('ve las suyas', jsonb_array_length(bot_mis_reservas('el-guerra-granada', '34655000111')), 3);
select prueba.igual('no cancela la de otro', bot_cancelar('el-guerra-granada', '34655000222', (select (r ->> 'id')::bigint from bot where que = 'uno')), false);
select prueba.igual('sí la suya', bot_cancelar('el-guerra-granada', '34655000111', (select (r ->> 'id')::bigint from bot where que = 'uno')), true);
select prueba.igual('mensaje nuevo', bot_recibir('el-guerra-granada', '34655000111', 'm1', 'hola', 100), 'nuevo');
select prueba.igual('Meta lo repite', bot_recibir('el-guerra-granada', '34655000111', 'm1', 'hola', 100), 'repetido');
select prueba.igual('otro seguido', bot_recibir('el-guerra-granada', '34655000111', 'm2', 'para 4', 100), 'nuevo');
select prueba.igual('el primero no contesta', bot_tomar('el-guerra-granada', '34655000111', 'm1'), null::jsonb);
select prueba.igual('el último los lleva todos', bot_tomar('el-guerra-granada', '34655000111', 'm2') -> 'textos', '["hola", "para 4"]'::jsonb);
select prueba.igual('y solo una vez', bot_tomar('el-guerra-granada', '34655000111', 'm2'), null::jsonb);
select bot_guardar('el-guerra-granada', '34655000111', 'CONFIRMAR', '{"personas": 4}');
select bot_recibir('el-guerra-granada', '34655000111', 'm3', 'sí', 100);
select prueba.igual('otro mientras contesta', bot_recibir('el-guerra-granada', '34655000111', 'm3b', 'x', 100), 'nuevo');
select bot_recibir('el-guerra-granada', '34655000777', 'z1', 'a', 100), bot_tomar('el-guerra-granada', '34655000777', 'z1'), bot_recibir('el-guerra-granada', '34655000777', 'z2', 'b', 100);
select prueba.igual('el siguiente espera', bot_tomar('el-guerra-granada', '34655000777', 'z2'), '{"ocupado": true}'::jsonb);
select bot_guardar('el-guerra-granada', '34655000777', 'INICIO', '{"personas": 9}');
select prueba.igual('y lee lo ya entendido', bot_tomar('el-guerra-granada', '34655000777', 'z2') -> 'memoria', '{"personas": 9}'::jsonb);
select prueba.igual('se acuerda', bot_tomar('el-guerra-granada', '34655000111', 'm3b') -> 'memoria', '{"personas": 4}'::jsonb);
select prueba.igual('tope del mes', bot_recibir('el-guerra-granada', '34655000111', 'm4', 'x', 3), 'tope');
select prueba.igual('freno por teléfono', (select max(bot_recibir('el-guerra-granada', '34655000999', 'f' || n, 'x', 1000)) from generate_series(1, 41) n), 'nuevo');
select prueba.igual('freno: el siguiente no pasa', bot_recibir('el-guerra-granada', '34655000999', 'f42', 'x', 1000), 'freno');
-- Cambiar una reserva: la suya, con sitio y horario, y sin perder lo apuntado por el equipo
insert into bot select 'cambio', pg_temp.reserva(4, '34655000123', '', 12);
create function pg_temp.cambia(tel text, dia int, personas int, ambiente text default '', hora text default '15:00') returns jsonb language sql as
  $$ select bot_cambiar('el-guerra-granada', tel, (select (r ->> 'id')::bigint from bot where que = 'cambio'), current_date + dia, 'Mediodía', hora, '', personas, ambiente, 'trona', '', '') $$;
select set_config('request.method', 'POST', false); -- como si llegara por la API
update reservas set notas = 'mesa junto a la ventana' where id = (select (r ->> 'id')::bigint from bot where que = 'cambio');
select prueba.igual('cambia de día y personas', pg_temp.cambia('34655000123', 13, 6) ->> 'ok', 'true');
select prueba.igual('queda bien apuntada', (select (fecha - current_date) || '/' || hora || '/' || personas || '/' || zona || '/' || notas || '/' || alergias || '/' || nombre from reservas where id = (select (r ->> 'id')::bigint from bot where que = 'cambio')),
  '13/15:00/6/La Casona/mesa junto a la ventana · trona/gluten/Bot');
select prueba.igual('pasa fuera si lo pide', pg_temp.cambia('34655000123', 13, 6, 'Exterior') ->> 'zona', 'Terraza');
select prueba.igual('y sigue en su salón si no dice nada', pg_temp.cambia('34655000123', 13, 7) ->> 'zona', 'Terraza');
select prueba.igual('su propio sitio no le estorba', pg_temp.cambia('34655000123', 13, 60, 'Exterior') ->> 'zona', 'Terraza');
select prueba.igual('un grupo vuelve a revisarse', (select estado from reservas where id = (select (r ->> 'id')::bigint from bot where que = 'cambio')), 'Pendiente grupo');
select prueba.igual('el equipo se entera de cada cambio', (select string_agg(detalle, ' / ' order by id) from reservas_avisos where detalle like '%Personas%'),
  (select 'Día: ' || to_char(current_date + 12, 'DD/MM') || ' a ' || to_char(current_date + 13, 'DD/MM') || ' · Hora: 14:30 a 15:00 · Personas: 4 a 6 · Notas nuevas / Personas: 6 a 7 / Personas: 7 a 60 · Falta aprobarla'));
insert into bot select 'baja', pg_temp.reserva(2, '34655000321', '', 14);
select pg_temp.reserva(2, '34655000322', '', 14);
select bot_cancelar('el-guerra-granada', '34655000321', (select (r ->> 'id')::bigint from bot where que = 'baja'));
select prueba.igual('y de una cancelación', (select count(*)::int from reservas_avisos where tipo = 'cancelada'), 1);
select prueba.igual('nadie cambia la de otro', pg_temp.cambia('34655000222', 13, 2) ->> 'motivo', 'no_esta');
select prueba.falla('fuera de horario no', $$select pg_temp.cambia('34655000123', 13, 6, '', '18:00')$$);
select prueba.igual('en "mis reservas" sale el salón', bot_mis_reservas('el-guerra-granada', '34655000123') -> 0 ->> 'zona', 'Terraza');
select bot_avisar('el-guerra-granada', 'WhatsApp', 'Llamar a Bot');
select bot_pendiente('el-guerra-granada', 'pregunta', 'ponen fútbol?', ''), bot_pendiente('el-guerra-granada', 'pregunta', 'Ponen fútbol?', ''),
  bot_pendiente('el-guerra-granada', 'sin_atender', 'token', '34655000111'), bot_pendiente('el-guerra-granada', 'sin_atender', 'otro', '34655000222');
select prueba.igual('lo repetido se cuenta', (select string_agg(tipo || veces, ',' order by id) from asistente_pendientes), 'pregunta2,sin_atender1,sin_atender1');
select prueba.igual('el aviso llega al equipo', (select autor from notas_relevo where texto = 'Llamar a Bot'), 'WhatsApp');
reset role;
set role authenticated;

select prueba.entrar(2);
select prueba.funciona('dirección escribe respuestas', $$insert into asistente_respuestas (tenant_id, tema, respuesta) values ('el-guerra-granada', 'Aparcamiento', 'Sí')$$);
select prueba.falla('pero no las de otro restaurante', $$insert into asistente_respuestas (tenant_id, tema, respuesta) values ('otro', 'Aparcamiento', 'Sí')$$);
select prueba.funciona('dirección resuelve una pregunta', $$update asistente_pendientes set resuelto = true where tipo = 'pregunta'$$);
select prueba.igual('resuelta', (select count(*)::int from asistente_pendientes where not resuelto), 2);
select prueba.entrar(1);
select prueba.funciona('sala marca visto', $$update reservas_avisos set visto_en = now() where tipo = 'cancelada'$$);
select prueba.igual('y queda quién ha sido', (select count(*)::int from reservas_avisos where tipo = 'cancelada' and visto_por = auth.jwt() ->> 'email'), 1);
select prueba.falla('nadie inventa avisos', $$insert into reservas_avisos (tenant_id, reserva_id, tipo) select tenant_id, id, 'cancelada' from reservas limit 1$$);
select prueba.funciona('lo que cambia el equipo no avisa', $$update reservas set personas = 3 where telefono = '655000322'$$);
select prueba.igual('sin aviso', (select count(*)::int from reservas_avisos a join reservas r on r.id = a.reserva_id where r.telefono = '655000322'), 0);
select prueba.funciona('apunta lo impreso', $$insert into reservas_impresas (tenant_id, reserva_id, fecha, turno, tipo, huella) select tenant_id, id, fecha, turno, 'papel', 'x' from reservas where telefono = '655000322'$$);
select prueba.falla('ni en otro restaurante', $$insert into reservas_impresas (tenant_id, reserva_id, fecha, turno, tipo, huella) select 'otro', id, fecha, turno, 'lista', 'x' from reservas where telefono = '655000322'$$);
select prueba.igual('sala no ve los pendientes del asistente', (select count(*)::int from asistente_pendientes), 0);
select prueba.falla('sala no las escribe', $$insert into asistente_respuestas (tenant_id, tema, respuesta) values ('el-guerra-granada', 'Mascotas', 'No')$$);

select prueba.funciona('sala avisa de que algo no va bien', $$insert into avisos_equipo (tenant_id, texto, vista) values ('el-guerra-granada', 'No guarda', 'servicio')$$);
select prueba.igual('pero no lee los avisos', (select count(*)::int from avisos_equipo), 0);
select prueba.falla('ni firma por otro', $$insert into avisos_equipo (tenant_id, texto, autor) values ('el-guerra-granada', 'x', 'jefe@x.es')$$);
select prueba.falla('ni avisa a otro restaurante', $$insert into avisos_equipo (tenant_id, texto) values ('otro', 'x')$$);
select prueba.falla('ni manda uno vacío', $$insert into avisos_equipo (tenant_id, texto) values ('el-guerra-granada', '  ')$$);
select prueba.entrar(2);
select prueba.igual('dirección lo ve con su autor', (select texto || autor || notificado from avisos_equipo), 'No guardau1@x.esfalse');
select prueba.falla('dirección no toca el texto', $$update avisos_equipo set texto = 'x'$$);
select prueba.falla('nadie lee la clave de firmar', $$select * from avisos_claves$$);
select prueba.falla('ni los móviles', $$select * from avisos_dispositivos$$);
select prueba.funciona('y lo da por hecho', $$update avisos_equipo set resuelto = true$$);

-- ========== OTRO RESTAURANTE Y SIN SESIÓN ==========
select prueba.entrar(3);
select prueba.igual('otro restaurante no ve reservas', (select count(*)::int from reservas), 0);
select prueba.igual('ni clientes', (select count(*)::int from clientes), 0);
select prueba.igual('ni stock', (select count(*)::int from bebidas_camara_lotes), 0);
select prueba.igual('ni horarios', (select count(*)::int from dias_especiales), 0);
select prueba.igual('ni avisos del equipo', (select count(*)::int from avisos_equipo), 0);
select prueba.igual('ni copias', (select count(*)::int from storage.objects), 0);
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ declare t text; begin
  foreach t in array array['reservas', 'clientes', 'perfiles', 'bebidas_camara_lotes', 'notas_relevo', 'daily_reports', 'dias_especiales', 'temporadas', 'asistente_respuestas', 'asistente_pendientes', 'reservas_impresas', 'reservas_avisos', 'avisos_equipo', 'avisos_claves', 'avisos_dispositivos'] loop
    perform prueba.falla('leer ' || t || ' sin sesión', 'select * from ' || t);
  end loop;
end $$;
select prueba.falla('reservar sin sesión',
  $$select crear_reserva_con_cliente(current_date + 1, 'Mediodía', '14:30', 'X', '611222333', 4, 'La Casona', '', '')$$);
reset role;

-- ========== ENFERMERÍA Y ALCOHOL ==========
reset role;
select set_config('request.jwt.claims', '', false);
insert into bebidas_productos (tenant_id, nombre, familia, unidad) values ('el-guerra-granada', 'Ginebra', 'Destilados', 'botellas');
insert into bebidas_ubicaciones (tenant_id, nombre, tipo, orden) values ('el-guerra-granada', 'Enfermería', 'patio', 90) on conflict do nothing;
set role authenticated;
select prueba.entrar(1);
select stock_fijar_conteo((select id from bebidas_productos where nombre = 'Ginebra'), (select id from bebidas_ubicaciones where nombre = 'Enfermería'), 5);
select prueba.igual('el alcohol contado no caduca', (select cantidad || '/' || caducidad from bebidas_camara_lotes l join bebidas_productos p on p.id = l.producto_id where p.nombre = 'Ginebra'), '5/2099-12-31');
