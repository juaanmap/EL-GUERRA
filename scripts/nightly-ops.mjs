// scripts/nightly-ops.mjs
// Vigía nocturno de El Guerra:
// 1) Copia de seguridad completa en el bucket privado "backups", comprobada volviéndola a descargar
// 2) Salud técnica (app_logs), operativa y consumo real frente a los ratios por 100 pax
// 3) Parte diario en public.daily_reports (visible en Superadmin), con el estado de la copia
// El repositorio es público: en los registros de GitHub no se escriben datos del restaurante.
// Para recuperar una copia: scripts/restaurar-copia.mjs

import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { BACKUP_TABLES, OPTIONAL_TABLES, SKIPPED_TABLES, keyOf } from './copia-tablas.mjs';

function readConfigFallback(constName) {
  try {
    if (!existsSync('src/config.js')) return '';
    const src = readFileSync('src/config.js', 'utf8');
    const lineRe = new RegExp(`export\\s+const\\s+${constName}\\s*=([^;\\n]+)`);
    const lineMatch = src.match(lineRe);
    if (!lineMatch) return '';
    const rhs = lineMatch[1];
    // Captura tanto literal directo ('valor') como fallback (import.meta.env.X || 'valor')
    const strMatches = [...rhs.matchAll(/['"`]([^'"`]+)['"`]/g)];
    return strMatches.length > 0 ? strMatches[strMatches.length - 1][1].trim() : '';
  } catch {
    return '';
  }
}

const SUPABASE_URL = (process.env.SUPABASE_URL || readConfigFallback('SUPABASE_URL')).replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const TENANT_ID = (process.env.TENANT_ID || readConfigFallback('TENANT_ID')).trim();
if (!SUPABASE_URL) {
  console.error('Falta SUPABASE_URL (en Secrets o en src/config.js).');
  process.exit(1);
}
if (!SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Falta el secreto SUPABASE_SERVICE_ROLE_KEY en GitHub Actions.');
  process.exit(1);
}
if (!TENANT_ID) {
  console.error('Falta TENANT_ID (en Secrets o en src/config.js).');
  process.exit(1);
}

const todayMadrid = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const RETENTION_DAYS = 30;
const MIN_KEPT = 7; // aunque pasen de 30 días, las últimas copias completas no se borran
const PAGE = 1000;
const FILE_RE = /^el-guerra-(\d{4}-\d{2}-\d{2})(?:-\d{6})?(-incompleta)?\.json\.gz$/;
// Si una de estas baja de golpe, alguien ha borrado datos: avisa y no borra copias antiguas
const WATCHED = {
  clientes: 'clientes',
  reservas: 'reservas',
  bebidas_productos: 'bebidas',
  bebidas_ubicaciones: 'cámaras y frigos',
  perfiles: 'usuarios',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sbHeaders(extra = {}) {
  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    ...extra,
  };
  if (!SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`;
  }
  return headers;
}

/** Petición a Supabase con 3 intentos si falla la red o el servidor. */
async function sb(path, { headers, ...options } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${SUPABASE_URL}${path}`, {
        ...options,
        headers: sbHeaders(headers),
        signal: AbortSignal.timeout(30_000),
      });
      if (attempt === 3 || (res.status < 500 && res.status !== 429)) return res;
    } catch (err) {
      if (attempt === 3) throw err;
    }
    await sleep(attempt * Number(process.env.RETRY_MS || 3000));
  }
}

async function readError(res) {
  const txt = await res.text().catch(() => '');
  try {
    const { code, message, error } = JSON.parse(txt);
    return { code: code || '', text: `${res.status} ${message || error || ''}`.trim().slice(0, 160) };
  } catch {
    return { code: '', text: `${res.status} ${txt.slice(0, 160)}`.trim() };
  }
}

// ==================== 1. COPIA DE SEGURIDAD ====================
async function countRows(table) {
  const res = await sb(`/rest/v1/${table}?tenant_id=eq.${encodeURIComponent(TENANT_ID)}&select=${keyOf(table)}`, {
    method: 'HEAD',
    headers: { Prefer: 'count=exact', Range: '0-0' },
  });
  const total = Number((res.headers.get('content-range') || '').split('/')[1]);
  if (!res.ok || !Number.isFinite(total)) throw new Error(`no se pudo contar (${res.status})`);
  return total;
}

/** Descarga la tabla entera por orden de clave, sin límite de filas. */
async function readRows(table) {
  const key = keyOf(table);
  const rows = [];
  for (;;) {
    const after = rows.length ? `&${key}=gt.${encodeURIComponent(rows.at(-1)[key])}` : '';
    const res = await sb(
      `/rest/v1/${table}?tenant_id=eq.${encodeURIComponent(TENANT_ID)}&select=*&order=${key}.asc&limit=${PAGE}${after}`
    );
    if (!res.ok) {
      const { code, text } = await readError(res);
      throw Object.assign(new Error(text), { code });
    }
    const chunk = await res.json();
    if (chunk.length === 0) return rows;
    rows.push(...chunk);
  }
}

async function fetchTable(table) {
  try {
    for (let attempt = 1; ; attempt++) {
      const rows = await readRows(table);
      const total = await countRows(table);
      if (rows.length === total) return { rows, error: null };
      // Alguien estaba guardando justo ahora: se vuelve a leer
      if (attempt === 3) return { rows, error: `leídas ${rows.length} filas de ${total}` };
    }
  } catch (err) {
    if (OPTIONAL_TABLES.includes(table) && ['PGRST205', '42P01'].includes(err.code)) return { rows: null, error: null };
    return { rows: [], error: err.message };
  }
}

/** Tablas creadas más tarde que nadie ha añadido a la copia. */
async function findForgottenTables() {
  try {
    const res = await sb('/rest/v1/', { headers: { Accept: 'application/openapi+json' } });
    if (!res.ok) return [];
    const { definitions = {} } = await res.json();
    return Object.keys(definitions).filter((t) => !BACKUP_TABLES.includes(t) && !SKIPPED_TABLES.includes(t));
  } catch {
    return [];
  }
}

async function ensurePrivateBackupBucket() {
  const check = await sb('/storage/v1/bucket/backups');
  if (check.ok) {
    const bucket = await check.json().catch(() => ({}));
    if (bucket.public) throw new Error('El bucket "backups" es público. Ponlo en privado en Supabase > Storage.');
    return;
  }

  const create = await sb('/storage/v1/bucket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'backups', name: 'backups', public: false }),
  });
  if (!create.ok) {
    const { text } = await readError(create);
    if (create.status !== 409 && !/already exists/i.test(text)) {
      throw new Error(`No se pudo crear el bucket privado "backups": ${text}`);
    }
  }
}

async function listBackups() {
  const res = await sb('/storage/v1/object/list/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix: '', limit: 1000, sortBy: { column: 'name', order: 'desc' } }),
  });
  if (!res.ok) throw new Error(`No se pudo ver la lista de copias: ${(await readError(res)).text}`);
  return (await res.json())
    .map((f) => ({ name: String(f?.name || ''), match: String(f?.name || '').match(FILE_RE) }))
    .filter((f) => f.match)
    .map(({ name, match }) => ({ name, fecha: match[1], completa: !match[2] }));
}

async function deleteBackups(names) {
  const res = await sb('/storage/v1/object/backups', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: names }),
  });
  if (!res.ok) throw new Error((await readError(res)).text);
}

/** Sube la copia y la vuelve a descargar: solo vale si lo guardado es idéntico. */
async function uploadAndVerify(fileName, payload) {
  await ensurePrivateBackupBucket();
  const gz = gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));

  const up = await sb(`/storage/v1/object/backups/${encodeURIComponent(fileName)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/gzip', 'x-upsert': 'true' },
    body: gz,
  });
  if (!up.ok) throw new Error(`No se pudo guardar la copia: ${(await readError(up)).text}`);

  const down = await sb(`/storage/v1/object/authenticated/backups/${encodeURIComponent(fileName)}`, {
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!down.ok) throw new Error(`No se pudo comprobar la copia: ${(await readError(down)).text}`);
  const saved = Buffer.from(await down.arrayBuffer());
  let text = null;
  try {
    text = saved[0] === 0x1f && saved[1] === 0x8b ? gunzipSync(saved) : saved; // puede llegar ya descomprimida
  } catch {
    // Cortada o corrupta
  }
  if (!text?.equals(gunzipSync(gz))) {
    // Fuera la dañada: con ese nombre parecería buena y el segundo intento no la repetiría
    await deleteBackups([fileName]).catch(() => {});
    throw new Error('La copia guardada no coincide con los datos: está dañada.');
  }
  return gz.length;
}

/** Borra las de más de 30 días, dejando siempre las 7 últimas completas. */
async function pruneBackups() {
  const files = await listBackups();
  const keep = new Set(files.filter((f) => f.completa).slice(0, MIN_KEPT).map((f) => f.name));
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const old = files.filter((f) => !keep.has(f.name) && Date.parse(`${f.fecha}T00:00:00Z`) < cutoff).map((f) => f.name);
  if (old.length > 0) {
    await deleteBackups(old);
  }
  return files.filter((f) => f.completa && !old.includes(f.name)).length;
}

/** Último parte con copia completa, para comparar cantidades. null si no hay (o falta el SQL 05). */
async function lastCompleteCopy() {
  const res = await sb(
    `/rest/v1/daily_reports?tenant_id=eq.${encodeURIComponent(TENANT_ID)}&copia->>completa=eq.true&select=copia&order=fecha.desc&limit=1`
  );
  if (!res.ok) return null;
  return (await res.json())[0]?.copia ?? null;
}

function findDrops(filas, previous) {
  return Object.entries(WATCHED).flatMap(([table, label]) => {
    const before = Number(previous?.filas?.[table] || 0);
    const now = filas[table] ?? 0;
    const dropped = before >= 10 ? now < before * 0.7 : before >= 2 && now === 0;
    return dropped ? [`Hay muchos menos datos de ${label} que en la copia anterior: de ${before} a ${now}`] : [];
  });
}

async function makeBackup() {
  const tables = {};
  const filas = {};
  const avisos = [];

  // Al revés que al restaurar: así cada fila copiada tiene ya copiado aquello a lo que apunta
  for (const table of [...BACKUP_TABLES].reverse()) {
    const { rows, error } = await fetchTable(table);
    if (error) avisos.push(`${table}: ${error}`);
    if (!rows) continue;
    tables[table] = rows;
    filas[table] = rows.length;
  }
  const completa = avisos.length === 0;
  const alertas = findDrops(filas, await lastCompleteCopy());
  if (!filas.perfiles || !filas.zonas) alertas.push('La copia no tiene usuarios o salones');
  const forgotten = await findForgottenTables();
  if (forgotten.length > 0) avisos.push(`Tablas nuevas que no están en la copia: ${forgotten.join(', ')}`);

  // Nunca se pisa una copia completa: si se repite el mismo día (por ejemplo, tras un borrado), va aparte con su hora
  const time = new Date().toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/\D/g, '');
  const repeated = (await listBackups().catch(() => [])).some((f) => f.fecha === todayMadrid && f.completa);
  const archivo = `el-guerra-${todayMadrid}${repeated ? `-${time}` : ''}${completa ? '' : '-incompleta'}.json.gz`;
  const hecha_en = new Date().toISOString();
  const bytes = await uploadAndVerify(archivo, {
    version: 2, tenant_id: TENANT_ID, fecha: todayMadrid, generated_at: hecha_en, completa, counts: filas, warnings: avisos, tables,
  });

  const copia = { completa, archivo, hecha_en, kb: Math.max(1, Math.round(bytes / 1024)), filas, avisos, alertas, guardadas: null };
  try {
    copia.guardadas = completa && alertas.length === 0
      ? await pruneBackups()
      : (await listBackups()).filter((f) => f.completa).length;
  } catch (err) {
    avisos.push(`No se pudieron ordenar las copias antiguas: ${err.message}`);
  }
  return { copia, tables };
}

// ==================== 2. SALUD Y CONSUMO ====================
function buildAnonymizedSnapshot(tables) {
  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const cutoff24h = nowMs - dayMs;
  const cutoff7d = nowMs - 7 * dayMs;
  const cutoff28d = nowMs - 28 * dayMs;

  // 1) App logs (últimas 24h y pendientes totales, sin emails)
  const logs = tables.app_logs || [];
  const logs24h = logs.filter((l) => Date.parse(l.created_at || '') >= cutoff24h);
  const unresolvedLogs = logs.filter((l) => !l.resuelto);
  const errors24h = logs24h.filter((l) => l.nivel === 'error').length;
  const warns24h = logs24h.filter((l) => l.nivel === 'warn').length;

  const groupedLogs = new Map();
  for (const l of unresolvedLogs) {
    const key = `${l.nivel || 'error'}|${l.origen || 'frontend'}|${l.vista || '-'}|${String(l.mensaje || '').slice(0, 140)}`;
    const prev = groupedLogs.get(key) || {
      nivel: l.nivel || 'error',
      origen: l.origen || 'frontend',
      vista: l.vista || '-',
      dispositivo: l.dispositivo || '-',
      mensaje: String(l.mensaje || '').slice(0, 140),
      veces: 0,
    };
    prev.veces += 1;
    groupedLogs.set(key, prev);
  }
  const topUnresolved = [...groupedLogs.values()]
    .sort((a, b) => b.veces - a.veces)
    .slice(0, 8);

  // 2) Reservas agregadas (sin datos personales: cero nombres, cero teléfonos)
  const reservas = tables.reservas || [];
  const reservas7d = reservas.filter((r) => {
    const t = Date.parse(`${r.fecha || ''}T12:00:00Z`);
    return Number.isFinite(t) && t >= cutoff7d && t <= nowMs + 7 * dayMs;
  });
  const activas7d = reservas7d.filter((r) => r.estado !== 'Cancelada');
  const canceladas7d = reservas7d.filter((r) => r.estado === 'Cancelada').length;
  const pax7d = activas7d.reduce((acc, r) => acc + (Number(r.personas) || 0), 0);

  // 3) Consumo real últimas 4 semanas vs ratio_por_100_pax
  const pax28d = reservas
    .filter((r) => {
      const t = Date.parse(`${r.fecha || ''}T12:00:00Z`);
      return r.estado !== 'Cancelada' && Number.isFinite(t) && t >= cutoff28d && t <= nowMs;
    })
    .reduce((acc, r) => acc + (Number(r.personas) || 0), 0);

  const productos = tables.bebidas_productos || [];
  const movimientos = tables.bebidas_movimientos || [];
  const prodById = new Map(productos.map((p) => [Number(p.id), p]));

  // Igual que en la app: lo sacado más lo que faltaba al contar. Lo tirado, los traslados
  // y las entradas no son consumo; lo que sobra al contar compensa lo que falta.
  const useByProd = new Map();
  for (const m of movimientos) {
    const ts = Date.parse(m.created_at || '');
    if (!Number.isFinite(ts) || ts < cutoff28d) continue;
    if (m.motivo !== 'salida_barra' && m.motivo !== 'cuadre_semanal') continue;
    const pid = Number(m.producto_id || 0);
    if (!prodById.has(pid)) continue;

    const use = useByProd.get(pid) || { taken: 0, missing: 0, count: 0 };
    if (m.motivo === 'salida_barra') use.taken += Math.abs(Number(m.cantidad));
    else use.missing -= Number(m.cantidad);
    use.count += 1;
    useByProd.set(pid, use);
  }

  const ratioCandidates = [];
  if (pax28d >= 50) {
    for (const [pid, stats] of useByProd.entries()) {
      if (stats.count < 3) continue;
      const prod = prodById.get(pid);
      const currentRatio = Number(prod.ratio_por_100_pax ?? 0);
      const observedRatio = Math.round(((stats.taken + Math.max(0, stats.missing)) / pax28d) * 100 * 10) / 10;
      const diff = Math.abs(observedRatio - currentRatio);
      const relDiff = currentRatio > 0 ? diff / currentRatio : 1;
      if (diff >= 0.4 && relDiff >= 0.25) {
        ratioCandidates.push({
          producto_id: pid,
          nombre: String(prod.nombre || `Producto #${pid}`),
          ratio_actual: currentRatio,
          ratio_observado: observedRatio,
          movimientos_28d: stats.count,
          pax_base_28d: pax28d,
        });
      }
    }
  }

  // 4) Alertas rápidas de bodega (lotes que caducan en <= 14 días)
  const lotes = tables.bebidas_camara_lotes || [];
  const horizon14d = nowMs + 14 * dayMs;
  const expiringLotsCount = lotes.filter((l) => {
    const qty = Number(l.cantidad);
    if (qty <= 0) return false;
    const d = Date.parse(l.caducidad || '');
    return Number.isFinite(d) && d <= horizon14d;
  }).length;

  return {
    fecha: todayMadrid,
    errores_24h: errors24h,
    avisos_24h: warns24h,
    pendientes_totales: unresolvedLogs.length,
    top_incidencias_pendientes: topUnresolved,
    operativa_ventana_14d: {
      reservas_activas: activas7d.length,
      reservas_canceladas: canceladas7d,
      comensales_activos: pax7d,
      lista_espera_total: (tables.lista_espera || []).length,
    },
    bodega: {
      productos_activos: productos.length,
      lotes_caducando_14d: expiringLotsCount,
      pax_base_28d: pax28d,
    },
    candidatos_ajuste_ratio: ratioCandidates.slice(0, 5),
  };
}

function buildRuleBasedReport(snapshot, copia) {
  const copyProblems = [...(copia.completa ? [] : ['La copia de seguridad de anoche no está completa']), ...copia.alertas];
  const caducan = snapshot.bodega.lotes_caducando_14d;
  const estado =
    copyProblems.length > 0 || snapshot.errores_24h >= 10
      ? 'critico'
      : snapshot.errores_24h > 0 || caducan > 0 || copia.avisos.length > 0
        ? 'aviso'
        : 'ok';

  const resumen = [
    copyProblems.length > 0 ? `${copyProblems.join('. ')}.` : 'Copia de seguridad hecha y comprobada.',
    snapshot.errores_24h > 0 ? `${snapshot.errores_24h} fallo(s) de la app en las últimas 24 horas.` : 'Sin fallos de la app en las últimas 24 horas.',
    caducan > 0 ? `${caducan} lote(s) de bebida caducan en 14 días.` : '',
  ].filter(Boolean).join(' ');

  const mejoras = [];
  if (snapshot.pendientes_totales > 0) {
    mejoras.push({
      titulo: 'Revisar los fallos pendientes',
      detalle: `Hay ${snapshot.pendientes_totales} sin resolver en la caja negra. Mira abajo los que más se repiten.`,
      prioridad: snapshot.errores_24h > 0 ? 'alta' : 'media',
    });
  }
  if (snapshot.bodega.lotes_caducando_14d > 0) {
    mejoras.push({
      titulo: 'Dar salida a lotes próximos a caducidad',
      detalle: `${snapshot.bodega.lotes_caducando_14d} lote(s) caducan en los próximos 14 días.`,
      prioridad: 'alta',
    });
  }
  const ajustes_ratios = snapshot.candidatos_ajuste_ratio.map((c) => ({
    producto_id: c.producto_id,
    nombre: c.nombre,
    ratio_actual: c.ratio_actual,
    ratio_sugerido: c.ratio_observado,
    motivo: `Consumo real en 28 días (${c.movimientos_28d} apuntes / ${c.pax_base_28d} pax)`,
  }));

  return { estado_salud: estado, resumen, mejoras, ajustes_ratios };
}

/** La IA solo redacta el resumen y las mejoras. El estado y los ratios salen siempre de las cuentas. */
async function generateGeminiReport(snapshot, copia) {
  const base = buildRuleBasedReport(snapshot, copia);
  if (base.estado_salud === 'critico') return base; // un problema serio se cuenta tal cual
  if (!GEMINI_API_KEY) {
    console.log('GEMINI_API_KEY no configurada; usando informe basado en reglas.');
    return base;
  }

  const prompt = [
    'Eres quien cuida de la app interna del Restaurante El Guerra (Granada). Escribes para el dueño, que no es técnico.',
    'Con el JSON anonimizado del día devuelve EXCLUSIVAMENTE un objeto JSON con esta estructura:',
    '{',
    '  "resumen": "2 o 3 frases cortas y concretas en español de España.",',
    '  "mejoras": [ { "titulo": "texto breve", "detalle": "acción concreta", "prioridad": "alta" | "media" | "baja" } ]',
    '}',
    'Reglas: máximo 4 mejoras; primero los fallos repetidos y las caducidades. Nada de palabras técnicas ni nombres de tablas.',
    'No inventes cifras ni causas. Si todo va bien, dilo y deja "mejoras" vacío.',
    '',
    'Datos del día:',
    JSON.stringify({ ...snapshot, copia_de_seguridad: 'hecha y comprobada', estado: base.estado_salud }),
  ].join('\n');

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(45_000),
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.warn(`Gemini devolvió ${res.status}: ${txt.slice(0, 200)}. Usando informe de respaldo.`);
      return base;
    }

    const data = await res.json();
    const rawText = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned);

    const resumen = String(parsed.resumen || '').trim().slice(0, 700) || base.resumen;

    const mejoras = Array.isArray(parsed.mejoras)
      ? parsed.mejoras
          .slice(0, 4)
          .filter((m) => m && (m.titulo || m.detalle))
          .map((m) => ({
            titulo: String(m.titulo || 'Mejora sugerida').slice(0, 120),
            detalle: String(m.detalle || '').slice(0, 280),
            prioridad: ['alta', 'media', 'baja'].includes(String(m.prioridad || '').toLowerCase())
              ? String(m.prioridad).toLowerCase()
              : 'media',
          }))
      : [];

    return { ...base, resumen, mejoras };
  } catch (err) {
    console.warn('Error interpretando respuesta de Gemini, usando respaldo:', err.message);
    return base;
  }
}

