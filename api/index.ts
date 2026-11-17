import type { IncomingMessage, ServerResponse } from 'http';
import { app } from '../server/app.js';

export default function handler(req: IncomingMessage & { url?: string }, res: ServerResponse) {
  const rawUrl = req.url || '/';
  if (rawUrl === '/' || rawUrl === '') {
    req.url = '/api/status';
  } else if (!rawUrl.startsWith('/api')) {
    req.url = `/api${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`;
  }
  return app(req as any, res as any);
}
