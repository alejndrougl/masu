// Genera src/taller/gl/spectral.ts: los datos espectrales de Spectral.js (MIT, Ronald van Wijnen)
// como GLSL, para mezclar pintura con Kubelka-Munk en la GPU. Correr: node scripts/spectral-glsl.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync(new URL('../node_modules/spectral.js/spectral.js', import.meta.url), 'utf8');
const grab = (name) => {
  const start = src.indexOf(`const ${name} = Object.freeze(`);
  let i = src.indexOf('(', start) + 1, depth = 1;
  const from = i;
  while (depth) { const c = src[i++]; if (c === '(') depth++; else if (c === ')') depth--; }
  return Function(`return (${src.slice(from, i - 1)})`)();
};
const B = grab('BASE_SPECTRA');
const CIE = grab('CIE');
const CONV = grab('CONVERSION');
const f = (x) => { const s = Number(x).toPrecision(9); return s.includes('.') || s.includes('e') ? s : s + '.0'; };
const arr = (name, a) => `const float ${name}[38] = float[38](${a.map(f).join(', ')});`;
const m = CONV.XYZ_RGB; // GLSL mat3 es por columnas
const mat = `const mat3 XYZ_RGB = mat3(${[0, 1, 2].map((c) => [0, 1, 2].map((r) => f(m[r][c])).join(', ')).join(', ')});`;
const glsl = [
  ...['W', 'C', 'M', 'Y', 'R', 'G', 'B'].map((k) => arr(`SP_${k}`, B[k])),
  arr('CMF_X', CIE.CMF[0]), arr('CMF_Y', CIE.CMF[1]), arr('CMF_Z', CIE.CMF[2]), mat,
].join('\n');
writeFileSync(new URL('../src/taller/gl/spectral.ts', import.meta.url),
  `// Generado por scripts/spectral-glsl.mjs a partir de Spectral.js 3.0.0 (MIT, Ronald van Wijnen). No editar a mano.\nexport const SPECTRAL_DATA = \`\n${glsl}\n\`;\n`);
console.log('ok', glsl.length, 'caracteres');
