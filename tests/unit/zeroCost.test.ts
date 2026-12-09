import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|gs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe('Zero Cost Edition Architecture Guards (Firebase + Vercel / Cloudflare + Google Drive API v3)', () => {
  it('has zero @google/genai, firebase/storage, or firebase/functions imports in package.json and src/', () => {
    const root = process.cwd();
    const pkgRaw = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@google/genai']).toBeUndefined();
    expect(pkg.dependencies?.['firebase-admin']).toBeDefined();
    expect(pkg.scripts?.dev).toBe('tsx server.ts');

    const srcFiles = walkFiles(path.join(root, 'src'));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/from\s+['"]firebase\/storage['"]/);
      expect(content).not.toMatch(/from\s+['"]firebase\/functions['"]/);
      expect(content).not.toMatch(/from\s+['"]@google\/genai['"]/);
      expect(content).not.toContain('script.google.com');
    }
  });

  it('removed all Google Apps Script (.gs), Blaze Cloud Storage, and Firebase Cloud Functions files', () => {
    const root = process.cwd();
    expect(fs.existsSync(path.join(root, 'gas'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'storage.rules'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'functions/src/index.ts'))).toBe(false);

    const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(envExample).toContain('VITE_BACKEND_API_URL=');
    expect(envExample).toContain('FIREBASE_CLIENT_EMAIL=');
    expect(envExample).toContain('GOOGLE_DRIVE_REFRESH_TOKEN=');
    expect(envExample).not.toContain('VITE_FIREBASE_PRIVATE_KEY');
    expect(envExample).not.toContain('VITE_GOOGLE_DRIVE_REFRESH_TOKEN');
  });

  it('stays within Vercel Hobby 12-function cap (exact 10 endpoints), enforces server-only upload_sessions, and configures all 10 Drive folders', () => {
    const root = process.cwd();
    const apiFiles = walkFiles(path.join(root, 'api'));
    expect(apiFiles.length).toBeLessThanOrEqual(12);
    expect(apiFiles.length).toBe(10);

    const serverConfig = fs.readFileSync(path.join(root, 'server/config.ts'), 'utf8');
    const expectedFolders = [
      '01 หนังสือรับ',
      '02 หนังสือส่ง',
      '03 คำสั่งสถานศึกษา',
      '04 หนังสือรับรอง',
      '05 วุฒิบัตร',
      '06 เกียรติบัตร',
      '07 หนังสือฉบับเกษียน',
      '08 หลักฐานการปฏิบัติงาน',
      '09 เอกสารอื่น ๆ',
      'System Backup',
    ];
    for (const folder of expectedFolders) {
      expect(serverConfig).toContain(folder);
    }

    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    expect(rules).toMatch(/match\s+\/upload_sessions\/\{sessionId\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;/);

    const cfWorker = fs.readFileSync(path.join(root, 'cloudflare-worker/worker.js'), 'utf8');
    expect(cfWorker).not.toContain('GAS_WEB_APP_URL');
    expect(cfWorker).not.toContain('script.google.com');
  });
});
