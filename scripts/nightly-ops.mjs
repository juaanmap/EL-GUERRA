// scripts/nightly-ops.mjs
// Vigía nocturno de El Guerra:
// 1) Copia de seguridad comprimida (.json.gz) en bucket privado "backups" de Supabase Storage (RGPD-safe, retención 30 días)
// 2) Análisis de salud técnica (app_logs), operativa y consumo real vs ratios por 100 pax
// 3) Parte diario con Gemini guardado en public.daily_reports (visible en Superadmin)

import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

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
const TENANT_ID = (process.env.TENANT_ID || readConfigFallback('TENANT_ID')).trim();
const RETENTION_DAYS = 30;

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

const BACKUP_TABLES = [
  'zonas',
  'cierres_zona',
  'clientes',
  'reservas',
  'lista_espera',
  'bebidas_productos',
  'bebidas_camara_lotes',
  'bebidas_frigo_stock',
  'bebidas_pedidos',
  'bebidas_movimientos',
  'eventos_semana',
  'app_logs',
  'daily_reports',
  'audit_logs',
];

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

async function fetchTableRows(table) {
  const rows = [];
  const pageSize = 1000;
  const maxRows = 10000;

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?tenant_id=eq.${encodeURIComponent(TENANT_ID)}&select=*`;
    const res = await fetch(url, {
      headers: sbHeaders({
        Range: `${offset}-${offset + pageSize - 1}`,
        'Range-Unit': 'items',
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, rows, error: `${res.status} ${txt.slice(0, 160)}` };
    }

    const chunk = await res.json();
    if (!Array.isArray(chunk)) break;
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
  }

  return { ok: true, rows, error: null };
}

async function ensurePrivateBackupBucket() {
  const check = await fetch(`${SUPABASE_URL}/storage/v1/bucket/backups`, {
    headers: sbHeaders(),
  });
  if (check.ok) return;

  const create = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: 'POST',
    headers: sbHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      id: 'backups',
      name: 'backups',
      public: false,
    }),
  });

  if (!create.ok) {
    const txt = await create.text().catch(() => '');
    // Si ya existía por carrera, ignoramos 409
    if (create.status !== 409 && !/already exists/i.test(txt)) {
      throw new Error(`No se pudo crear el bucket privado "backups": ${create.status} ${txt}`);
    }
  }
}

async function uploadBackupAndPrune(backupPayload) {
  await ensurePrivateBackupBucket();

  const fileName = `el-guerra-${todayMadrid}.json.gz`;
  const gzBuffer = gzipSync(Buffer.from(JSON.stringify(backupPayload), 'utf8'));

  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/backups/${encodeURIComponent(fileName)}`, {
    method: 'POST',
    headers: sbHeaders({
      'Content-Type': 'application/gzip',
      'x-upsert': 'true',
    }),
    body: gzBuffer,
  });

  if (!up.ok) {
    const txt = await up.text().catch(() => '');
    throw new Error(`Error subiendo backup a Storage: ${up.status} ${txt}`);
  }

  // Limpieza automática de copias con más de RETENTION_DAYS días
  let deletedOld = 0;
  try {
    const listRes = await fetch(`${SUPABASE_URL}/storage/v1/object/list/backups`, {
      method: 'POST',
      headers: sbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix: '', limit: 200, sortBy: { column: 'name', order: 'desc' } }),
    });

    if (listRes.ok) {
      const files = await listRes.json();
      const cutoffMs = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
      const toDelete = [];

      for (const f of Array.isArray(files) ? files : []) {
        const m = String(f?.name || '').match(/^el-guerra-(\d{4}-\d{2}-\d{2})\.json\.gz$/);
        if (!m) continue;
        const fileTime = Date.parse(`${m[1]}T00:00:00Z`);
        if (Number.isFinite(fileTime) && fileTime < cutoffMs) {
          toDelete.push(f.name);
        }
      }

      if (toDelete.length > 0) {
        const delRes = await fetch(`${SUPABASE_URL}/storage/v1/object/backups`, {
          method: 'DELETE',
          headers: sbHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ prefixes: toDelete }),
        });
        if (delRes.ok) deletedOld = toDelete.length;
      }
    }
  } catch (err) {
    console.warn('Aviso al purgar backups antiguos:', err.message);
  }

  return { fileName, bytesGz: gzBuffer.length, deletedOld };
}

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

  const outflowByProd = new Map();
  for (const m of movimientos) {
    const ts = Date.parse(m.created_at || m.fecha || '');
    if (!Number.isFinite(ts) || ts < cutoff28d) continue;
    const tipo = String(m.tipo || m.accion || '').toLowerCase();
    const rawQty = Number(m.cantidad ?? m.cajas ?? m.delta ?? 0);
    const isOutflow =
      /salida|consumo|repos|baja|merma|venta/.test(tipo) || rawQty < 0;
    if (!isOutflow) continue;

    const pid = Number(m.producto_id || 0);
    if (!pid || !prodById.has(pid)) continue;
    const qty = Math.abs(rawQty);
    if (!Number.isFinite(qty) || qty <= 0) continue;

    const prev = outflowByProd.get(pid) || { total: 0, count: 0 };
    prev.total += qty;
    prev.count += 1;
    outflowByProd.set(pid, prev);
  }

  const ratioCandidates = [];
  if (pax28d >= 50) {
    for (const [pid, stats] of outflowByProd.entries()) {
      if (stats.count < 3) continue;
      const prod = prodById.get(pid);
      const currentRatio = Number(prod.ratio_por_100_pax ?? 0);
      const observedRatio = Math.round((stats.total / pax28d) * 100 * 10) / 10;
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
    const qty = Number(l.cantidad ?? l.cajas ?? 1);
    if (qty <= 0) return false;
    const d = Date.parse(l.fecha_caducidad || l.caducidad || '');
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

function buildRuleBasedReport(snapshot, backupInfo) {
  const estado =
    snapshot.errores_24h >= 3
      ? 'critico'
      : snapshot.errores_24h > 0 || snapshot.bodega.lotes_caducando_14d > 0
        ? 'aviso'
        : 'ok';

  const resumen =
    estado === 'ok'
      ? `Sistema estable hoy (${snapshot.fecha}): 0 errores técnicos en las últimas 24 h, ${snapshot.operativa_ventana_14d.reservas_activas} reservas activas en la ventana actual y copia privada guardada (${Math.round(backupInfo.bytesGz / 1024)} KB).`
      : `Revisión recomendada (${snapshot.fecha}): ${snapshot.errores_24h} error(es) y ${snapshot.avisos_24h} aviso(s) en 24 h (${snapshot.pendientes_totales} pendientes en caja negra) y ${snapshot.bodega.lotes_caducando_14d} lote(s) próximos a caducar. Backup privado completado.`;

  const mejoras = [];
  if (snapshot.pendientes_totales > 0) {
    mejoras.push({
      titulo: 'Revisar registros pendientes en caja negra',
      detalle: `Hay ${snapshot.pendientes_totales} incidencia(s) sin marcar como resueltas. Revisa el origen principal abajo y ciérralas tras validar.`,
      prioridad: snapshot.errores_24h > 0 ? 'alta' : 'media',
    });
  }
  if (snapshot.bodega.lotes_caducando_14d > 0) {
    mejoras.push({
      titulo: 'Dar salida a lotes próximos a caducidad',
      detalle: `Se detectan ${snapshot.bodega.lotes_caducando_14d} lote(s) en cámara con caducidad en los próximos 14 días.`,
      prioridad: 'alta',
    });
  }
  if (mejoras.length === 0) {
    mejoras.push({
      titulo: 'Todo al día',
      detalle: 'No se detectan fallos técnicos ni alertas urgentes. Cuando acumules más movimientos de bebidas, aparecerán aquí ajustes automáticos de consumo.',
      prioridad: 'baja',
    });
  }

  const ajustes_ratios = snapshot.candidatos_ajuste_ratio.map((c) => ({
    producto_id: c.producto_id,
    nombre: c.nombre,
    ratio_actual: c.ratio_actual,
    ratio_sugerido: c.ratio_observado,
    motivo: `Consumo real en 28 días (${c.movimientos_28d} salidas / ${c.pax_base_28d} pax)`,
  }));

  return { estado_salud: estado, resumen, mejoras, ajustes_ratios };
}

async function generateGeminiReport(snapshot, backupInfo) {
  if (!GEMINI_API_KEY) {
    console.log('GEMINI_API_KEY no configurada; usando informe basado en reglas.');
    return buildRuleBasedReport(snapshot, backupInfo);
  }

  const prompt = [
    'Eres el ingeniero de fiabilidad y analista operativo de la app interna del Restaurante El Guerra (Granada).',
    'Analiza el JSON anonimizado del día y devuelve EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta:',
    '{',
    '  "estado_salud": "ok" | "aviso" | "critico",',
    '  "resumen": "2 o 3 frases directas y concretas en español de España resumiendo salud técnica, operativa y backup.",',
    '  "mejoras": [ { "titulo": "texto breve", "detalle": "acción concreta", "prioridad": "alta" | "media" | "baja" } ],',
    '  "ajustes_ratios": [ { "producto_id": 0, "nombre": "...", "ratio_actual": 0, "ratio_sugerido": 0, "motivo": "explicación breve" } ]',
    '}',
    'Reglas estrictas:',
    '- Máximo 4 elementos en "mejoras". Prioriza fallos repetidos en app_logs, caducidades próximas o mejoras prácticas de sala/bodega.',
    '- En "ajustes_ratios", SOLO puedes incluir productos presentes en "candidatos_ajuste_ratio". Si "candidatos_ajuste_ratio" está vacío, devuelve "ajustes_ratios": []. Nunca inventes IDs ni cifras.',
    '- Criterio de estado_salud: "critico" si hay >=3 errores reales en 24h; "aviso" si hay 1-2 errores o alertas de caducidad; "ok" si todo está limpio.',
    '',
    'Datos del día:',
    JSON.stringify(snapshot),
  ].join('\n');

  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      {
        method: 'POST',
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
      return buildRuleBasedReport(snapshot, backupInfo);
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned);

    const validHealth = ['ok', 'aviso', 'critico'].includes(parsed.estado_salud)
      ? parsed.estado_salud
      : snapshot.errores_24h >= 3
        ? 'critico'
        : snapshot.errores_24h > 0
          ? 'aviso'
          : 'ok';

    const resumen = String(parsed.resumen || '').trim().slice(0, 700) ||
      buildRuleBasedReport(snapshot, backupInfo).resumen;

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

    const allowedIds = new Set(snapshot.candidatos_ajuste_ratio.map((c) => c.producto_id));
    const ajustes_ratios = Array.isArray(parsed.ajustes_ratios)
      ? parsed.ajustes_ratios
          .filter((a) => a && allowedIds.has(Number(a.producto_id)) && Number.isFinite(Number(a.ratio_sugerido)))
          .slice(0, 5)
          .map((a) => ({
            producto_id: Number(a.producto_id),
            nombre: String(a.nombre || '').slice(0, 100),
            ratio_actual: Number(a.ratio_actual || 0),
            ratio_sugerido: Math.max(0, Math.round(Number(a.ratio_sugerido) * 10) / 10),
            motivo: String(a.motivo || '').slice(0, 160),
          }))
      : [];

    return { estado_salud: validHealth, resumen, mejoras, ajustes_ratios };
  } catch (err) {
    console.warn('Error interpretando respuesta de Gemini, usando respaldo:', err.message);
    return buildRuleBasedReport(snapshot, backupInfo);
  }
}

async function saveDailyReport(report, errors24h) {
  const url = `${SUPABASE_URL}/rest/v1/daily_reports?on_conflict=tenant_id,fecha`;
  const res = await fetch(url, {
    method: 'POST',
    headers: sbHeaders({
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }),
    body: JSON.stringify({
      tenant_id: TENANT_ID,
      fecha: todayMadrid,
      estado_salud: report.estado_salud,
      resumen: report.resumen,
      errores_dia: errors24h,
      mejoras: report.mejoras,
      ajustes_ratios: report.ajustes_ratios,
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Error guardando daily_reports: ${res.status} ${txt}`);
  }
}

async function main() {
  console.log(`=== Vigía nocturno El Guerra · ${todayMadrid} (tenant: ${TENANT_ID}) ===`);

  // 1. Descargar todas las tablas críticas para el backup
  const tables = {};
  const counts = {};
  const warnings = [];

  for (const table of BACKUP_TABLES) {
    const res = await fetchTableRows(table);
    tables[table] = res.rows;
    counts[table] = res.rows.length;
    if (!res.ok) {
      warnings.push(`${table}: ${res.error}`);
      console.warn(`[Aviso tabla ${table}] ${res.error}`);
    }
  }

  const backupPayload = {
    version: 1,
    tenant_id: TENANT_ID,
    fecha: todayMadrid,
    generated_at: new Date().toISOString(),
    counts,
    warnings,
    tables,
  };

  // 2. Subir backup comprimido al bucket privado de Supabase Storage
  const backupInfo = await uploadBackupAndPrune(backupPayload);
  console.log(
    `Backup privado OK: backups/${backupInfo.fileName} (${Math.round(backupInfo.bytesGz / 1024)} KB, purgados: ${backupInfo.deletedOld})`
  );

  // 3. Construir resumen anonimizado y generar parte diario
  const snapshot = buildAnonymizedSnapshot(tables);
  const report = await generateGeminiReport(snapshot, backupInfo);

  // 4. Guardar parte diario en public.daily_reports
  await saveDailyReport(report, snapshot.errores_24h);
  console.log(`Parte diario guardado OK · Estado: ${report.estado_salud} · Errores 24h: ${snapshot.errores_24h}`);

  // 5. Escribir resumen limpio en la pestaña Actions de GitHub (sin datos personales)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const md = [
      `## Vigía nocturno El Guerra · ${todayMadrid}`,
      '',
      `- **Estado de salud:** \`${report.estado_salud.toUpperCase()}\``,
      `- **Backup privado:** \`backups/${backupInfo.fileName}\` (${(backupInfo.bytesGz / 1024).toFixed(1)} KB comprimido · ${backupInfo.deletedOld} copias antiguas purgadas)`,
      `- **Errores técnicos (24h):** ${snapshot.errores_24h} (${snapshot.pendientes_totales} pendientes en caja negra)`,
      `- **Mejoras propuestas:** ${report.mejoras.length} · **Ajustes de ratio:** ${report.ajustes_ratios.length}`,
      '',
      `> ${report.resumen}`,
      '',
    ].join('\n');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, md, 'utf8');
  }
}

main().catch((err) => {
  console.error('Fallo en vigía nocturno:', err);
  process.exit(1);
});
