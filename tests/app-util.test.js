import { readFileSync, readdirSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { enqueueOp, flushQueue, getNotices, getPendingOps, setQueueUser } from '../src/modules/stock/offlineQueue.js';
import { getCandidates } from '../src/modules/servicio/gaps.js';
import { getCopyStatus, groupLogs } from '../src/modules/direccion/health.js';
import { waitlistStore } from '../src/stores/WaitlistStore.js';
import { zoneStore } from '../src/stores/ZoneStore.js';
import { escapeHTML } from '../src/utils/dom.js';
import { sanitizeCSVCell } from '../src/utils/export.js';
import { icon } from '../src/utils/icons.js';
import { scrubPersonalData } from '../src/utils/logger.js';
import { matchesSearch } from '../src/utils/text.js';

describe('textos', () => {
  it('lo que escribe un cliente nunca se ejecuta', () => {
    expect(escapeHTML(`<img src=x onerror="a('b')">&`)).toBe('&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
    expect(escapeHTML(null)).toBe('');
  });
  it('una celda del CSV no puede ser una fórmula', () => {
    expect(sanitizeCSVCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(sanitizeCSVCell('Eva')).toBe('"Eva"');
  });
  it('busca sin tildes y por trozos del teléfono', () => {
    expect(matchesSearch('angel nu', ['Ángel Núñez'])).toBe(true);
    expect(matchesSearch('611 22', ['Eva'], '34611222333')).toBe(true);
    expect(matchesSearch('pepe', ['Eva'], '611222333')).toBe(false);
  });
  it('en los registros no quedan teléfonos ni correos', () => {
    const clean = scrubPersonalData('Falla eva@x.es 611 222 333 Key (telefono)=(611222333)');
    expect(clean).not.toMatch(/eva@|611|333/);
  });
  it('todos los iconos que se usan existen', () => {
    const files = readdirSync('src', { recursive: true }).filter(f => f.endsWith('.js'));
    const names = files.flatMap(f => [...readFileSync(`src/${f}`, 'utf8').matchAll(/\bicon\((?:[^'")]*\? )?'(\w+)'(?: : '(\w+)')?/g)].flatMap(m => [m[1], m[2]]));
    const used = [...new Set(names.filter(Boolean))];
    expect(used.length).toBeGreaterThan(8);
    expect(used.filter(n => !/<(path|circle|line|rect)/.test(icon(n)))).toEqual([]);
  });
});

describe('apuntes sin cobertura', () => {
  const op = (texto) => ({ tipo: 'salida', texto, datos: {} });
  beforeEach(() => {
    localStorage.clear();
    setQueueUser('ana');
  });

  it('se envían en orden y se vacía la cola', async () => {
    enqueueOp(op('a'));
    enqueueOp(op('b'));
    const sent = [];
    await flushQueue(async (o) => { sent.push(o.texto); return { ok: true }; });
    expect(sent).toEqual(['a', 'b']);
    expect(getPendingOps()).toEqual([]);
  });
  it('sin red se quedan guardados con la misma clave', async () => {
    enqueueOp(op('a'));
    const [before] = getPendingOps();
    expect((await flushQueue(async () => ({ retry: true }))).retry).toBe(true);
    expect(getPendingOps()).toEqual([before]);
  });
  it('lo rechazado sale de la cola, avisa y no frena al resto', async () => {
    enqueueOp(op('a'));
    enqueueOp(op('b'));
    await flushQueue(async (o) => (o.texto === 'a' ? { rejected: 'Sin stock' } : { ok: true }));
    expect(getPendingOps()).toEqual([]);
    expect(getNotices()).toEqual(['No se ha guardado: a. Sin stock']);
  });
  it('un usuario no ve ni envía lo de otro', () => {
    enqueueOp(op('a'));
    setQueueUser('luis');
    expect(getPendingOps()).toEqual([]);
    setQueueUser('ana');
    expect(getPendingOps()).toHaveLength(1);
  });
});

describe('hueco libre al cancelar', () => {
  const booking = { turno: 'Noche', zone: 'Terraza', time: '21:00', pax: 4 };
  it('solo quien cabe: primero su salón y luego la hora más cercana', () => {
    const w = (id, pax, zone, time, turno = 'Noche') => ({ id, pax, zone, time, turno });
    waitlistStore.setItems([
      w(1, 2, 'La Casona', '21:00'), w(2, 4, 'Terraza', '23:00'), w(3, 3, 'Terraza', '21:30'),
      w(4, 5, 'Terraza', '21:00'), w(5, 2, 'Terraza', '14:00', 'Mediodía'),
    ]);
    expect(getCandidates(booking).map(c => c.id)).toEqual([3, 2, 1]);
  });
  it('con el salón cerrado no propone a nadie', () => {
    zoneStore.setZoneActive('Terraza', false);
    expect(getCandidates(booking)).toEqual([]);
    zoneStore.setZoneActive('Terraza', true);
  });
});

describe('salud de la app', () => {
  const now = Date.parse('2027-01-10T12:00:00Z');
  const report = (hours, copia = {}) => ({ copia: { completa: true, hecha_en: new Date(now - hours * 36e5).toISOString(), avisos: [], alertas: [], ...copia } });
  it('avisa si la copia falta, falla, se para o pierde datos', () => {
    expect(getCopyStatus([], now).ok).toBe(false);
    expect(getCopyStatus([report(8)], now).ok).toBe(true);
    expect(getCopyStatus([report(37)], now)).toMatchObject({ ok: false, stopped: true });
    expect(getCopyStatus([report(8, { completa: false }), report(32)], now).title).toMatch(/ha fallado/);
    expect(getCopyStatus([report(8, { alertas: ['x'] })], now)).toMatchObject({ ok: false, lost: true });
  });
  it('el mismo fallo en otra línea cuenta como uno', () => {
    const log = (id, mensaje) => ({ id, origen: 'x', mensaje, nivel: 'error', created_at: '2027-01-01', usuario_email: 'a' });
    expect(groupLogs([log(1, 'Fallo 12'), log(2, 'Otro'), log(3, 'Fallo 99')]).map(g => g.ids)).toEqual([[1, 3], [2]]);
  });
});
