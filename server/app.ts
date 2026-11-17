import express from 'express';
import cors from 'cors';
import { apiRouter } from './api.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  // Mount API routes
  app.use('/api', apiRouter);

  // Fallback image handler for /uploads path (compatibility)
  app.get('/uploads/:filename', (_req, res) => {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#0284c7"/><circle cx="100" cy="75" r="35" fill="#ffffff" opacity="0.95"/><ellipse cx="100" cy="160" rx="60" ry="40" fill="#ffffff" opacity="0.95"/><text x="100" y="190" font-size="10" font-family="sans-serif" font-weight="bold" fill="white" text-anchor="middle">VERIFIED FOTO</text></svg>`
    );
  });

  return app;
}

export const app = createApp();
export default app;
