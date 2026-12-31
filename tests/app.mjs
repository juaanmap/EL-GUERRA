// Abre la app ya construida en un navegador, con un Supabase de mentira, y hace un servicio completo.
// Antes: npm run build. Navegador: CHROME_PATH, o el Chrome instalado.
import axe from 'axe-core';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

process.env.TZ = 'Europe/Madrid'; // el mismo día que el navegador
const TENANT = 'el-guerra-granada';
const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-CA');
};
const NAME = 'Ángel <img src=x onerror="window.__xss=1">';

function makeDB(rol) {
  const base = { fecha: day(), turno: 'Mediodía', zona: 'La Casona', telefono: '611222333', notas: '' };
  return {
    perfiles: [{ id: 'u1', email: 'jefe@x.es', rol, tenant_id: TENANT, debe_cambiar_password: false }],
    zonas: ['La Casona', 'Terraza'].map((nombre, i) => ({ id: i + 1, nombre, ambiente: i ? 'Exterior' : 'Interior', aforo_orientativo: 60, activa: true })),
    clientes: [{ id: 1, telefono: '611222333', nombre: NAME, visitas: 3, zona_favorita: 'La Casona', notas: 'Celíaco' }],
    reservas: [
      { ...base, id: 1, hora: '14:30', nombre: NAME, estado: 'Confirmada', personas: 4, origen: 'WhatsApp', confirmada_wa: true },
      { ...base, id: 2, hora: '15:00', nombre: 'Peña con un nombre larguísimo de verdad', estado: 'Pendiente grupo', personas: 16, origen: 'Teléfono' },
      ...[['Rocío <b>', 6, 'Terraza'], ['Boda civil', 50, 'Terraza'], ['Dentro', 12, 'La Casona']].map(([nombre, personas, zona], i) => ({ ...base, id: 31 + i, fecha: day(5), hora: '14:30', nombre, personas, zona, estado: 'Confirmada', origen: 'Teléfono' })),
    ],
    temporadas: [],
    cierres_zona: [],
    reservas_impresas: [{ reserva_id: 9, fecha: day(), turno: 'Mediodía', tipo: 'papel', huella: 'x', impresa_en: new Date().toISOString(), reservas: { ...base, id: 9, hora: '14:00', nombre: 'Se <b>fue</b>', estado: 'Cancelada', personas: 5 } }],
    reservas_avisos: [{ id: 3, tipo: 'cancelada', detalle: '', created_at: new Date().toISOString(), reservas: { ...base, hora: '14:00', nombre: 'Se <b>fue</b>', personas: 5 } }],
    asistente_pendientes: [{ id: 4, tipo: 'pregunta', texto: '¿Ponen el fútbol? <b>', telefono: '', veces: 3, ultima: new Date().toISOString() }, { id: 5, tipo: 'sin_atender', texto: 'Token', telefono: '34600111222', veces: 1, ultima: new Date().toISOString() }],
    avisos_equipo: [{ id: 8, texto: 'No guarda <b>', vista: 'stock', dispositivo: 'Movil', autor: 'ana@x.es', ocurrido_en: new Date().toISOString() }],
    app_logs: [['Error 500 <b>', 'ana@x.es'], ['De otra persona', 'luis@x.es']].map(([mensaje, usuario_email], i) => ({ id: i + 1, nivel: 'error', origen: 'x', mensaje, usuario_email, resuelto: false, vista: 'stock', dispositivo: 'Movil', created_at: new Date().toISOString() })),
    asistente_respuestas: [{ id: 1, tema: 'Mascotas <b>', respuesta: 'Sí, en la terraza' }],
    dias_especiales: [{ id: 1, fecha: day(3), nombre: 'Fiesta <b>local</b>', mediodia: false, noche: true, mediodia_desde: '13:30:00', mediodia_hasta: '16:00:00', noche_desde: '19:30:00', noche_hasta: '22:00:00' }],
    lista_espera: [{ ...base, id: 1, hora: '14:00', nombre: 'Lola', personas: 2 }],
    bebidas_productos: [{ id: 1, nombre: 'Alhambra Especial', familia: 'Cervezas', unidad: 'cajas', activo: true, stock_minimo_camara: 4, ratio_por_100_pax: 3, proveedor_id: 1, dibujo: null }, { id: 2, nombre: 'Ginebra <b>', familia: 'Destilados', unidad: 'botellas', activo: true, stock_minimo_camara: 2, ratio_por_100_pax: 0, proveedor_id: 1, dibujo: null }],
    notas_relevo: [1, 2].map((id) => ({ id, fecha: day(0), turno: 'Mediodía', texto: id === 1 ? 'Falta pan <b>' : 'Grupo del sábado', autor: 'ana@x.es', visto_por: null, visto_en: null, created_at: `${day(0)}T10:00:00Z` })),
    bebidas_ubicaciones: [['Cámara', 'camara'], ['Patio', 'patio'], ['Frigo Barra', 'frigo'], ['Enfermería', 'patio']].map(([nombre, tipo], i) => ({ id: i + 1, nombre, tipo, activa: true, orden: i })),
    bebidas_camara_lotes: [{ id: 1, producto_id: 1, ubicacion_id: 1, cantidad: 6, caducidad: day(20), prioridad_barra: false }, { id: 2, producto_id: 2, ubicacion_id: 4, cantidad: 3, caducidad: '2099-12-31', prioridad_barra: false }],
    bebidas_operaciones: [[1, 1, 14, 40, 40], [1, 1, 7, 20, -20], [1, 1, 0, 0, -20], [2, 4, 14, 3, 3]].map(([producto_id, ubicacion_id, ago, actual, diferencia], i) => ({ id: i + 1, respuesta: { ok: true, producto_id, ubicacion_id, actual, diferencia, hecho_en: new Date(Date.now() - ago * 864e5 - 60_000).toISOString() } })),
    bebidas_proveedores: [{ id: 1, nombre: 'Dist. Granada', telefono_wa: '34600111222', dias_reparto: 'Lunes', activo: true }],
    daily_reports: [{ id: 1, fecha: day(), estado_salud: 'ok', resumen: 'Todo bien.', errores_dia: 0, mejoras: [], ajustes_ratios: [], created_at: new Date().toISOString() }],
  };
}

