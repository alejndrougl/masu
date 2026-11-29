// Tubos de pintura del Taller: el tono de masa aproximado de cada pigmento, en sRGB.
import { LANG } from './i18n';
import type { Rgb } from './gl/engine';

const TUBES: [string, string, Rgb][] = [
  ['Blanco de titanio', 'Titanium white', [246, 245, 240]],
  ['Amarillo limón', 'Lemon yellow', [247, 226, 54]],
  ['Amarillo cadmio', 'Cadmium yellow', [250, 196, 10]],
  ['Ocre amarillo', 'Yellow ochre', [199, 145, 54]],
  ['Naranja cadmio', 'Cadmium orange', [236, 104, 22]],
  ['Rojo cadmio', 'Cadmium red', [210, 36, 30]],
  ['Carmín de alizarina', 'Alizarin crimson', [150, 18, 42]],
  ['Magenta quinacridona', 'Quinacridone magenta', [168, 28, 92]],
  ['Siena tostada', 'Burnt sienna', [128, 66, 38]],
  ['Sombra tostada', 'Burnt umber', [80, 52, 36]],
  ['Violeta dioxazina', 'Dioxazine violet', [72, 30, 108]],
  ['Azul ultramar', 'Ultramarine blue', [32, 44, 140]],
  ['Azul cobalto', 'Cobalt blue', [36, 82, 168]],
  ['Azul cerúleo', 'Cerulean blue', [0, 123, 167]],
  ['Azul ftalo', 'Phthalo blue', [14, 34, 90]],
  ['Verde ftalo', 'Phthalo green', [6, 82, 66]],
  ['Verde vejiga', 'Sap green', [86, 112, 36]],
  ['Negro marfil', 'Ivory black', [30, 29, 28]],
];

export const TUBOS = TUBES.map(([es, en, rgb]) => ({ name: LANG === 'en' ? en : es, rgb }));
