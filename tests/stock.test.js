import { beforeEach, describe, expect, it } from 'vitest';
import { stockStore } from '../src/stores/StockStore.js';
import { getListGroups } from '../src/modules/stock/viewLista.js';
import { countDue, getCountProducts, getCountChanges } from '../src/modules/stock/viewConteo.js';
import { CATALOG, drinkKey, getLabelText } from '../src/utils/drinkCatalog.js';
import { SHAPES, COLORS } from '../src/utils/drinkArt.js';
import { getCatalogItems, getMissing } from '../src/modules/stock/viewCatalogo.js';
import { renderAlmacenListHTML } from '../src/modules/stock/viewAlmacen.js';
import { getArt } from '../src/utils/drinkArt.js';
import { getCountDays, getCountSummary, getMinimumChanges, renderResumenView } from '../src/modules/stock/viewResumen.js';
import { getLocalDateString as day } from '../src/utils/date.js';

const CAMARA = 1;
const PATIO = 2;
const cerveza = { id: 1, nombre: 'Alhambra', unidad: 'cajas', stock_minimo_camara: 4, ratio_por_100_pax: 3, proveedor_id: 1 };
const agua = { id: 2, nombre: 'Agua', unidad: 'cajas', stock_minimo_camara: 2, ratio_por_100_pax: 0, proveedor: 'Dist' };
const suelta = { id: 3, nombre: 'Tónica', unidad: 'cajas', stock_minimo_camara: 0, ratio_por_100_pax: 0 };
const provider = { id: 1, nombre: 'Dist' };
const lote = (id, cantidad, dias, extra = {}) =>
  ({ id, producto_id: 1, ubicacion_id: CAMARA, cantidad, caducidad: day(dias), prioridad_barra: false, ...extra });
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();

function load(data = {}) {
  stockStore.reset();
  stockStore.setAllData({
    role: 'superadmin',
    products: [cerveza, agua, suelta],
    locations: [{ id: CAMARA, tipo: 'camara', activa: true }, { id: PATIO, tipo: 'patio', activa: true }],
    providers: [provider],
    ...data,
  });
}
const left = () => Object.fromEntries(stockStore.batches.map(b => [b.id, b.cantidad]));

beforeEach(() => load());

describe('qué lote sale primero', () => {
  it('el que antes caduca, y nunca uno caducado', () => {
    load({ batches: [lote(1, 5, 90), lote(2, 3, 10), lote(3, 9, -1)] });
    expect(stockStore.optimisticQuickOut(1, CAMARA, 4).deducted).toBe(4);
    expect(left()).toEqual({ 1: 4, 3: 9 });
  });
  it('el marcado como prioritario va delante', () => {
    load({ batches: [lote(1, 5, 90, { prioridad_barra: true }), lote(2, 3, 10)] });
    stockStore.optimisticQuickOut(1, CAMARA, 1);
    expect(left()).toEqual({ 1: 4, 2: 3 });
  });
  it('al tirar, primero lo caducado', () => {
    load({ batches: [lote(1, 5, 10), lote(2, 3, -2)] });
    stockStore.applyOp({ tipo: 'salida', datos: { producto_id: 1, ubicacion_id: CAMARA, cantidad: 1, motivo: 'merma' } });
    expect(left()).toEqual({ 1: 5, 2: 2 });
  });
  it('si solo queda caducado, avisa y no toca nada', () => {
    load({ batches: [lote(1, 5, -1)] });
    expect(stockStore.optimisticQuickOut(1, CAMARA, 1).ok).toBe(false);
    expect(left()).toEqual({ 1: 5 });
  });
});

describe('mover, recibir y contar', () => {
  it('de Patio a Cámara se junta con el lote de la misma fecha', () => {
    load({ batches: [lote(1, 2, 10), lote(2, 6, 10, { ubicacion_id: PATIO })] });
    stockStore.optimisticMovePatioToCamara(1, 4);
    expect(left()).toEqual({ 1: 6, 2: 2 });
  });
  it('el conteo deja la cifra contada y respeta lo caducado', () => {
    load({ batches: [lote(1, 5, 10), lote(2, 3, 40), lote(3, 2, -1)] });
    for (const real of [2, 11, 0]) {
      stockStore.optimisticSetCount(1, CAMARA, real);
      expect(stockStore.getCameraTotal(1)).toBe(real);
      expect(stockStore.getExpiredTotal(1)).toBe(2);
    }
  });
});

