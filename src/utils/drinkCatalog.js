// src/utils/drinkCatalog.js — La carta de El Guerra y los destilados más habituales: nombre | dibujo (forma:color:etiqueta) | texto de la etiqueta.
// Solo el nombre, escrito en letra corriente: ningún logo ni foto de la marca.
import { normalizeText } from './text.js';

const RAW = {
  Cervezas: `Alhambra Reserva 1925|botella:verde:verde|1925
Estrella Galicia|botella:marron:rojo|GALICIA
Águila|botella:marron:amarillo|ÁGUILA
Barril Águila|barril:plata:amarillo|ÁGUILA
Amstel 0,0 Tostada|botella:marron:rojo|AMST 0,0
Heineken 0,0|botella:verde:azul|HEIN 0,0
Mahou Sin Gluten|botella:marron:crema|MAHOU SG
Radler|botella:marron:amarillo|RADLER`,
  Refrescos: `Coca-Cola|botella:negro:rojo|COCA
Coca-Cola Zero|botella:negro:negro|ZERO
Coca-Cola 0,0|botella:negro:amarillo|0,0
Pepsi|botella:negro:azul|PEPSI
Pepsi Zero|botella:negro:negro|PEPSI 0
Pepsi 0,0|botella:negro:amarillo|P. 0,0
Fanta Naranja|botella:naranja:azul|FANTA
Fanta Limón|botella:amarillo:azul|FANTA
Bitter Kas|botella:rojo:crema|BITTER
7Up|botella:verde:rojo|7UP
Sprite|botella:verde:azul|SPRITE
Tónica|botella:transparente:amarillo|TÓNICA
Tónica Naranja|botella:naranja:amarillo|TÓNICA
Tónica Limón|botella:amarillo:crema|TÓNICA
Fuze Tea Limón|botella:ambar:amarillo|FUZE
Fuze Tea Maracuyá|botella:ambar:naranja|FUZE
Aquarius Naranja|lata:azul:naranja|AQUAR.
Aquarius Limón|lata:azul:amarillo|AQUAR.
Tinto de Verano Blanca|agua:granate:crema|TINTO B.
Tinto de Verano Limón|agua:granate:amarillo|TINTO L.
Casera Blanca|agua:transparente:rojo|CASERA
Casera Limón|agua:amarillo:rojo|CASERA`,
  Aguas: `Agua Lanjarón|agua:transparente:azul|LANJARÓN
Agua Pequeña de Plástico|agua:transparente:crema|PEQUEÑA
Agua Grande de Plástico|agua:transparente:verde|GRANDE
Agua con Gas|agua:verde:crema|CON GAS`,
  Vinos: `Cava|vino:verde:amarillo|CAVA
Frizzante|vino:transparente:rosa|FRIZZ.
Semidulce|vino:transparente:amarillo|SEMID.
Verdejo|vino:verde:crema|VERDEJO
Ribera|vino:granate:negro|RIBERA
Rioja|vino:granate:crema|RIOJA
Tempranillo|vino:granate:rojo|TEMPR.`,
  Destilados: `Larios|licor:transparente:amarillo|LARIOS
Larios 12|licor:azul:plata|LARIOS
Beefeater|licor:transparente:rojo|BEEFEAT.
Tanqueray|licor:verde:rojo|TANQUER.
Seagram's|licor:transparente:crema|SEAGRAM
Bombay Sapphire|licor:azul:crema|BOMBAY
Puerto de Indias|licor:rosa:crema|INDIAS
Nordés|licor:transparente:azul|NORDÉS
Barceló Añejo|licor:ambar:rojo|BARCELÓ
Brugal Añejo|licor:ambar:amarillo|BRUGAL
Cacique|licor:ambar:rojo|CACIQUE
Havana Club 7|licor:ambar:negro|HAVANA
Bacardí|licor:transparente:negro|BACARDÍ
Legendario|licor:ambar:crema|LEGEND.
JB|licor:verde:amarillo|JB
Ballantine's|licor:ambar:crema|BALLANT.
Johnnie Walker Red Label|licor:ambar:rojo|JW RED
Johnnie Walker Black Label|licor:ambar:negro|JW BLACK
Jack Daniel's|licor:ambar:negro|JACK D.
Jameson|licor:verde:crema|JAMESON
DYC|licor:ambar:verde|DYC
Cardhu|licor:ambar:crema|CARDHU
Absolut|licor:transparente:azul|ABSOLUT
Smirnoff|licor:transparente:rojo|SMIRNOFF
Jose Cuervo|licor:ambar:amarillo|CUERVO
Magno|licor:marron:amarillo|MAGNO
Soberano|licor:marron:rojo|SOBERANO
Licor 43|licor:amarillo:rojo|43
Baileys|licor:negro:crema|BAILEYS
Ruavieja Crema|licor:marron:crema|RUAVIEJA
Ruavieja Hierbas|licor:amarillo:verde|HIERBAS
Pacharán Zoco|licor:granate:crema|ZOCO
Jägermeister|licor:verde:naranja|JÄGER
Cointreau|licor:naranja:crema|COINTR.
Anís del Mono|licor:transparente:crema|DEL MONO
Martini Rosso|licor:granate:rojo|MARTINI
Martini Bianco|licor:transparente:rojo|MARTINI
Yzaguirre Rojo|licor:granate:crema|YZAGUIR.`,
};

export const CATALOG = Object.entries(RAW).flatMap(([familia, text]) => text.split('\n').map((line) => {
  const [nombre, dibujo, etiqueta] = line.split('|');
  return { nombre, familia, dibujo, etiqueta };
}));

const FILLER = /^(cervezas?|aguas?|refrescos?|vino|botellas?|botellin(es)?|tercios?|reserva|schweppes|duero|ron|ginebra|whisky|vodka|licor|de|del|la|el|con)$/;

/** "Ginebra Larios" y "Larios", o "Coca Cola" y "Coca-Cola", son la misma bebida. */
export function drinkKey(nombre) {
  const text = normalizeText(nombre).replace(/coca-?cola/, 'coca cola').replace(/\b(zero|cero)\b/g, '0')
    .replace(/seven ?up|7 up/, '7up').replace(/bitterkas/, 'bitter kas').replace(/alhambra(?=.*1925)/, '');
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  const main = words.filter(w => !FILLER.test(w));
  return (main.length > 0 ? main : words).sort().join(' ');
}

const byKey = new Map(CATALOG.map(item => [drinkKey(item.nombre), item]));
export const findInCatalog = (nombre) => byKey.get(drinkKey(nombre));

const GENERIC = /^(cervezas?|aguas?|refrescos?|vinos?|botellas?|botellines?|latas?|barril(es)?|cajas?|zumos?|licor|ron|ginebra|whisky|vodka|tinto|blanco|de|del|la|el|los|las|con|y)$/;

/** Lo que se escribe en la etiqueta del dibujo: corto, para que se lea. */
export function getLabelText(product) {
  const known = findInCatalog(product.nombre);
  if (known) return known.etiqueta;
  const words = String(product.nombre || '').split(/[\s/]+/).filter(Boolean);
  const word = words.find(w => /^\d{2,}/.test(w)) || words.find(w => !GENERIC.test(normalizeText(w))) || words[0] || '';
  return (word.length > 8 ? `${word.slice(0, 7)}.` : word).toUpperCase();
}
