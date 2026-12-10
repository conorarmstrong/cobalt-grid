import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The packages come in by file: links to ../../../packages, so Vite follows symlinks out of
// this folder. They must see this folder's React, not another copy, so React is deduped.
// In dev, the protocol paths go to the reference server, which keeps the page and the API on
// one origin. Set SERVER_URL if the server is not on port 3000.
const server = process.env.SERVER_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    fs: { allow: ['../../..'] },
    proxy: { '/tables': { target: server, changeOrigin: true } },
  },
});
