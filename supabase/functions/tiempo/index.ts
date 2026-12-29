// El tiempo de los próximos 7 días, de AEMET. Se pega en Supabase > Edge Functions, con el nombre exacto: tiempo
// Funciona sin ningún secreto, con el archivo abierto que AEMET publica de cada municipio.
// Opcionales: AEMET_API_KEY (API de AEMET OpenData; esas claves caducan a los 3 meses y, si falla, se sigue con
// el archivo abierto) y AEMET_MUNICIPIO (código del municipio; 18101, Huétor Vega, si no se pone).
const env = (name: string) => (Deno.env.get(name) ?? '').trim();
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const FRESH_MS = 60 * 60 * 1000; // AEMET cambia la previsión unas pocas veces al día

type Slot = { periodo: string; valor: string };
type RawDay = { fecha: string; cielo: Slot[]; lluvia: Slot[]; max: string; min: string };
type Forecast = { municipio: string; via: string; aviso?: string; dias: unknown[] };
let saved: { at: number; forecast: Forecast } | null = null;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** AEMET suele mandar los textos en ISO-8859-15, no en UTF-8. */
async function getText(url: string, headers: Record<string, string> = {}): Promise<string> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`AEMET responde ${res.status}`);
  const bytes = await res.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('iso-8859-15').decode(bytes);
  }
}

const number = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** Los tramos que ya han pasado llegan vacíos: se coge el más amplio que tenga algo. */
const pick = (slots: Slot[], order: string[]) =>
  order.map((p) => slots.find((s) => s.periodo === p && s.valor !== '')?.valor).find((v) => v !== undefined);

function tidy(day: RawDay) {
  const slots = (list: Slot[]) => list.map((s) => ({ periodo: s.periodo || '00-24', valor: s.valor.trim() }));
  const cielo = slots(day.cielo);
  const lluvia = slots(day.lluvia);
  const all = lluvia.map((s) => number(s.valor)).filter((n) => n !== null);
  return {
    fecha: day.fecha.slice(0, 10),
    cielo: pick(cielo, ['00-24', '12-24', '12-18', '18-24', '00-12', '06-12', '00-06']) ?? '',
    lluvia: number(pick(lluvia, ['00-24'])) ?? (all.length > 0 ? Math.max(...all) : null),
    mediodia: number(pick(lluvia, ['12-18'])),
    noche: number(pick(lluvia, ['18-24'])),
    max: number(day.max),
    min: number(day.min),
  };
}

// ---------- Vía 1: API con clave ----------
// deno-lint-ignore no-explicit-any
const fromJson = (list: any[] = [], field: string): Slot[] => list.map((s) => ({ periodo: s.periodo ?? '', valor: String(s[field] ?? '') }));

async function fromApi(town: string, key: string): Promise<Forecast> {
  const first = JSON.parse(await getText(`https://opendata.aemet.es/opendata/api/prediccion/especifica/municipio/diaria/${town}`, { api_key: key }));
  // AEMET contesta primero con la dirección de los datos. Con una clave mala puede mandar un 200 y el 401 por dentro
  if (!first.datos) throw new Error(`AEMET responde ${first.estado ?? 'sin datos'}`);
  const link = new URL(String(first.datos));
  if (link.hostname !== 'opendata.aemet.es') throw new Error('AEMET da una dirección desconocida');
  const [data] = JSON.parse(await getText(link.href));
  return {
    municipio: String(data.nombre ?? ''),
    via: 'api',
    // deno-lint-ignore no-explicit-any
    dias: data.prediccion.dia.map((d: any) => tidy({
      fecha: String(d.fecha),
      cielo: fromJson(d.estadoCielo, 'descripcion'),
      lluvia: fromJson(d.probPrecipitacion, 'value'),
      max: String(d.temperatura?.maxima ?? ''),
      min: String(d.temperatura?.minima ?? ''),
    })),
  };
}

// ---------- Vía 2: archivo abierto, sin clave ----------
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`))?.[1] ?? '';
const inside = (xml: string, name: string) => xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`))?.[1].trim() ?? '';
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}\\b([^>]*?)(?:/>|>([^<]*)</${name}>)`, 'g'))];

async function fromFile(town: string): Promise<Forecast> {
  const xml = await getText(`https://www.aemet.es/xml/municipios/localidad_${town}.xml`);
  const dias = [...xml.matchAll(/<dia\b([^>]*)>([\s\S]*?)<\/dia>/g)].map(([, head, body]) => {
    const heat = inside(body, 'temperatura');
    return tidy({
      fecha: attr(head, 'fecha'),
      cielo: tags(body, 'estado_cielo').map(([, a]) => ({ periodo: attr(a, 'periodo'), valor: attr(a, 'descripcion') })),
      lluvia: tags(body, 'prob_precipitacion').map(([, a, v]) => ({ periodo: attr(a, 'periodo'), valor: v ?? '' })),
      max: inside(heat, 'maxima'),
      min: inside(heat, 'minima'),
    });
  });
  return { municipio: inside(xml, 'nombre'), via: 'archivo', dias };
}

async function getForecast(): Promise<Forecast> {
  const town = /^\d{5}$/.test(env('AEMET_MUNICIPIO')) ? env('AEMET_MUNICIPIO') : '18101';
  const key = env('AEMET_API_KEY').replace(/[\s"']/g, ''); // por si se ha pegado con comillas o saltos de línea
  let aviso = key ? '' : 'sin_clave';
  const ways = [...(key ? [() => fromApi(town, key)] : []), () => fromFile(town)];
  for (const way of ways) {
    try {
      const forecast = await way();
      if (forecast.dias.length > 0) return { ...forecast, aviso: forecast.via === 'api' ? '' : aviso };
      console.error('AEMET: la previsión ha llegado vacía');
      aviso ||= 'api_no_contesta';
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error('AEMET:', why);
      aviso ||= /\b40[13]\b/.test(why) ? 'clave_rechazada' : 'api_no_contesta';
    }
  }
  throw new Error('sin previsión');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  // «Actualizar» pregunta otra vez, como mucho una por minuto
  const { forzar } = await req.json().catch(() => ({}));
  if (!saved || Date.now() - saved.at > (forzar === true ? 60_000 : FRESH_MS)) {
    try {
      saved = { at: Date.now(), forecast: await getForecast() };
    } catch {
      // Mejor la de hace unas horas que ninguna
      if (!saved || Date.now() - saved.at > 12 * FRESH_MS) return reply({ ok: false, error: 'AEMET no contesta ahora mismo' }, 502);
    }
  }
  return reply({ ok: true, ...saved.forecast, consultado: new Date(saved.at).toISOString() });
});
