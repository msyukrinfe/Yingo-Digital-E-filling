import 'dotenv/config';
import express from 'express';
import path from 'path';
import healthHandler from './api/health/index';
import authHandler from './api/auth/index';
import numberingHandler from './api/numbering/index';
import documentsHandler from './api/documents/index';
import tasksHandler from './api/tasks/index';
import notificationsHandler from './api/notifications/index';
import driveSessionHandler from './api/drive/session';
import driveChunkHandler from './api/drive/chunk';
import driveDownloadHandler from './api/drive/download';
import driveAdminHandler from './api/drive/admin';
import type { ApiRequest, ApiResponse } from './server/http';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Raw binary parser specifically for chunked Google Drive uploads (never Base64 or JSON)
app.put(
  '/api/drive/chunk',
  express.raw({ type: '*/*', limit: '3mb' }),
  (req, res) => {
    void driveChunkHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
  }
);
app.get('/api/drive/chunk', (req, res) => {
  void driveChunkHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.delete('/api/drive/chunk', (req, res) => {
  void driveChunkHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});

app.use('/api', express.json({ limit: '2mb' }));

app.all('/api/health', (req, res) => {
  void healthHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/auth', (req, res) => {
  void authHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/numbering', (req, res) => {
  void numberingHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/documents', (req, res) => {
  void documentsHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/tasks', (req, res) => {
  void tasksHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/notifications', (req, res) => {
  void notificationsHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/drive/session', (req, res) => {
  void driveSessionHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/drive/download', (req, res) => {
  void driveDownloadHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});
app.all('/api/drive/admin', (req, res) => {
  void driveAdminHandler(req as unknown as ApiRequest, res as unknown as ApiResponse);
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`YINGO E-SARABAN DIGITAL server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