describe('cuánto pedir', () => {
  const usage = [
    { producto_id: 1, motivo: 'salida_barra', cantidad: -10, created_at: ago(14) },
    { producto_id: 1, motivo: 'cuadre_semanal', cantidad: -8, created_at: ago(7) },
    { producto_id: 1, motivo: 'cuadre_semanal', cantidad: 2, created_at: ago(1) },
  ];

  it('gasto semanal: lo sacado más lo que faltaba al contar', () => {
    load({ usage });
    expect(stockStore.getWeeklyUse(1)).toBe(8); // (10 + 6) / 2 semanas
  });
  it('gasto + mínimo − lo que hay − lo que está en camino', () => {
    load({
      usage,
      batches: [lote(1, 3, 30), lote(2, 50, -1)],
      orders: [
        { estado: 'Parcial', lineas: [{ producto_id: 1, cantidad_pedida: 5, cantidad_recibida: 3 }] },
        { estado: 'Recibido', lineas: [{ producto_id: 1, cantidad_pedida: 99, cantidad_recibida: 0 }] },
      ],
    });
    expect(stockStore.getRecommendedBoxes(cerveza)).toBe(7); // 8 + 4 − 3 − 2
  });
  it('si las reservas piden más que lo habitual, manda lo de las reservas', () => {
    load({ usage, forecast: { total_pax: 1000 } });
    expect(stockStore.getDemand(cerveza).total).toBe(30);
  });
  it('nunca propone cantidades negativas', () => {
    load({ batches: [lote(1, 500, 30)] });
    expect(stockStore.getRecommendedBoxes(cerveza)).toBe(0);
  });
  it('estado: falta, justo o bien', () => {
    const status = (cantidad) => {
      load({ usage, batches: cantidad ? [lote(1, cantidad, 30)] : [] });
      return stockStore.getStatus(cerveza);
    };
    expect([0, 3, 4, 11, 12].map(status)).toEqual(['falta', 'falta', 'justo', 'justo', 'bien']);
  });
});

describe('pedido y lista', () => {
  it('cada bebida sale una vez, con su proveedor o al final', () => {
    expect(getListGroups().map(g => [g.provider?.nombre, g.products.map(p => p.id)])).toEqual([['Dist', [1, 2]], [undefined, [3]]]);
  });
  it('el pedido lleva lo escrito a mano y deja fuera los ceros', () => {
    stockStore.setDraftQty(1, '12');
    stockStore.setDraftQty(2, '0');
    expect(stockStore.getOrderLines(provider).map(l => [l.producto_id, l.cantidad_pedida])).toEqual([[1, 12]]);
  });
  it('sala no recibe pedidos ni proveedores', () => {
    load({ role: 'sala', orders: [{ estado: 'Pedido' }] });
    expect(stockStore.orders).toEqual([]);
    expect(stockStore.providers).toEqual([]);
    stockStore.setActiveTab('lista');
    expect(stockStore.activeTab).toBe('apuntar');
  });
});