async function openApp(browser, { rol, width }) {
  const context = await browser.newContext({ viewport: { width, height: 850 }, serviceWorkers: 'block', timezoneId: 'Europe/Madrid', locale: 'es-ES' });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  const calls = [];
  const ai = { noCredit: false, asked: 0 };
  const db = makeDB(rol);
  page.on('pageerror', (e) => errors.push(e.message));

  await page.routeWebSocket(/.*/, () => {}); // el tiempo real tampoco sale a la red
  await page.route((url) => url.hostname !== 'localhost', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    const json = (body, status = 200) => route.fulfill({ status, headers: { ...headers, 'content-range': '0-0/1' }, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    if (url.pathname.includes('/auth/v1/')) {
      const user = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'jefe@x.es' };
      if (!url.pathname.endsWith('/token')) return json(user);
      const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return json({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', exp, role: 'authenticated' })}.x`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user });
    }
    if (url.pathname.endsWith('/functions/v1/avisos')) {
      calls.push({ name: 'avisos', method: 'POST', body: req.postDataJSON() });
      return json({ ok: true, enviados: 1 });
    }
    if (url.pathname.endsWith('/functions/v1/equipo')) {
      calls.push({ name: 'equipo', method: 'POST', body: req.postDataJSON() });
      return json({ ok: true, clave: 'abcd-efgh-jkmn' });
    }
    if (url.pathname.endsWith('/functions/v1/whatsapp')) {
      const body = req.postDataJSON();
      if (body.accion !== 'examen') return json({ ok: true, texto: '', botones: [], reaccion: true, paso: 'INICIO', memoria: {}, leido: null, con: '' });
      if (ai.noCredit) { ai.asked++; return json({ ok: true, fallo: 'error 402', ms: 5 }); }
      if (body.ia === 'luna' && /alhambra/.test(body.texto)) return json({ ok: true, fallo: 'error <b>503', ms: 5 });
      return json({ ok: true, ms: 900, entrada: 1500, salida: 90, leido: { intencion: 'reservar', fecha: '', turno: '', hora: '', personas: 0, nombre: '<b>Eva', ambiente: '', alergias: '', celebracion: '', notas: '', respuesta: '', reserva_fecha: '', temas: [] } });
    }
    if (url.pathname.endsWith('/functions/v1/tiempo')) {
      calls.push({ name: 'tiempo', method: 'POST', body: req.postDataJSON() });
      const skies = ['Cubierto con lluvia', 'Despejado', 'Intervalos nubosos', 'Nuboso con tormenta', 'Niebla', 'Cubierto con nieve', '<b>Raro</b>'];
      return json({ ok: true, municipio: 'HuÃ©tor Vega', via: 'api', consultado: new Date().toISOString(), dias: skies.map((cielo, i) => ({ fecha: day(i), cielo, lluvia: i === 5 ? 90 : i ? i * 5 : 80, mediodia: i ? null : 80, noche: i ? null : 15, max: 14 + i, min: i - 2 })) });
    }
    const [, rpc, name] = url.pathname.match(/\/rest\/v1\/(rpc\/)?(\w+)/) || [];
    if (!name) return route.abort();
    if (req.method() !== 'GET' && req.method() !== 'HEAD') calls.push({ name, method: req.method(), body: req.postDataJSON() });
    if (name === 'get_prevision_semanal') return json({ total_pax: 100, dias: [], grupos_destacados: [] });
    if (name === 'crear_reserva_con_cliente') return json(77);
    if (rpc) return json({ ok: true });
    const phone = url.searchParams.get('telefono')?.replace('eq.', '');
    if (name === 'cierres_zona' && req.method() !== 'GET') { // con memoria: lo cerrado sigue cerrado al volver a cargar
      const value = (key, op) => url.searchParams.get(key)?.replace(op, '');
      const zones = url.searchParams.get('zona_nombre') || '';
      const has = (r, row) => r.fecha === row.fecha && r.zona_nombre === row.zona_nombre;
      const rows = req.method() === 'POST' ? [].concat(req.postDataJSON()) : [];
      const keep = (req.headers().prefer || '').includes('ignore-duplicates');
      const fresh = keep ? rows.filter((row) => !db.cierres_zona.some((r) => has(r, row))) : rows;
      if (req.method() === 'DELETE') {
        const [from, to] = url.searchParams.getAll('fecha').length > 1 ? url.searchParams.getAll('fecha').map((v) => v.slice(4)) : [value('fecha', 'eq.'), value('fecha', 'eq.')];
        db.cierres_zona = db.cierres_zona.filter((r) => !(r.fecha >= from && r.fecha <= to && zones.includes(r.zona_nombre)));
      } else db.cierres_zona = [...db.cierres_zona.filter((r) => !fresh.some((row) => has(r, row))), ...fresh];
      return json(fresh);
    }
    const date = ['reservas', 'cierres_zona'].includes(name) ? url.searchParams.get('fecha') || '' : '';
    if (date === `eq.${day(4)}`) await new Promise((done) => setTimeout(done, 1000)); // un día que contesta tarde
    const onDate = (r) => !/^(eq|in)\./.test(date) || date.includes(r.fecha);
    return req.method() === 'GET' ? json((db[name] || []).filter((r) => onDate(r) && (!phone || r.telefono === phone))) : json([].concat(req.postDataJSON()).map((row, i) => ({ id: 77 + calls.length * 100 + i })));
  });

  await page.goto(`http://localhost:${PORT}/EL-GUERRA/`, { waitUntil: 'domcontentloaded' });
  await page.fill('#login-email', 'jefe@x.es');
  await page.fill('#login-password', 'una-clave');
  await page.click('#login-btn');
  await page.waitForSelector('#auth-screen', { state: 'hidden' });
  const call = async (name, test = () => true) => {
    for (let i = 0; i < 100; i++) {
      const found = calls.find((c) => c.name === name && test(c.body));
      if (found) return found.body;
      await page.waitForTimeout(50);
    }
    throw new Error(`No se ha enviado ${name}`);
  };
  const tab = (name) => page.click(`${width < 768 ? '#mobile-tab-' : '#tab-'}${name}`);
  return { page, errors, call, tab, context, ai };
}

/** Letra que se lee (contraste) y campos con nombre, en cada pestaña, de día y de noche. */
async function checkReadable(page, tab, where) {
  await page.evaluate(axe.source);
  const found = [];
  for (const theme of ['día', 'noche']) {
    for (const name of ['servicio', 'stock', 'crm', 'admin']) {
      await tab(name);
      await page.waitForTimeout(300); // los colores cambian con una transición
      found.push(...await page.evaluate(async ([t, n]) => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'], resultTypes: ['violations'] }))
        .violations.flatMap((v) => v.nodes.map((x) => `${n}, ${t}: ${v.id} en ${x.html.slice(0, 140)}`)), [theme, name]));
    }
    await page.click('#btn-header-theme');
  }
  assert.deepEqual(found, [], `accesibilidad, ${where}`);
}

async function checkFits(page, where) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(width <= 0, `${where}: sobran ${width}px a lo ancho`);
}

async function boss(browser, width) {
  const { page, errors, call, tab, context, ai } = await openApp(browser, { rol: 'superadmin', width });
  // Mediodía de hoy, para que la prueba valga a cualquier hora
  await page.click('#btn-mediodia');
  const list = page.locator(width < 768 ? '#bookings-mobile-list' : '#bookings-tbody');
  await list.getByText('Peña con un nombre').waitFor();

  // El día y el tiempo, y los 7 días al pulsar
  const weather = page.locator('[data-weather-open]').filter({ visible: true });
  await weather.getByText('Lluvia 80 %').waitFor();
  assert.match(await weather.textContent(), /14°[\s\S]*-2°/);
  await weather.click();
  assert.equal(await page.locator('#weather-days li').count(), 7);
  await page.locator('#weather-days').getByText('<b>Raro</b>').waitFor();
  await page.locator('#weather-via').getByText('Conectado a la API de AEMET').waitFor();
  await page.locator('#weather-place').getByText('Huétor Vega').waitFor();
  await page.click('#weather-refresh');
  await call('tiempo', (b) => b.forzar === true);
  await checkFits(page, `el tiempo, ${width}px`);
  await page.click('[data-close-modal="weather"]');

  // El tiempo acompaña a la fecha elegida
  await page.fill('#service-date', day(5));
  await weather.getByText('Lluvia 90 %').waitFor();
  await page.fill('#service-date', day(18));
  await weather.getByText('Previsión no disponible').waitFor();
  await checkFits(page, `sin previsión, ${width}px`);
  await page.fill('#service-date', day());
  await weather.getByText('Lluvia 80 %').waitFor();
  await page.click('#btn-mediodia');

  // Con las flechas, y deprisa: solo se ven las reservas del último día aunque uno anterior conteste más tarde
  for (let i = 0; i < 5; i++) await page.click('[data-day-step="1"]');
  assert.equal(await page.inputValue('#service-date'), day(5));
  await page.click('#btn-mediodia');
  await list.getByText('Boda civil').waitFor();
  await page.click('[data-day-step="-1"]');
  await page.waitForTimeout(400); // ya se ha pedido ese día, que tarda, y se cambia de nuevo
  for (let i = 0; i < 4; i++) await page.click('[data-day-step="-1"]');
  await page.click('#btn-mediodia');
  await list.getByText('Peña con un nombre').waitFor();
  await page.waitForTimeout(900);
  assert.equal(await list.getByText('Peña con un nombre').count(), 1, 'se han pintado las reservas de otro día');
  await page.click('[data-day-step="-1"]');
  assert.equal(await weather.getByText('Previsión no disponible').count(), 0);
  await page.click('[data-day-step="1"]');
  await page.click('#btn-mediodia');

  // Exterior: con 90 % de lluvia ya se ha cerrado solo, y Dirección puede abrirlo confirmando
  await call('cierres_zona', (b) => b?.some?.((r) => r.fecha === day(5) && r.cerrada));
  const ask = async (text, accept, action) => {
    page.once('dialog', (d) => { assert.match(d.message(), text); return accept ? d.accept() : d.dismiss(); });
    await action();
  };
  const outdoor = page.locator('#btn-lluvia');
  await page.fill('#service-date', day(5));
  await page.locator('#exterior-note').getByText('Dan un 90 % de lluvia').waitFor();
  await outdoor.getByText('Abrir exterior').waitFor();
  await ask(/90 %.*de todas formas/, true, () => outdoor.click());
  await call('cierres_zona', (b) => b?.[0]?.fecha === day(5) && b[0].cerrada === false);
  await page.locator('#exterior-note').getByText('Abierto aunque dan un 90 %').waitFor();
  if (width < 768) await page.click('#zones-card > summary'); // en el móvil van plegados
  assert.equal(await page.locator('#zone-mini').isVisible(), false, 'los salones salen dos veces con la tarjeta abierta');
  // Con 10 % pregunta al abrir; el botón del salón sigue la misma regla
  await page.fill('#service-date', day(2));
  await outdoor.getByText('Cerrar exterior').waitFor();
  await outdoor.click();
  await outdoor.getByText('Abrir exterior').waitFor();
  await ask(/Dan un 10 % de lluvia/, false, () => page.click('[data-toggle-zone="Terraza"]'));
  await outdoor.getByText('Abrir exterior').waitFor();
  await ask(/Dan un 10 % de lluvia/, true, () => page.click('[data-toggle-zone="Terraza"]'));
  await outdoor.getByText('Cerrar exterior').waitFor();
  await page.fill('#service-date', day());
  await page.click('#btn-mediodia');

  // Dentro de 5 días llueve y hay 56 fuera, con 48 sitios dentro: la boda no cabe
  await page.locator('#rain-card').getByText('56 personas fuera').waitFor();
  await page.locator('#rain-card').getByText('Sin sitio dentro para 50').waitFor();
  await page.click('[data-rain-open]');
  await page.locator('#rain-body').getByText('Rocío <b>').waitFor();
  await checkFits(page, `aviso de lluvia, ${width}px`);
  assert.equal(await page.locator('[data-rain-move="32"]').isDisabled(), true, 'sin salón elegido no se mueve');
  await page.click('[data-rain-move="31"]');
  assert.deepEqual(await call('reservas', (b) => b.zona), { zona: 'La Casona', notas: 'Reubicado lluvia' });
  await page.selectOption('[data-rain-target="32"]', 'La Casona');
  await page.locator('[data-rain-action="all"]').click(); // pide confirmar: todavía no mueve nada
  await page.locator('#rain-footer').getByText('Confirmar: pasar 2 reservas dentro').waitFor();
  await page.click('[data-rain-action="hide"]');
  await page.locator('#rain-card').waitFor({ state: 'hidden' });
  await page.locator('#rain-modal').waitFor({ state: 'hidden' });

  // Avisos de WhatsApp: siguen hasta pulsar Visto
  await page.locator('#booking-alerts').getByText('Cancelada por WhatsApp: Se <b>fue</b>, 5 personas').waitFor();
  await page.click('[data-notice-action="seen"]');
  assert.ok((await call('reservas_avisos')).visto_en);
  await page.locator('#booking-alerts').waitFor({ state: 'hidden' });

  // Imprimir: cada papel sale una vez, y el listado va aparte
  await page.evaluate(() => { window.__prints = 0; window.print = () => { window.__prints++; window.dispatchEvent(new Event('afterprint')); }; });
  await page.locator('#print-note').getByText('2 reservas nuevas · 1 cancelada o cambiada').waitFor(); // se ve sin abrirlo
  await page.click('#print-card summary');
  await page.locator('#print-count-changes').getByText('1', { exact: true }).waitFor();
  assert.equal(await page.locator('#print-count-new').textContent(), '2');
  await page.click('#btn-print-changes');
  await page.waitForFunction(() => window.__prints === 1);
  assert.match(await page.locator('#ticket-sheet').textContent(), /Cancelada[\s\S]*Se <b>fue<\/b>/);
  assert.deepEqual((await call('reservas_impresas')).map((r) => [r.reserva_id, r.tipo, r.huella]), [[9, 'papel', 'baja']]);
  await page.click('#btn-print-new');
  await page.waitForFunction(() => window.__prints === 2);
  assert.equal((await call('reservas_impresas', (b) => b.length === 2)).length, 2);
  assert.equal(await page.locator('#btn-print-new').isDisabled(), true, 'lo ya impreso no vuelve a salir');
  await page.click('#btn-print-list');
  await page.waitForFunction(() => window.__prints === 3);
  await call('reservas_impresas', (b) => b.length === 2 && b[0].tipo === 'lista');
  // En papel no va ningún teléfono; en la app, sí
  const paper = await page.locator('#print-sheet').textContent() + await page.locator('#ticket-sheet').textContent();
  assert.match(paper, /Peña con un nombre/);
  assert.doesNotMatch(paper, /Teléfono|\d{9}/, 'el papel lleva un teléfono');
  assert.match(await list.textContent(), /\d{9}/, 'en la app sí se ve el teléfono');

  // El formulario está plegado hasta que hace falta
  assert.equal(await page.locator('#f-phone').isVisible(), false);
  await page.click('#new-booking > summary');
  await checkFits(page, `nueva reserva, ${width}px`);
  await page.fill('#f-phone', '622 333 444');
  await page.fill('#f-name', 'Eva');
  await page.selectOption('#f-time', '15:30');
  await page.fill('#f-pax', '3');
  await page.click('#f-prep summary');
  await page.fill('#f-allergies', '1 celíaco');
  await page.fill('#f-menu', 'Navidad');
  await page.fill('#f-menu-count', '3');
  await page.click('#btn-submit-booking');
  const booking = await call('crear_reserva_con_cliente');
  assert.deepEqual([booking.p_nombre, booking.p_hora, booking.p_personas, booking.p_turno], ['Eva', '15:30', 3, 'Mediodía']);
  const prep = await call('reservas', (b) => b.menu);
  assert.deepEqual([prep.alergias, prep.menu, prep.num_menus], ['1 celíaco', 'Navidad', 3]);
  // La alergia de la ficha del cliente avisa aunque nadie la haya escrito en la reserva
  await page.locator('#f-phone').waitFor({ state: 'hidden' }); // guardada, se cierra solo
  await page.locator('#prep-totals strong').getByText('con alergias').waitFor(); // se ve sin abrirlo
  await page.click('#prep-card summary');
  await page.locator('#prep-card').getByText('Ficha del cliente: Celíaco').first().waitFor();

  // Día especial: sin comidas y con cenas a otras horas
  await page.fill('#service-date', day(3));
  await page.locator('#shift-summary-bar').getByText('Fiesta <b>local</b> · Sin comidas · Cenas de 19:30 a 22:00').waitFor();
  assert.equal(await page.locator('#f-time option').first().textContent(), '19:30');
  assert.equal(await page.locator('#list-turno-label').textContent(), 'Noche');
  await page.fill('#service-date', day());
  await page.click('#btn-mediodia');

  // Cambia la jornada con una ventana abierta: la fecha no se mueve hasta cerrarla
  await page.click('#relevo-open');
  await page.locator('#relevo-modal').waitFor();
  const nextDay = () => page.evaluate(() => {
    const RealDate = Date;
    document.activeElement?.blur();
    window.Date = class extends RealDate { constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + 86_400_000); } };
    document.dispatchEvent(new CustomEvent('schedule:changed'));
    window.Date = RealDate;
    return document.getElementById('service-date').value;
  });
  assert.equal(await nextDay(), day(), 'la fecha ha cambiado con una ventana abierta');
  await page.keyboard.press('Escape');

  // Buscar sin saber la fecha y mover de día
  await page.click('#agenda-card summary');
  await page.fill('#agenda-search', 'larguisimo');
  await checkFits(page, `buscador, ${width}px`);
  await page.locator('#agenda-body').getByText('Peña con un nombre').click();
  await list.locator('[data-action="edit"][data-id="2"]').click();
  // «Guardar» siempre a la vista, y con la ventana abierta los atajos de teclado no hacen nada
  await page.waitForTimeout(300); // la ventana sube con una animación
  const save = await page.locator('#btn-save-edit').boundingBox();
  assert.ok(save.y + save.height <= page.viewportSize().height, 'Guardar queda fuera de la pantalla');
  await page.locator('#edit-title').click();
  await page.keyboard.press('2');
  assert.equal(await page.locator('#view-servicio').isVisible(), true, 'un atajo ha cambiado de pestaña con la ventana abierta');
  await page.fill('#edit-date', day(3));
  await page.selectOption('#edit-turno', 'Noche');
  await page.locator('#edit-day-info').getByText('Sin comidas').waitFor();
  assert.equal(await page.locator('#edit-time option').first().textContent(), '19:30');
  await page.click('#btn-save-edit');
  const move = await call('reservas', (b) => b.fecha);
  assert.deepEqual([move.fecha, move.turno, move.confirmada_wa], [day(3), 'Noche', false]);
  await page.fill('#booking-search', '');

  // Notas del turno: un botón con el número, y se abren aparte
  await page.locator('#relevo-open').getByText('2 notas sin leer').waitFor();
  assert.equal(await page.locator('#view-servicio').getByText('Falta pan <b>').count(), 0, 'las notas no salen en la pantalla de servicio');
  await page.click('#relevo-open');
  await page.locator('#relevo-list').getByText('Falta pan <b>').waitFor();
  await checkFits(page, `notas, ${width}px`);
  await page.fill('#relevo-input', 'Llamar al grupo');
  await page.click('#relevo-save');
  assert.equal((await call('notas_relevo', (b) => b.texto)).texto, 'Llamar al grupo');
  await page.click('[data-relevo-action="seen-all"]');
  assert.ok((await call('notas_relevo', (b) => b.visto_en)).visto_en);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#relevo-modal').isVisible(), false);

  await page.click('#waitlist-card summary');
  await page.locator('#waitlist-container').getByText('Lola').waitFor();
  await page.click('#timeline-card summary');
  for (const mode of ['día', 'noche']) {
    for (const [name, text] of [['servicio', 'Lista de espera'], ['stock', 'Cervezas'], ['crm', 'Ángel'], ['admin', 'Horario de reservas']]) {
      await tab(name);
      await page.locator(`#view-${name}`).getByText(text).filter({ visible: true }).first().waitFor();
      await checkFits(page, `${name}, ${mode}, ${width}px`);
    }
    await page.click('#btn-header-theme');
  }

  await tab('admin');
  for (const [name, text] of [['whatsapp', '¿Ponen el fútbol? <b>'], ['fallos', 'Copia de seguridad al día'], ['ajustes', 'Cambiar mi contraseña'], ['restaurante', 'Equipo']]) {
    await page.click(`[data-admin-section="${name}"]`);
    await page.locator(`#admin-section-${name}`).getByText(text).first().waitFor();
    assert.equal(await page.locator('[id^="admin-section-"]:visible').count(), 1, 'en Superadmin solo se ve un apartado');
    await checkFits(page, `Superadmin, ${name}, ${width}px`);
  }
  // Algo no va bien: lo que contó el equipo, con los fallos de esa persona y sin los de otras
  await page.click('[data-admin-section="fallos"]');
  const problems = page.locator('#admin-problems-card');
  await problems.getByText('No guarda <b>').waitFor();
  assert.match(await problems.locator('#problems-list').innerText(), /Stock · Movil · ana@x\.es[\s\S]*Error 500 <b>/);
  assert.equal(await problems.getByText('De otra persona').count(), 0);
  assert.equal(await page.locator(width < 768 ? '#mobile-badge-avisos' : '#badge-avisos').textContent(), '1');
  await problems.locator('[data-push-action="on"]').waitFor();
  await checkFits(page, `avisos del equipo, ${width}px`);
  await problems.locator('[data-problem-action="done"]').click();
  assert.deepEqual(await call('avisos_equipo'), { resuelto: true });
  await page.click('[data-admin-section="restaurante"]');
  await page.fill('#team-email', 'eva@x.es');
  await page.click('#team-save');
  assert.deepEqual(await call('equipo'), { accion: 'crear', email: 'eva@x.es', rol: 'sala' });
  await page.locator('#team-password').getByText('abcd-efgh-jkmn').waitFor();
  // Exterior cerrado por temporada, y vuelta a abrir
  await page.fill('#season-from', day(20));
  await page.fill('#season-to', day(60));
  await ask(/Hay 1 reserva fuera/, true, () => page.click('#season-save'));
  assert.equal((await call('cierres_zona', (b) => b?.length === 41)).every((r) => r.zona_nombre === 'Terraza' && r.cerrada), true);
  await page.locator('#season-list li').nth(0).waitFor();
  await checkFits(page, `temporada, ${width}px`);
  await ask(/Volver a abrir|volver a abrir/i, true, () => page.locator('#season-list [data-season-open]').last().click());
  await page.waitForFunction((d) => !document.querySelector(`[data-season-open="${d}"]`), day(20));
  await page.click('[data-schedule-action="new"][data-kind="dia"]:not([data-date])');
  await page.fill('#sch-fecha', day(40));
  await page.check('#sch-noche');
  await checkFits(page, `día especial, ${width}px`);
  await page.click('#sch-save');
  const special = await call('dias_especiales');
  assert.deepEqual([special.fecha, special.noche, special.tenant_id], [day(40), true, TENANT]);

  // Responder una pregunta que el asistente no supo: se guarda y sale de la lista
  await page.click('[data-admin-section="whatsapp"]');
  assert.equal(await page.locator('#admin-badge-whatsapp').textContent(), '2');
  await page.click('[data-pending-action="answer"][data-id="4"]');
  await page.fill('#answer-topic', 'Fútbol');
  await page.fill('#answer-text', 'Sí, en el salón');
  await page.click('#answer-save');
  const known = await call('asistente_respuestas');
  assert.deepEqual([known.tema, known.respuesta, known.tenant_id], ['Fútbol', 'Sí, en el salón', TENANT]);
  assert.deepEqual(await call('asistente_pendientes'), { resuelto: true });

  // Comparar las IA: las dos notas, lo que falla y lo que no contesta
  await page.click('#exam-start');
  await page.locator('#exam-result').getByText('Sin contestar 1: error <b>503').waitFor();
  assert.equal(await page.locator('#exam-result').getByText(/de 60$|de 59$/).count(), 2);
  await page.locator('#exam-result summary').first().click();
  await checkFits(page, `comparar las IA, ${width}px`);
  ai.noCredit = true;
  await page.click('#exam-start');
  await page.locator('#exam-result').getByText(/error 402/).first().waitFor();
  assert.ok(ai.asked <= 4, 'sin saldo no insiste con los 60');
  ai.noCredit = false;

  // Simulador: una despedida se queda en un pulgar arriba
  await page.evaluate(() => document.getElementById('btn-wa-simulator').click());
  await page.fill('#wa-input', 'gracias');
  await page.press('#wa-input', 'Enter');
  await page.locator('#wa-chat-body').getByText('Pone un pulgar arriba').waitFor();
  await checkFits(page, `simulador, ${width}px`);
  await page.click('[data-close-modal="wa"]');

  await tab('stock');
  await page.click('[data-stock-action="toggle-family"][data-family="Cervezas"]');
  assert.equal(await page.locator('#stock-almacen-list').getByText('Ginebra <b>').count(), 0, 'solo se ve el grupo abierto');
  await checkFits(page, `grupo abierto, ${width}px`);
  await page.click('[data-stock-action="quick-out"][data-id="1"][data-loc="1"]');
  const op = await call('stock_sincronizar', (b) => b.p_operacion !== 'comprobar');
  assert.deepEqual([op.p_operacion, op.p_datos.producto_id, op.p_datos.cantidad], ['salida', 1, 1]);
  await page.click('[data-stock-action="quick-in"][data-id="1"][data-loc="2"]');
  const plus = await call('stock_sincronizar', (b) => b.p_operacion === 'entrada');
  assert.deepEqual(plus.p_datos, { producto_id: 1, ubicacion_id: 2, cantidad: 1, caducidad: day(20) }, 'el +1 devuelve la que se acaba de quitar');

  // Cada sitio enseña lo suyo
  const almacen = page.locator('#stock-almacen-list');
  await page.click('[data-stock-action="place"][data-loc="4"]');
  await almacen.getByText('Ginebra <b>').waitFor();
  assert.equal(await almacen.getByText('Alhambra Especial').count(), 0);
  await checkFits(page, `almacén, ${width}px`);

  // Conteo: sitio, bebida por bebida, y al guardar, el pedido
  await page.click('[data-stock-action="start-counting"]');
  await page.click('[data-stock-action="count-place"][data-loc="4"]');
  await page.fill('#count-value', '1');
  await checkFits(page, `conteo, ${width}px`);
  await page.keyboard.press('Enter');
  await page.locator('#stock-dynamic-content').getByText('había 3, hay 1').waitFor();
  await page.click('#stock-count-save');
  const count = await call('stock_sincronizar', (b) => b.p_operacion === 'conteo');
  assert.deepEqual(count.p_datos, { producto_id: 2, ubicacion_id: 4, cantidad: 1 });
  // Al guardar sale el resumen, se acepta un mínimo y de ahí se pasa al pedido
  const stock = page.locator('#stock-dynamic-content');
  await stock.getByText('Lo que no cuadra').waitFor();
  await stock.getByText('Lo que más se gasta').waitFor();
  await checkFits(page, `resumen del conteo, ${width}px`);
  await page.click('[data-stock-action="apply-minimum"][data-id="1"]');
  assert.deepEqual(await call('bebidas_productos', (b) => 'stock_minimo_camara' in b), { stock_minimo_camara: 10 });
  await page.click('[data-stock-action="close-summary"]');
  await stock.getByText('Imprimir lista').waitFor();
  await page.click('[data-stock-action="open-summary"]');
  await stock.getByText('Resumen del conteo').waitFor();
  await page.click('[data-stock-action="close-summary"]');

  // Añadir del catálogo, crear una propia y quitar otra
  page.on('dialog', (d) => d.accept());
  await page.click('[data-stock-action="subtab"][data-tab="apuntar"]');
  await page.click('[data-stock-action="open-catalog"]');
  await checkFits(page, `catálogo, ${width}px`);
  if (!await page.locator('[data-name="Radler"]').count()) await page.click('[data-stock-action="toggle-family"][data-family="Cervezas"]');
  await page.click('[data-stock-action="catalog-toggle"][data-name="Radler"]');
  assert.equal((await call('bebidas_productos', (b) => b[0]?.nombre === 'Radler'))[0].unidad, 'cajas');
  await page.click('[data-stock-action="toggle-family"][data-family="Vinos"]');
  await page.click('[data-stock-action="catalog-family"][data-family="Vinos"]');
  assert.equal((await call('bebidas_productos', (b) => b.length > 1)).length, 7);
  await page.fill('#stock-catalog-search', 'Vino <i>propio');
  await page.selectOption('[data-stock-form="catalog-new"] [name="familia"]', 'Vinos');
  await page.dispatchEvent('#stock-catalog-search', 'input'); // la lista se refresca con el tipo ya elegido
  await page.click('[data-stock-form="catalog-new"] button');
  assert.equal((await call('bebidas_productos', (b) => b[0]?.nombre === 'Vino <i>propio'))[0].unidad, 'botellas');
  await page.fill('#stock-catalog-search', 'alhambra especial');
  await page.click('[data-stock-action="catalog-toggle"][aria-pressed="true"]');
  assert.deepEqual(await call('bebidas_productos', (b) => b.activo === false), { activo: false });

  // Desde la ficha del cliente se abre el formulario con su teléfono
  await tab('crm');
  await page.locator('[data-quick-book]').filter({ visible: true }).first().click();
  await page.locator('#f-phone').waitFor();
  assert.notEqual(await page.inputValue('#f-phone'), '');

  assert.equal(await page.evaluate(() => window.__xss), undefined, 'se ha ejecutado código escrito en un nombre');
  await tab('servicio');
  await checkReadable(page, tab, `${width}px`);
  assert.deepEqual(errors, []);
  await context.close();
}

