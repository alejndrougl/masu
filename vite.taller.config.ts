// Compilación solo del Taller (para GitHub Pages y el iPad): sin modelos ni análisis de Masu.
import react from '@vitejs/plugin-react';
import { copyFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const PWA_DIR = 'src/taller/pwa';
function pwaFiles(): Plugin {
  return {
    name: 'taller-pwa-solo',
    closeBundle() {
      for (const f of readdirSync(PWA_DIR)) copyFileSync(join(PWA_DIR, f), join('dist-taller', f));
      // la raíz del sitio abre el Taller
      copyFileSync(join('dist-taller', 'taller.html'), join('dist-taller', 'index.html'));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), pwaFiles()],
  define: { 'import.meta.env.VITE_TALLER_SOLO': JSON.stringify('1') },
  build: { target: 'es2022', outDir: 'dist-taller', emptyOutDir: true, copyPublicDir: false, rollupOptions: { input: { taller: 'taller.html' } } },
});
