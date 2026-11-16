import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { connectMongo } from './server/db';
import { apiRouter } from './server/api';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = parseInt(process.env.PORT || '3000', 10);

app.set('trust proxy', 1);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Mount API routes
app.use('/api', apiRouter);

// Fallback image handler for /uploads path (compatibility)
app.get('/uploads/:filename', (_req, res) => {
  res.setHeader('Content-Type', 'image/svg+xml');
  res.send(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#0284c7"/><circle cx="100" cy="75" r="35" fill="#ffffff" opacity="0.95"/><ellipse cx="100" cy="160" rx="60" ry="40" fill="#ffffff" opacity="0.95"/><text x="100" y="190" font-size="10" font-family="sans-serif" font-weight="bold" fill="white" text-anchor="middle">VERIFIED FOTO</text></svg>`);
});

// Start database connection in background
connectMongo().catch((err) => {
  console.error('[Server] Gagal menginisialisasi koneksi MongoDB Atlas:', err.message);
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Serve production build from dist
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`[Server] Aplikasi berjalan di http://0.0.0.0:${port}`);
    console.log(`[Server] MongoDB Atlas Cluster: cluster0.8r1jdet.mongodb.net`);
  });
}

startServer();