async function saveDailyReport(report, errors24h, copia) {
  const row = {
    tenant_id: TENANT_ID,
    fecha: todayMadrid,
    estado_salud: report.estado_salud,
    resumen: report.resumen,
    errores_dia: errors24h,
    mejoras: report.mejoras,
    ajustes_ratios: report.ajustes_ratios,
    created_at: new Date().toISOString(),
  };
  const save = (body) =>
    sb('/rest/v1/daily_reports?on_conflict=tenant_id,fecha', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(body),
    });

  let res = await save({ ...row, copia });
  if (!res.ok) {
    const { code, text } = await readError(res);
    if (code !== 'PGRST204') throw new Error(`Error guardando el parte: ${text}`);
    console.warn('Falta ejecutar sql/05_copia_y_salud.sql: el parte se guarda sin el estado de la copia.');
    res = await save(row);
    if (!res.ok) throw new Error(`Error guardando el parte: ${(await readError(res)).text}`);
  }
}

// ==================== 3. EJECUCIÓN ====================
/** El segundo intento de la noche solo trabaja si el primero no dejó copia completa y parte. */
async function alreadyDone() {
  const files = await listBackups();
  if (!files.some((f) => f.fecha === todayMadrid && f.completa)) return false;
  const res = await sb(`/rest/v1/daily_reports?tenant_id=eq.${encodeURIComponent(TENANT_ID)}&fecha=eq.${todayMadrid}&select=id`);
  return res.ok && (await res.json()).length > 0;
}

