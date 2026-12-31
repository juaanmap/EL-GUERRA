// El tiempo: lo que se lee de AEMET por sus dos vías y cómo se enseña
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLook, getNextDays, buttonHTML, daysHTML, fixAccents, sourceText } from '../src/modules/servicio/tiempo.js';

let handler;
let secrets;
let calls;
let web;
const latin = (text) => new Response(Uint8Array.from(text, (c) => c.charCodeAt(0)));
const XML = `<?xml version="1.0" encoding="ISO-8859-15" ?>
<root id="18101"><origen><productor>AEMET</productor></origen><nombre>Huétor Vega</nombre><prediccion>
<dia fecha="2026-12-29">
<prob_precipitacion periodo="00-24"></prob_precipitacion><prob_precipitacion periodo="12-18">80</prob_precipitacion><prob_precipitacion periodo="18-24">15</prob_precipitacion>
<estado_cielo periodo="00-24" descripcion=""></estado_cielo><estado_cielo periodo="12-24" descripcion="Cubierto con lluvia">26</estado_cielo>
<temperatura><maxima>14</maxima><minima>-2</minima><dato hora="06">1</dato></temperatura>
<sens_termica><maxima>9</maxima><minima>-6</minima></sens_termica></dia>
<dia fecha="2027-01-03"><prob_precipitacion>0</prob_precipitacion><estado_cielo descripcion="Despejado">11</estado_cielo>
<temperatura><maxima>12</maxima><minima>0</minima></temperatura></dia></prediccion></root>`;
const JSON_DAY = [{ nombre: 'Huétor Vega', prediccion: { dia: [{
  fecha: '2026-12-29T00:00:00',
  probPrecipitacion: [{ value: 35, periodo: '00-24' }, { value: 5, periodo: '12-18' }],
  estadoCielo: [{ value: '14', periodo: '00-24', descripcion: 'Nuboso' }],
  temperatura: { maxima: 15, minima: 0, dato: [] },
}] } }];
const ask = async (body) => { const res = await handler(new Request('https://x/tiempo', { method: 'POST', body: body && JSON.stringify(body) })); return { status: res.status, ...(await res.json()) }; };

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: (k) => secrets[k] }, serve: (fn) => { handler = fn; } });
  vi.stubGlobal('fetch', async (input, init = {}) => {
    calls.push([String(input), init.headers?.api_key]);
    return web(new URL(input));
  });
});
beforeEach(async () => {
  secrets = {};
  calls = [];
  web = () => latin(XML);
  vi.resetModules(); // sin la previsión guardada de la prueba anterior
  await import('../supabase/functions/tiempo/index.ts');
});

