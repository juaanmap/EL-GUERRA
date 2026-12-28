// Pasa el horario de la app a una tabla, para comprobar que la base de datos aplica el mismo
import { getHoliday, getScheduleError, setScheduleConfig } from '../../src/utils/schedule.js';
import { getLocalDateString as day } from '../../src/utils/date.js';

const hours = { mediodia_desde: '13:00', mediodia_hasta: '15:45', noche_desde: '20:30', noche_hasta: '23:45' };
const temporadas = [
  { id: 1, nombre: 'Verano', desde: day(20), hasta: day(40), dias_mediodia: [1, 2, 3, 4, 5, 6], dias_noche: [1, 2, 3, 4, 5, 6, 7], ...hours },
  { id: 2, nombre: 'Dentro de otra', desde: day(30), hasta: day(34), dias_mediodia: [], dias_noche: [2], ...hours, noche_hasta: '22:00' },
];
const especiales = [
  { id: 1, fecha: day(4), nombre: 'Solo cena', mediodia: false, noche: true, ...hours },
  { id: 2, fecha: day(5), nombre: 'Cerrado', mediodia: false, noche: false, ...hours },
  { id: 3, fecha: day(25), nombre: 'Manda sobre la temporada', mediodia: true, noche: false, ...hours, mediodia_hasta: '18:00' },
];
setScheduleConfig({ temporadas, especiales });

const value = (v) => (Array.isArray(v) ? `'{${v}}'` : typeof v === 'string' ? `'${v}'` : v);
const insert = (table, rows) => rows.map(({ id, ...row }) =>
  `insert into ${table} (tenant_id, ${Object.keys(row)}) values ('el-guerra-granada', ${Object.values(row).map(value)});`).join('\n');

const cases = [];
for (const offset of [2, 3, 4, 5, 6, 7, 8, 20, 21, 22, 23, 24, 25, 26, 30, 31, 32, 33, 34, 35, 40, 41]) {
  for (const turno of ['Mediodía', 'Noche']) {
    for (let min = 12 * 60; min < 24 * 60; min += 15) {
      const hora = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
      cases.push(`('${day(offset)}', '${turno}', '${hora}', ${getScheduleError(day(offset), turno, hora) === ''})`);
    }
  }
}
const holidays = Array.from({ length: 3660 }, (_, i) => day(i)).filter(getHoliday);
console.log(`create table festivos_app (fecha date);
insert into festivos_app values ${holidays.map((d) => `('${d}')`)};
${insert('temporadas', temporadas)}
${insert('dias_especiales', especiales)}
create table horario_app (fecha date, turno text, hora text, permitida boolean);
insert into horario_app values
${cases.join(',\n')};`);
