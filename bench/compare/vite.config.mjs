import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const entry = process.env.BENCH_ENTRY ?? 'cobalt';

// One production build per grid, so each page and each bundle holds one grid only.
// React and react-dom always come from this folder, so every grid and the page share one copy.
export default defineConfig({
  root: here,
  base: './',
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      react: path.join(here, 'node_modules/react'),
      'react-dom': path.join(here, 'node_modules/react-dom'),
    },
  },
  build: {
    outDir: path.join(here, 'dist', entry),
    emptyOutDir: true,
    rollupOptions: { input: path.join(here, `${entry}.html`) },
    chunkSizeWarningLimit: 100000,
  },
  logLevel: 'error',
});
