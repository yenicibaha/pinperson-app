import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import type { Connect, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Development talks to a local server by default, so testing never writes to the
// live leaderboard. Point it elsewhere with VITE_DEV_API=https://...
const TARGET = process.env.VITE_DEV_API || 'http://127.0.0.1:3001';

// The live site serves /map from its own folder; locally it comes from map-data/.
const serveMap = (server: { middlewares: Connect.Server }) => {
  server.middlewares.use('/map', (req, res) => {
    const file = path.join(__dirname, 'map-data', path.basename((req.url ?? '').split('?')[0]));
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
    if (!range || !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
    const [start, end] = [Number(range[1]), Math.min(Number(range[2]), fs.statSync(file).size - 1)];
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${fs.statSync(file).size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
  });
};
const localMap: Plugin = { name: 'local-map', configureServer: serveMap, configurePreviewServer: serveMap };

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react(), localMap],
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: TARGET, changeOrigin: true, secure: true },
      '/portraits': { target: TARGET, changeOrigin: true, secure: true },
      '/health': { target: TARGET, changeOrigin: true, secure: true },
      '/socket.io': { target: TARGET, changeOrigin: true, secure: true, ws: true },
    },
  },
});