describe('Enfermería y conteo del domingo', () => {
  const ENF = 3;
  const ginebra = { id: 9, nombre: 'Ginebra', familia: 'Destilados', unidad: 'botellas', stock_minimo_camara: 1 };
  const locations = [{ id: CAMARA, tipo: 'camara', activa: true }, { id: PATIO, tipo: 'patio', activa: true }, { id: ENF, tipo: 'patio', activa: true, nombre: 'Enfermería' }];
  const sunday = new Date('2027-01-03T18:00:00');

  it('el alcohol cuenta en el total y se cuenta solo en Enfermería', () => {
    load({ products: [cerveza, ginebra], locations, batches: [lote(1, 4, 999, { producto_id: 9, ubicacion_id: ENF }), lote(2, 5, 90), lote(3, 9, 90, { ubicacion_id: PATIO })] });
    expect(stockStore.getTotalValidStock(9)).toBe(4);
    expect(stockStore.getTotalValidStock(1)).toBe(14);
    expect([CAMARA, PATIO, ENF].map(id => getCountProducts(id).map(p => p.id))).toEqual([[1], [1], [9]]);
    expect([CAMARA, PATIO, ENF].map(id => stockStore.getPlaceName(id))).toEqual(['Cámara', 'Patio', 'Enfermería']);
  });
  it('sin Enfermería dada de alta, el alcohol sigue en Cámara y Patio', () => {
    load({ products: [ginebra] });
    expect(stockStore.getProductStores(ginebra).map(l => l.id)).toEqual([CAMARA, PATIO]);
  });
  it('el alcohol toca un domingo sí y otro no', () => {
    const counted = (id, days) => ({ producto_id: id, motivo: 'cuadre_semanal', cantidad: 1, created_at: ago(days) });
    const due = (days) => { load({ products: [cerveza, ginebra], locations, usage: [counted(1, 7), counted(9, days)] }); return countDue(sunday); };
    expect([due(7).spiritsDue, due(14).spiritsDue]).toEqual([false, true]);
    expect(due(7).today).toBe(true);
    expect(countDue(new Date('2027-01-04T18:00:00')).today).toBe(false);
  });
  it('antes de guardar enseña solo lo que cambia', () => {
    load({ batches: [lote(1, 5, 90)] });
    expect(getCountChanges(new Map([['1:1', 5], ['1:2', 3]])).map(c => [c.locId, c.before, c.after])).toEqual([[PATIO, 0, 3]]);
  });
  it('cada bebida tiene su dibujo, y manda el que elija Dirección', () => {
    expect(getArt({ nombre: 'Alhambra 1925', familia: 'Cervezas' })).toEqual(['botella', 'verde', 'verde']);
    expect(getArt({ nombre: 'Barril Alhambra', familia: 'Cervezas' })[0]).toBe('barril');
    expect(getArt({ nombre: 'Alhambra 1925', familia: 'Cervezas', dibujo: 'lata:rojo:crema' })).toEqual(['lata', 'rojo', 'crema']);
    expect(getArt({ nombre: 'lanjaron con gas', familia: 'Aguas' })).toEqual(['agua', 'verde', 'crema']); // del catálogo, sin mirar tildes
    expect(getArt({ nombre: 'X', familia: 'Rara', dibujo: '"><script>' })).toEqual(['botella', 'transparente', 'crema']);
  });
});

describe('catálogo de marcas', () => {
  it('no hay repetidas y todas tienen dibujo y texto corto', () => {
    expect(new Set(CATALOG.map(c => c.nombre.toLowerCase())).size).toBe(CATALOG.length);
    for (const c of CATALOG) {
      const [shape, color, label] = c.dibujo.split(':');
      expect([c.nombre, Boolean(SHAPES[shape] && COLORS[color] && COLORS[label]), c.etiqueta.length <= 8]).toEqual([c.nombre, true, true]);
    }
  });
  it('salen también las vuestras que no están en el catálogo', () => {
    load({ products: [suelta, { id: 8, nombre: 'heineken 0,0', familia: 'Cervezas' }] });
    expect(getCatalogItems('').filter(i => i.id).map(i => i.nombre)).toEqual(['heineken 0,0', 'Tónica']);
    expect(getCatalogItems('heineken')).toHaveLength(1);
  });
  it('no ofrece como nueva una que ya tenéis con otro nombre parecido', () => {
    expect(new Set(CATALOG.map(c => drinkKey(c.nombre))).size).toBe(CATALOG.length);
    load({ products: ['Tercio Alhambra 1925', 'Ginebra Larios', 'Cocacola', 'Lanjarón', 'Pepsi 0', 'Seven Up', 'Ribera del Duero'].map((nombre, i) => ({ id: i + 1, nombre, familia: 'Otros' })) });
    const names = getCatalogItems('').map(i => i.nombre);
    expect(names).toHaveLength(CATALOG.length);
    expect(['Alhambra Reserva 1925', 'Larios', 'Coca-Cola', 'Agua Lanjarón', 'Pepsi Zero', '7Up', 'Ribera'].filter(n => names.includes(n))).toEqual([]);
    expect(names).toEqual(expect.arrayContaining(['Larios 12', 'Coca-Cola Zero', 'Coca-Cola 0,0', 'Pepsi 0,0', 'Agua con Gas']));
  });
  it('«añadir las que faltan» respeta las que ya hay y las quitadas; el alcohol, de una en una', () => {
    load({ products: [{ id: 1, nombre: 'Rioja', familia: 'Vinos' }, { id: 2, nombre: 'Cava', familia: 'Vinos', activo: false }] });
    expect(getMissing('Vinos').map(c => c.nombre)).toEqual(['Frizzante', 'Semidulce', 'Verdejo', 'Ribera', 'Tempranillo']);
    expect(getMissing('Destilados')).toEqual([]);
    expect(getMissing('Aguas').map(c => c.nombre)).toEqual(['Agua Lanjarón', 'Agua Pequeña de Plástico', 'Agua Grande de Plástico', 'Agua con Gas']);
  });
  it('la etiqueta de una bebida propia se saca del nombre', () => {
    expect(['Cerveza Artesana Nazarí', 'Vino de la casa', 'Reserva 1925'].map(nombre => getLabelText({ nombre }))).toEqual(['ARTESANA', 'CASA', '1925']);
  });
});

