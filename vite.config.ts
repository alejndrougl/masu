/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// El Taller se instala en el iPad como app: manifiesto, íconos y service worker van a la raíz de dist.
const PWA_DIR = 'src/taller/pwa';
const PWA_TYPES: Record<string, string> = { '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.js': 'text/javascript' };
function tallerPwa(): Plugin {
  return {
    name: 'taller-pwa',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
        if (!name.startsWith('taller') || name === 'taller.html') return next();
        try {
          const body = readFileSync(join(PWA_DIR, name));
          res.setHeader('Content-Type', PWA_TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream');
          res.end(body);
        } catch { next(); }
      });
    },
    generateBundle() {
      for (const f of readdirSync(PWA_DIR)) this.emitFile({ type: 'asset', fileName: f, source: readFileSync(join(PWA_DIR, f)) });
    },
  };
}

// El aislamiento de origen deja a ONNX usar hilos (SharedArrayBuffer).
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react(), tallerPwa()],
  worker: { format: 'es' },
  // Para probar la versión web en esta PC sin copiar 1 GB: MASU_PUBLIC apunta a una carpeta chica.
  publicDir: process.env.MASU_PUBLIC ?? 'public',
  server: { headers },
  preview: { headers },
  // Modelos y motores pesan 1 GB: serve.mjs los toma directo de public/, sin duplicarlos. La
  // versión web (GitHub Pages) sí copia public/, que en ella solo trae los motores y dos archivos.
  build: { target: 'esnext', chunkSizeWarningLimit: 4000, copyPublicDir: process.env.VITE_MODELOS_REMOTOS === '1', rollupOptions: { input: { main: 'index.html', taller: 'taller.html' } } },
  optimizeDeps: { exclude: ['@huggingface/transformers', 'onnxruntime-web', '@mediapipe/tasks-vision'] },
  // Las copias de respaldo traen sus propias pruebas: no se corren.
  test: { exclude: ['**/node_modules/**', 'respaldos/**'], setupFiles: ['src/i18n/test-setup.ts'] },
});
