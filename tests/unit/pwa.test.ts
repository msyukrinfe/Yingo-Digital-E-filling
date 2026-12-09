import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { isSensitivePwaRequest } from '../../src/utils/pwaSecurity';

describe('PWA Security & Asset Integrity (Zero Cost Hosting)', () => {
  it('excludes Firestore, Auth, /api/, Google Drive, Cloudflare Workers, and PDFs from SW caching', () => {
    const blockedUrls = [
      'https://firestore.googleapis.com/v1/projects/yingo-e-filling/databases/(default)/documents',
      'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword',
      'https://securetoken.googleapis.com/v1/token',
      'https://yingo-saraban-edge-api.example.workers.dev/api/health',
      'https://drive.google.com/uc?id=12345',
      'https://www.googleapis.com/drive/v3/files',
      'https://yingo-e-filling.web.app/__/auth/handler',
      'https://yingo-saraban.vercel.app/api/health',
      'https://yingo-saraban.vercel.app/api/drive/download?storagePath=gdrive%3A%2F%2Fabc',
      'https://yingo-saraban.vercel.app/docs/official-memo.PDF',
    ];

    for (const raw of blockedUrls) {
      expect(isSensitivePwaRequest(new URL(raw))).toBe(true);
    }

    const allowedStaticUrls = [
      'https://yingo-saraban.vercel.app/',
      'https://yingo-saraban.vercel.app/icons/icon-192x192.png',
      'https://yingo-saraban.vercel.app/offline.html',
      'https://fonts.googleapis.com/css2?family=Noto+Sans+Thai',
    ];

    for (const raw of allowedStaticUrls) {
      expect(isSensitivePwaRequest(new URL(raw))).toBe(false);
    }
  });

  it('has all required PWA icons, favicon, and offline fallback HTML in public/', () => {
    const root = process.cwd();
    const requiredFiles = [
      'public/icons/icon-192x192.png',
      'public/icons/icon-512x512.png',
      'public/icons/icon-maskable-192x192.png',
      'public/icons/icon-maskable-512x512.png',
      'public/icons/apple-touch-icon.png',
      'public/icons/favicon-32x32.png',
      'public/icons/favicon-16x16.png',
      'public/favicon.ico',
      'public/offline.html',
    ];

    for (const rel of requiredFiles) {
      const fullPath = path.join(root, rel);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(100);
    }

    const offlineHtml = fs.readFileSync(path.join(root, 'public/offline.html'), 'utf8');
    expect(offlineHtml).toContain('ไม่สามารถเชื่อมต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
  });

  it('configures vercel.json and firebase.json with strict headers, daily cron, and negative-lookahead SPA rewrite excluding /api/', () => {
    const root = process.cwd();
    const vercelJson = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
      crons: Array<{ path: string; schedule: string }>;
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      rewrites: Array<{ source: string; destination: string }>;
    };

    expect(vercelJson.crons).toContainEqual({ path: '/api/notifications', schedule: '0 1 * * *' });
    const apiHeader = vercelJson.headers.find((h) => h.source === '/api/(.*)');
    expect(apiHeader?.headers).toContainEqual({ key: 'Cache-Control', value: 'no-store, max-age=0' });

    const swHeader = vercelJson.headers.find((h) => h.source === '/sw.js');
    expect(swHeader?.headers).toContainEqual({ key: 'Service-Worker-Allowed', value: '/' });
    expect(swHeader?.headers).toContainEqual({
      key: 'Cache-Control',
      value: 'no-cache, no-store, must-revalidate',
    });

    expect(vercelJson.rewrites.length).toBe(1);
    expect(vercelJson.rewrites[0].destination).toBe('/index.html');
    expect(vercelJson.rewrites[0].source).toContain('(?!api/|sw');

    const fbJson = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')) as {
      storage?: unknown;
      functions?: unknown;
      hosting: { public: string };
    };
    expect(fbJson.storage).toBeUndefined();
    expect(fbJson.functions).toBeUndefined();
    expect(fbJson.hosting.public).toBe('dist');
  });
});