describe('+1 y −1', () => {
  const mov = (motivo, cantidad, minutes, producto_id = 1) => ({ producto_id, motivo, cantidad, created_at: new Date(Date.now() - 3600000 - minutes * 60000).toISOString() });
  const use = (...usage) => { load({ usage }); return stockStore.getWeeklyUse(1); };

  it('un −1 corregido con +1, o pasado a otro sitio, no cuenta como gasto', () => {
    expect(use(mov('salida_barra', -1, 0), mov('salida_barra', -1, 5), mov('entrada_manual', 1, 4))).toBe(1);
    expect(use(mov('salida_barra', -1, 5), mov('entrada_manual', 1, 6))).toBe(0); // primero +1 y luego −1
  });
  it('lo que llega de verdad no resta gasto', () => {
    expect(use(mov('salida_barra', -3, 0), mov('entrada_manual', 10, 1))).toBe(3); // llegada de varias
    expect(use(mov('salida_barra', -3, 0), mov('entrada_manual', 1, 40))).toBe(3); // mucho después
    expect(use(mov('salida_barra', -3, 0), mov('entrada_manual', 1, 1, 2))).toBe(3); // otra bebida
    expect(use(mov('entrada_manual', 1, 1))).toBe(0);
  });
  it('solo hay un grupo abierto y, al buscar, se ven todos', () => {
    load({ products: [cerveza, { id: 5, nombre: 'Fanta', familia: 'Refrescos', unidad: 'cajas' }, { id: 6, nombre: 'Rioja', familia: 'Vinos', unidad: 'botellas' }], openFamily: null, almacenSearch: '', stockFilter: 'TODOS', place: null });
    const tiles = () => (renderAlmacenListHTML().match(/<article/g) || []).length;
    expect(tiles()).toBe(0);
    stockStore.toggleFamily('Vinos');
    stockStore.toggleFamily('Refrescos');
    expect([stockStore.openFamily, tiles()]).toEqual(['Refrescos', 1]);
    stockStore.toggleFamily('Refrescos');
    expect(tiles()).toBe(0);
    stockStore.setAlmacenSearch('a');
    expect(tiles()).toBeGreaterThan(1);
    stockStore.setAlmacenSearch('');
  });
});

