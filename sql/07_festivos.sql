-- El Guerra · Solo cierran a las 8 Nochebuena, Navidad, Nochevieja, Año Nuevo y Reyes. Se puede ejecutar varias veces.
-- Los demás festivos dan cenas si caen en viernes o sábado (Toma de Granada, Viernes Santo...).
-- Estos días se cierra a las 8 de la tarde, caigan en el día que caigan: no hay cenas. La misma lista está en schedule.js.
create or replace function public.festivo(p_fecha date) returns boolean
language sql immutable set search_path to 'public'
as $function$ select to_char(p_fecha, 'MM-DD') in ('12-24', '12-25', '12-31', '01-01', '01-06'); $function$;

-- Debe salir: listo
select case when public.festivo('2027-01-01') and not public.festivo('2027-01-02') then 'listo' else 'FALTA' end as resultado;
