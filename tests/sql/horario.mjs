// Pasa el horario de la app a una tabla, para comprobar que la base de datos aplica el mismo
import { getScheduleError } from '../../src/utils/schedule.js';
import { getLocalDateString } from '../../src/utils/date.js';

const rows = [];
for (let day = 2; day <= 8; day++) {
  const fecha = getLocalDateString(day);
  for (const turno of ['Mediodía', 'Noche']) {
    for (let min = 12 * 60; min < 24 * 60; min += 15) {
      const hora = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
      rows.push(`('${fecha}', '${turno}', '${hora}', ${getScheduleError(fecha, turno, hora) === ''})`);
    }
  }
}
console.log(`create table horario_app (fecha date, turno text, hora text, permitida boolean);\ninsert into horario_app values\n${rows.join(',\n')};`);
