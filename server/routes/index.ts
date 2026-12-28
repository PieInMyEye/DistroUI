import type { Express, Request, Response } from 'express';
import type { AppStore } from '../store.ts';
import { createExcelRouter } from './excel.ts';
import { createFilesRouter } from './files.ts';
import { createLettersRouter } from './letters.ts';
import { createRecordsRouter } from './records.ts';
import { createSearchRouter } from './search.ts';

export function registerRoutes(app: Express, store: AppStore): void {
  app.use(createRecordsRouter(store));
  app.use(createLettersRouter(store));
  app.use(createFilesRouter(store));
  app.use(createSearchRouter(store));
  app.use(createExcelRouter(store));

  // Server-Sent Events for live updates after Excel imports / edits / refreshes
  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('event: ready\ndata: {}\n\n');
    store.addSseClient(res);

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
        store.removeSseClient(res);
      }
    }, 15_000);

    req.on('close', () => {
      clearInterval(keepalive);
      store.removeSseClient(res);
    });
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ detail: 'API endpoint not found.' });
  });
}