describe('resumen del conteo y mínimos', () => {
  const at = (days) => new Date(new Date(`${day(-days)}T12:00:00`).getTime()).toISOString();
  const count = (producto_id, days, before, actual, ubicacion_id = CAMARA) => ({ producto_id, ubicacion_id, actual, diferencia: actual - before, hecho_en: at(days) });
  const out = (producto_id, days, n) => ({ producto_id, motivo: 'salida_barra', cantidad: -n, created_at: at(days) });
  const item = (id) => getCountSummary().items.find(i => i.product.id === id);

  it('lo gastado es lo sacado más lo que faltaba, desde el conteo anterior', () => {
    load({ counts: [count(1, 7, 0, 20), count(1, 0, 15, 12)], usage: [out(1, 9, 50), out(1, 3, 5)] });
    expect(item(1)).toMatchObject({ first: false, used: 8, days: 7, diff: -3 });
  });
  it('el primer conteo es el punto de partida: ni gasto ni descuadre', () => {
    load({ counts: [count(1, 0, 0, 20)] });
    expect(item(1)).toMatchObject({ first: true, used: 0, diff: 0 });
    expect(renderResumenView()).toContain('Primer conteo hecho');
  });
  it('lo que pasa de Patio a Cámara no descuadra, y lo que coincide se sabe', () => {
    load({ counts: [count(1, 7, 0, 5), count(1, 0, 5, 9), count(1, 0, 10, 6, PATIO), count(2, 7, 3, 3), count(2, 0, 3, 3)] });
    expect([item(1).diff, item(1).used, item(2).diff]).toEqual([0, 0, 0]);
    expect(renderResumenView()).toContain('Todo coincide');
  });
  it('una llegada sin apuntar no borra lo gastado', () => {
    load({ counts: [count(1, 14, 0, 6), count(1, 7, 0, 10), count(1, 0, 10, 8)], usage: [out(1, 10, 6)] });
    expect(item(1)).toMatchObject({ used: 2, monthUsed: 8, monthDays: 14 });
  });
  it('corregir una bebida entre semana no es el conteo, pero sí cuenta como gasto', () => {
    const all = (days, n) => [1, 2, 3, 4, 5].map(id => count(id, days, n, n));
    load({
      products: [1, 2, 3, 4, 5].map(id => ({ id, nombre: `B${id}`, unidad: 'cajas', stock_minimo_camara: 1 })),
      counts: [...all(9, 10), ...all(2, 10), count(1, 5, 10, 7), count(2, 1, 10, 4)],
    });
    expect(getCountDays()).toEqual([day(-9), day(-2)]);
    expect([item(1).used, item(2).used]).toEqual([3, 0]);
  });
  it('mínimo: media semana de gasto, con dos semanas medidas y si cambia algo', () => {
    const month = (id, weekly) => [count(id, 14, 0, 40), count(id, 7, 40, 40 - weekly), count(id, 0, 40 - weekly, 40 - 2 * weekly)];
    load({ counts: [...month(1, 14), ...month(2, 4), ...month(3, 0)] });
    expect(getMinimumChanges().map(c => [c.product.id, c.now, c.next])).toEqual([[1, 4, 7]]); // la 2 ya está bien; la 3 está a 0 y no se gasta
    load({ counts: [count(1, 7, 0, 40), count(1, 0, 40, 20)] });
    expect(getMinimumChanges()).toEqual([]);
    load({ counts: month(1, 0), batches: [lote(1, 40, 90)] });
    expect(getMinimumChanges().map(c => c.next)).toEqual([1]);
    expect(renderResumenView()).toContain('Lo que no se mueve');
  });
  it('dar de alta contando no tapa el gasto de las semanas siguientes', () => {
    const cuadre = (days, cantidad, detalle) => ({ producto_id: 1, motivo: 'cuadre_semanal', cantidad, detalle, created_at: ago(days) });
    load({ usage: [cuadre(14, 40, 'Conteo en Cámara (0 → 40)'), cuadre(7, -8, 'Conteo en Cámara (40 → 32)'), cuadre(0.01, -8, 'Conteo en Cámara (32 → 24)')] });
    expect(stockStore.getWeeklyUse(1)).toBe(8);
  });
  it('un conteo en el que todo coincide también consta como hecho', () => {
    load({ counts: [count(1, 0, 5, 5)] });
    expect(stockStore.daysSinceLastCount()).toBe(0);
  });
  it('sala no recibe los conteos y los nombres no meten código', () => {
    load({ role: 'sala', counts: [count(1, 0, 5, 5)] });
    expect(stockStore.counts).toEqual([]);
    load({ products: [{ ...cerveza, nombre: '<img src=x>' }], counts: [count(1, 7, 0, 9), count(1, 0, 9, 2)] });
    expect(renderResumenView()).not.toContain('<img');
  });
});
