/**
 * DistroBGC server entry point.
 * Serves the modular Express API + Vite dev middleware (or built web/dist)
 * on port 3000 (0.0.0.0).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { registerRoutes } from './server/routes/index.ts';
import { AppStore } from './server/store.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.join(__dirname, 'web');
const WEB_DIST = path.join(WEB_ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

const store = new AppStore();
const app = express();

app.use(express.json({ limit: '4mb' }));
registerRoutes(app, store);

async function start(): Promise<void> {
  if (!IS_PROD) {
    const vite = await createViteServer({
      configFile: path.join(WEB_ROOT, 'vite.config.ts'),
      root: WEB_ROOT,
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(WEB_DIST, 'index.html'));
    });
  } else {
    app.get('*', (_req, res) => {
      res.status(503).send('Web build missing. Run `npm run build` first.');
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(
      `DistroBGC ready on http://${HOST}:${PORT} (${store.records.length} records, ${store.letters.length} letters, ${store.files.length} files)`,
    );
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
