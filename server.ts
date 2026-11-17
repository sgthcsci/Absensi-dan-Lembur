import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { connectMongo } from './server/db.js';
import { app } from './server/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = parseInt(process.env.PORT || '3000', 10);

// Start database connection with automatic retry if transient failure occurs
async function initMongoWithRetry() {
  try {
    await connectMongo();
  } catch (err: any) {
    console.error('[Server] Gagal menginisialisasi koneksi MongoDB Atlas, mencoba ulang 3 detik lagi:', err.message);
    setTimeout(() => {
      void initMongoWithRetry();
    }, 3000);
  }
}

async function startServer() {
  void initMongoWithRetry();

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

if (!process.env.VERCEL) {
  void startServer();
}

export default app;