async function main() {
  console.log(`=== Vigía nocturno El Guerra · ${todayMadrid} ===`);
  if (process.env.GITHUB_EVENT_NAME === 'schedule' && (await alreadyDone().catch(() => false))) {
    console.log('La copia de hoy ya está hecha.');
    return;
  }

  const { copia, tables } = await makeBackup();
  console.log(copia.completa ? 'Copia completa, guardada y comprobada.' : `COPIA INCOMPLETA:\n- ${copia.avisos.join('\n- ')}`);

  const snapshot = buildAnonymizedSnapshot(tables);
  const report = await generateGeminiReport(snapshot, copia);
  await saveDailyReport(report, snapshot.errores_24h, copia);
  console.log(`Parte diario guardado · Estado: ${report.estado_salud}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Vigía nocturno · ${todayMadrid}\n\n- **Copia:** ${copia.completa ? 'completa y comprobada' : 'INCOMPLETA'}\n- **Estado:** ${report.estado_salud}\n`,
      'utf8'
    );
  }
  // En rojo en GitHub, para que también avise por correo
  if (!copia.completa || copia.alertas.length > 0) process.exitCode = 1;
}

main().catch(async (err) => {
  console.error('Fallo en vigía nocturno:', err.message);
  process.exitCode = 1;
  // Si la base de datos responde, que se vea en la app
  const motivo = String(err.message || 'Error desconocido').slice(0, 200);
  await saveDailyReport(
    {
      estado_salud: 'critico',
      resumen: 'La copia de seguridad de anoche ha fallado.',
      mejoras: [{ titulo: 'Repetir la copia de seguridad', detalle: motivo, prioridad: 'alta' }],
      ajustes_ratios: [],
    },
    0,
    { completa: false, hecha_en: new Date().toISOString(), filas: {}, avisos: [motivo], alertas: [] }
  ).catch((e) => console.error('Tampoco se pudo guardar el aviso:', e.message));
});
