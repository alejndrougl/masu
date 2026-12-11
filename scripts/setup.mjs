// Baja los modelos a public/models y copia los motores WASM a public/wasm.
// Solo hace falta correrlo una vez: después todo funciona sin internet.
import { createWriteStream, existsSync, mkdirSync, cpSync, statSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const models = join(root, 'public', 'models');

// La misma lista la usa la versión web para pedir cada modelo directo a su origen.
const FILES = JSON.parse(readFileSync(join(root, 'scripts', 'modelos.json'), 'utf8'));
// --web: solo lo que el navegador no puede pedir a otro sitio (RTMPose viene en un .zip y las
// caras de la malla se sacan del modelo), más los motores WASM. Para GitHub Pages.
const WEB = process.argv.includes('--web');

/** RTMPose solo se publica dentro de un .zip: se saca el modelo sin dejar el resto. */
async function fetchFromZip(rel, url, suffix) {
  const dest = join(models, rel);
  if (existsSync(dest) && statSync(dest).size > 0) return console.log(`  listo   ${rel}`);
  process.stdout.write(`  bajando ${rel} ... `);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} al bajar ${url}`);
  const zip = Buffer.from(await res.arrayBuffer());
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(`${url} no es un .zip`);
  let at = zip.readUInt32LE(end + 16);
  const count = zip.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    if (name.endsWith(suffix)) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const raw = zip.subarray(start, start + size);
      writeFileSync(dest, method === 8 ? inflateRawSync(raw) : raw);
      return console.log(`${(statSync(dest).size / 1e6).toFixed(1)} MB`);
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error(`${suffix} no viene en ${url}`);
}

async function fetchTo(rel, url) {
  const dest = join(models, rel);
  if (existsSync(dest) && statSync(dest).size > 0) return console.log(`  listo   ${rel}`);
  mkdirSync(dirname(dest), { recursive: true });
  process.stdout.write(`  bajando ${rel} ... `);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} al bajar ${url}`);
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  renameSync(tmp, dest);
  console.log(`${(statSync(dest).size / 1e6).toFixed(1)} MB`);
}

/** Las caras de la malla viajan como metadato del modelo: se sacan a un archivo aparte. */
function extractFaces() {
  const dest = join(models, 'mhr-faces.bin');
  if (existsSync(dest)) return;
  const onnx = readFileSync(join(models, 'mhr-body.onnx'));
  let at = onnx.indexOf('mesh_faces') + 'mesh_faces'.length + 1;
  let length = 0;
  for (let shift = 0; ; shift += 7) {
    const b = onnx[at++];
    length |= (b & 127) << shift;
    if (b < 128) break;
  }
  writeFileSync(dest, Buffer.from(onnx.subarray(at, at + length).toString('latin1'), 'base64'));
  console.log('  caras de la malla listas');
}

function copyWasm() {
  const out = join(root, 'public', 'wasm');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'mediapipe'), { recursive: true });
  mkdirSync(join(out, 'ort'), { recursive: true });
  cpSync(join(root, 'node_modules/@mediapipe/tasks-vision/wasm'), join(out, 'mediapipe'), { recursive: true });
  const ort = join(root, 'node_modules/onnxruntime-web/dist');
  for (const f of readdirSync(ort)) {
    if (/^ort-wasm-simd-threaded\.(asyncify|jsep)\.(wasm|mjs)$/.test(f)) cpSync(join(ort, f), join(out, 'ort', f));
  }
  console.log('  motores WASM copiados');
}

console.log('Masu · preparando modelos');
// En --web el modelo del cuerpo se baja solo para sacarle las caras; si ya estaba, se respeta.
const hadBody = existsSync(join(models, 'mhr-body.onnx'));
for (const [rel, url] of FILES) if (!WEB || rel === 'mhr-body.onnx') await fetchTo(rel, url);
await fetchFromZip('rtmpose-hand.onnx', 'https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/rtmpose-m_simcc-hand5_pt-aic-coco_210e-256x256-74fb594_20230320.zip', 'end2end.onnx');
extractFaces();
if (WEB && !hadBody) rmSync(join(models, 'mhr-body.onnx'), { force: true });
copyWasm();
console.log('Listo.');
