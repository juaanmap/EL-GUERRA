import { beforeEach, describe, expect, it } from 'vitest';
import { stockStore } from '../src/stores/StockStore.js';
import { getListGroups } from '../src/modules/stock/viewLista.js';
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