describe('función tiempo', () => {
  it('sin clave usa el archivo abierto, con tildes, tramos pasados y días sin tramos', async () => {
    expect(await ask()).toMatchObject({
      ok: true, municipio: 'Huétor Vega', via: 'archivo',
      dias: [
        { fecha: '2026-12-29', cielo: 'Cubierto con lluvia', lluvia: 80, mediodia: 80, noche: 15, max: 14, min: -2 },
        { fecha: '2027-01-03', cielo: 'Despejado', lluvia: 0, mediodia: null, noche: null, max: 12, min: 0 },
      ],
    });
    expect(calls).toEqual([['https://www.aemet.es/xml/municipios/localidad_18101.xml', undefined]]);
  });
  it('con clave usa la API y solo manda la clave a AEMET una vez', async () => {
    secrets = { AEMET_API_KEY: 'clave', AEMET_MUNICIPIO: '18087' };
    web = (url) => latin(JSON.stringify(url.pathname.includes('/api/') ? { estado: 200, datos: 'https://opendata.aemet.es/opendata/sh/abc' } : JSON_DAY));
    expect(await ask()).toMatchObject({ via: 'api', municipio: 'Huétor Vega', dias: [{ fecha: '2026-12-29', cielo: 'Nuboso', lluvia: 35, mediodia: 5, max: 15, min: 0 }] });
    expect(calls.map(([url, key]) => [url.includes('/diaria/18087'), key])).toEqual([[true, 'clave'], [false, undefined]]);
  });
  it('si la clave ha caducado, sigue con el archivo abierto', async () => {
    secrets = { AEMET_API_KEY: 'vieja' };
    web = (url) => (url.hostname === 'opendata.aemet.es' ? new Response('{}', { status: 401 }) : latin(XML));
    expect(await ask()).toMatchObject({ via: 'archivo', aviso: 'clave_rechazada' });
  });
  it('dice por qué no usa la API: sin clave, clave mala por dentro de un 200, o caída', async () => {
    const why = async (key, answer) => {
      secrets = { AEMET_API_KEY: key };
      web = (url) => (url.hostname === 'opendata.aemet.es' ? answer() : latin(XML));
      vi.resetModules();
      await import('../supabase/functions/tiempo/index.ts');
      return (await ask()).aviso;
    };
    expect(await why('', null)).toBe('sin_clave');
    expect(await why('mala', () => latin('{"descripcion":"API key invalido","estado":401}'))).toBe('clave_rechazada');
    expect(await why('buena', () => new Response('', { status: 500 }))).toBe('api_no_contesta');
    await why(' "cla\nve" ', () => new Response('', { status: 500 }));
    expect(calls.find(([, key]) => key === 'clave')).toBeTruthy(); // pegada con comillas o saltos
  });
  it('«Actualizar» no espera a la hora, pero tampoco machaca a AEMET', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await ask();
      await ask({ forzar: true });
      expect(calls).toHaveLength(1);
      vi.advanceTimersByTime(61_000);
      await ask();
      expect(calls).toHaveLength(1);
      await ask({ forzar: true });
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('pregunta a AEMET una vez por hora, y si no contesta lo dice', async () => {
    await ask();
    await ask();
    expect(calls).toHaveLength(1);
    vi.resetModules();
    await import('../supabase/functions/tiempo/index.ts');
    web = () => new Response('', { status: 503 });
    expect(await ask()).toMatchObject({ status: 502, ok: false });
  });
});

describe('en la app', () => {
  it('arregla las tildes rotas y no toca las buenas', () => {
    expect(['HuÃ©tor Vega', 'Huétor Vega', 'CÃ¡diar', 'Â', 'Ã', undefined].map(fixAccents)).toEqual(['Huétor Vega', 'Huétor Vega', 'Cádiar', 'Â', 'Ã', '']);
  });
  it('el motivo de no usar la API solo lo ve Dirección', () => {
    expect(sourceText({ via: 'api' }, true)).toContain('Conectado');
    expect(sourceText({ via: 'archivo', aviso: 'sin_clave' }, true)).toContain('AEMET_API_KEY');
    expect(sourceText({ via: 'archivo', aviso: 'sin_clave' }, false)).not.toContain('AEMET_API_KEY');
    expect(sourceText({ via: 'archivo' }, true)).toBe('Por el archivo abierto de AEMET.');
  });
  it('cada cielo con su dibujo', () => {
    expect(['Despejado', 'Poco nuboso', 'Intervalos nubosos', 'Cubierto', 'Muy nuboso con lluvia escasa', 'Nuboso con tormenta y lluvia escasa', 'Cubierto con nieve', 'Calima', ''].map(getLook))
      .toEqual(['sol', 'claros', 'claros', 'nubes', 'lluvia', 'tormenta', 'nieve', 'niebla', '']);
  });
  it('siete días desde hoy, sin los pasados', () => {
    const dias = Array.from({ length: 9 }, (_, i) => ({ fecha: `2027-01-0${i + 1}` })).reverse();
    expect(getNextDays({ dias }, '2027-01-02').map(d => d.fecha.at(-1)).join('')).toBe('2345678');
    expect(getNextDays(null)).toEqual([]);
  });
  it('enseña el tiempo del día elegido, y si AEMET no llega lo dice', () => {
    const day = { fecha: '2026-12-29', cielo: 'Despejado', max: 0, min: -3, lluvia: 0 };
    const data = { dias: [day, { ...day, fecha: '2027-01-02', cielo: 'Cubierto con lluvia', max: 12, lluvia: 80 }] };
    expect(buttonHTML(data, '2026-12-29')).toMatch(/Martes, 29 de diciembre[\s\S]*0°<\/strong> \/ -3°.*Lluvia 0 %/); // un 0 no es «no se sabe»
    expect(buttonHTML(data, '2027-01-02')).toMatch(/Sábado, 2 de enero[\s\S]*12°[\s\S]*Lluvia 80 %/);
    for (const none of [data, null]) expect(buttonHTML(none, '2027-01-16', '2026-12-29')).toMatch(/Sábado, 16 de enero[\s\S]*Previsión no disponible/);
    expect(buttonHTML(data, '2026-12-20', '2026-12-29')).not.toContain('Previsión'); // de un día pasado no hace falta
    expect(daysHTML([{ ...day, max: null, lluvia: null }], '2026-12-29')).toMatch(/Hoy[\s\S]*–<\/strong>[\s\S]*Lluvia –/);
    expect(daysHTML([{ ...day, cielo: '<img src=x>' }], '2026-12-29')).not.toContain('<img');
  });
});