async function staff(browser) {
  const { page, errors, call, tab, context } = await openApp(browser, { rol: 'sala', width: 390 });
  await tab('stock');
  await page.click('[data-stock-action="toggle-family"][data-family="Cervezas"]');
  await page.locator('#view-stock').getByText('Alhambra Especial').filter({ visible: true }).first().waitFor();
  assert.equal(await page.locator('#mobile-tab-admin').isVisible(), false, 'sala no debe ver Dirección');
  assert.equal(await page.locator('#view-stock').getByText('Proveedores').filter({ visible: true }).count(), 0, 'sala no debe ver Proveedores');
  // Algo no va bien: siempre a mano, se guarda y avisa a Dirección
  await page.click('#mobile-bottom-nav [data-problem-open]');
  await page.fill('#problem-text', 'No me deja contar');
  await checkFits(page, 'Algo no va bien');
  await page.click('#problem-send');
  const problem = await call('avisos_equipo');
  assert.deepEqual([problem.texto, problem.vista, problem.tenant_id, 'autor' in problem], ['No me deja contar', 'stock', TENANT, false]);
  assert.deepEqual(await call('avisos'), { accion: 'avisar' });
  assert.equal(await page.locator('#problem-modal').isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();
}

const server = await preview({ preview: { port: 0, host: 'localhost' }, logLevel: 'error' });
const PORT = server.httpServer.address().port;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
let code = 0;
try {
  await Promise.all([boss(browser, 390), boss(browser, 1280), staff(browser)]);
  console.log('App: todo bien (móvil, PC y sala)');
} catch (err) {
  console.error('La app falla:', err.message);
  code = 1;
}
await browser.close();
process.exit(code);
