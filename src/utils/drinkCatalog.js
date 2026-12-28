// src/utils/drinkCatalog.js — Marcas habituales en hostelería: nombre | dibujo (forma:color:etiqueta) | texto de la etiqueta.
// Solo el nombre, escrito en letra corriente: ningún logo ni foto de la marca.
import { normalizeText } from './text.js';

const RAW = {
  Cervezas: `Alhambra Reserva 1925|botella:verde:verde|1925
Alhambra Especial|botella:marron:rojo|ALHAMBRA
Alhambra Reserva Roja|botella:marron:granate|ROJA
Alhambra Sin|botella:marron:azul|SIN
Barril Alhambra|barril:plata:rojo|ALHAMBRA
Victoria|botella:marron:amarillo|VICTORIA
Barril Victoria|barril:plata:amarillo|VICTORIA
Cruzcampo|botella:marron:rojo|CRUZC.
Barril Cruzcampo|barril:plata:rojo|CRUZC.
Mahou Cinco Estrellas|botella:marron:rojo|MAHOU
Mahou Clásica|botella:marron:crema|MAHOU
Mahou 0,0 Tostada|botella:marron:azul|0,0
San Miguel|botella:marron:verde|S.MIGUEL
Estrella Galicia|botella:marron:rojo|GALICIA
1906|botella:marron:negro|1906
Estrella Damm|botella:marron:rojo|DAMM
Free Damm|botella:marron:azul|FREE
Daura sin gluten|botella:marron:crema|DAURA
Voll-Damm|botella:marron:verde|VOLL
Heineken|botella:verde:verde|HEINEK.
Corona|botella:transparente:amarillo|CORONA
Desperados|botella:transparente:rojo|DESPER.
Paulaner|botella:marron:azul|PAULAN.
Radler limón|lata:amarillo:verde|RADLER`,
  Refrescos: `Coca-Cola|botella:negro:rojo|COCA
Coca-Cola Zero|botella:negro:negro|ZERO
Coca-Cola Zero Zero|botella:negro:amarillo|00
Fanta Naranja|botella:naranja:azul|FANTA
Fanta Limón|botella:amarillo:azul|FANTA
Sprite|botella:verde:azul|SPRITE
Pepsi|botella:negro:azul|PEPSI
Pepsi Max|botella:negro:negro|MAX
Kas Naranja|botella:naranja:verde|KAS
Kas Limón|botella:amarillo:verde|KAS
Bitter Kas|botella:rojo:crema|BITTER
7Up|botella:verde:rojo|7UP
Schweppes Tónica|botella:transparente:amarillo|TÓNICA
Schweppes Naranja|botella:naranja:amarillo|SCHW.
Schweppes Limón|botella:amarillo:crema|SCHW.
Fever-Tree Tónica|botella:transparente:crema|FEVER
Nordic Mist|botella:transparente:azul|NORDIC
La Casera|agua:transparente:rojo|CASERA
Tinto de verano|agua:granate:amarillo|TINTO V.
Aquarius Limón|lata:azul:amarillo|AQUAR.
Aquarius Naranja|lata:azul:naranja|AQUAR.
Nestea|lata:azul:amarillo|NESTEA
Fuze Tea|lata:amarillo:marron|FUZE
Red Bull|lata:azul:plata|RED BULL
Monster|lata:negro:verde|MONSTER
Trina Naranja|botella:naranja:crema|TRINA
Zumo de piña|brik:amarillo:crema|PIÑA
Zumo de melocotón|brik:naranja:crema|MELOC.
Zumo de naranja|brik:naranja:verde|NARANJA
Mosto|botella:granate:crema|MOSTO
Cacaolat|botella:marron:amarillo|CACAO`,
  Aguas: `Lanjarón|agua:transparente:azul|LANJARÓN
Lanjarón con gas|agua:verde:crema|CON GAS
Solán de Cabras|agua:azul:azul|SOLÁN
Bezoya|agua:transparente:verde|BEZOYA
Font Vella|agua:transparente:rosa|F.VELLA
Fuente Primavera|agua:transparente:verde|PRIMAV.
Vichy Catalán|botella:transparente:rojo|VICHY
San Pellegrino|botella:verde:crema|PELLEG.
Perrier|botella:verde:amarillo|PERRIER`,
  Vinos: `Ramón Bilbao Crianza|vino:granate:crema|R.BILBAO
Marqués de Cáceres|vino:granate:crema|CÁCERES
Marqués de Riscal Reserva|vino:granate:crema|RISCAL
Beronia Crianza|vino:granate:crema|BERONIA
Protos Roble|vino:granate:negro|PROTOS
Muñana|vino:granate:crema|MUÑANA
Calvente|vino:granate:crema|CALVENTE
Marqués de Riscal Verdejo|vino:verde:crema|RISCAL
Barbadillo|vino:verde:azul|BARBAD.
Yllera 5.5|vino:transparente:azul|5.5
Lambrusco|vino:rosa:crema|LAMBR.
Manzanilla La Gitana|vino:transparente:crema|GITANA
Tío Pepe|vino:verde:rojo|TÍO PEPE
Freixenet Cordón Negro|vino:negro:amarillo|FREIXEN.
Juvé & Camps|vino:verde:amarillo|JUVÉ`,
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

const FILLER = /^(cervezas?|aguas?|refrescos?|vino|botellas?|botellin(es)?|reserva|ron|ginebra|whisky|vodka|licor|de|del|la|el|con)$/;

/** "Ginebra Larios" y "Larios", o "Coca Cola" y "Coca-Cola", son la misma bebida. */
export function drinkKey(nombre) {
  const words = normalizeText(nombre).split(/[^a-z0-9]+/).filter(Boolean);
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
