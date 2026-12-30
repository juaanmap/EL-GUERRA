import { describe, expect, it } from 'vitest';
import { getExamCases, getMistakes, gradeExam } from '../src/utils/aiExam.js';

const BLANK = { intencion: '', fecha: '', turno: '', hora: '', personas: 0, nombre: '', ambiente: '', alergias: '', celebracion: '', notas: '', respuesta: '', reserva_fecha: '', temas: [] };
const SAMPLE = { 'cel[ií]ac|gluten': 'un celíaco' };
const perfect = (espera) => ({ ...BLANK, ...Object.fromEntries(Object.entries(espera).map(([key, v]) =>
  [key, v instanceof RegExp ? SAMPLE[v.source] ?? v.source : key !== 'temas' && Array.isArray(v) ? v[0] : v])) });

describe('examen de las IA', () => {
  it('60 mensajes, y quien lo entiende todo saca un 60, sea el día que sea', () => {
    for (let i = 0; i < 8; i++) {
      const cases = getExamCases(new Date(2026, 11, 26 + i, 12));
      expect(cases).toHaveLength(60);
      expect(new Set(cases.map((c) => c.texto)).size).toBe(60);
      expect(cases.filter((c) => getMistakes(c, perfect(c.espera)).length > 0).map((c) => c.texto)).toEqual([]);
    }
  });

  it('caza el dato equivocado y el inventado, pero no repetir lo ya sabido', () => {
    const test = { espera: { hora: '15:00' }, memoria: { personas: 4 } };
    expect(getMistakes(test, { ...BLANK, hora: '15:00', personas: 4 })).toEqual([]);
    expect(getMistakes(test, { ...BLANK, hora: '14:00' })).toEqual(['hora']);
    expect(getMistakes(test, { ...BLANK, hora: '15:00', nombre: 'Eva' })).toEqual(['nombre']);
  });

  it('no contestar no es entender mal, y el gasto sale de lo que cobra', () => {
    const cases = [1, 2, 3].map(() => ({ espera: { personas: 4 }, memoria: {} }));
    const ok = (ms, personas) => ({ leido: { ...BLANK, personas }, ms, entrada: 1000, salida: 100 });
    const grade = gradeExam(cases, [ok(900, 4), ok(2000, 5), { fallo: 'error 503', ms: 1 }], [1, 10]);
    expect(grade).toMatchObject({ answered: 2, right: 1, failed: 1, why: 'error 503' });
    expect(grade.eurosPer1000).toBeCloseTo(1.72);
  });
});
