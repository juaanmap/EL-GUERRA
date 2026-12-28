import { describe, expect, it } from 'vitest';
import { getPreparation, preparationTagsHTML, prepToRow, rowToPrep, summarizePreparation } from '../src/utils/preparation.js';

const kinds = (b, customer) => getPreparation(b, customer).map((p) => p.kind);

describe('qué hay que preparar', () => {
  it('una reserva normal no pide nada', () => {
    expect(kinds({ notes: 'Mesa tranquila' })).toEqual([]);
    expect(kinds({ notes: 'Sin alergias' })).toEqual([]);
    expect(kinds({ notes: 'No tienen intolerancias' })).toEqual([]);
  });

  it('lo escrito en notas también avisa (WhatsApp y llamadas)', () => {
    expect(kinds({ notes: 'Alérgico al marisco' })).toEqual(['alergia']);
    expect(kinds({ notes: 'ALERGIA a frutos secos, trona' })).toEqual(['alergia', 'montaje']);
    expect(kinds({ notes: 'Uno es celíaco y es el cumple de la abuela' })).toEqual(['alergia', 'celebracion']);
    expect(kinds({ notes: 'sin gluten' })).toEqual(['alergia']);
  });

  it('la alergia de la ficha avisa aunque la reserva no diga nada', () => {
    expect(getPreparation({ notes: '' }, 'Celíaca')[0].text).toBe('Ficha del cliente: Celíaca');
  });

  it('señala lo que falta', () => {
    expect(getPreparation({ menu: 'Navidad' })[0].text).toBe('Navidad · falta cuántos');
    expect(kinds({ deposit: 50, depositPaid: false })).toEqual(['pendiente']);
    expect(kinds({ deposit: 50, depositPaid: true })).toEqual(['pagada']);
  });

  it('suma los menús del turno', () => {
    const items = [{ menu: 'A', menuCount: 20, allergies: 'marisco' }, { menuCount: 12, deposit: 100 }]
      .map((booking) => ({ booking, prep: getPreparation(booking) }));
    expect(summarizePreparation(items)).toBe('2 mesas · 1 con alergias · 32 menús · 1 señal sin pagar');
  });

  it('va y vuelve de la base de datos sin perder nada', () => {
    const row = { menu: 'A', num_menus: 3, senal_eur: 20.5, senal_pagada: true, celebracion: 'Boda', alergias: 'x' };
    expect(prepToRow(rowToPrep(row))).toEqual(row);
    expect(rowToPrep({})).toEqual({ menu: '', menuCount: null, deposit: null, depositPaid: false, celebration: '', allergies: '' });
  });

  it('no deja pasar código', () => {
    expect(preparationTagsHTML({ allergies: '<img src=x onerror=1>' })).not.toContain('<img');
  });
});
