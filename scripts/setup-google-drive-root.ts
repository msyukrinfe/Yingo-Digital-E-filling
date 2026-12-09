#!/usr/bin/env tsx
/**
 * YINGO E-SARABAN DIGITAL — Google Drive Root Folder Setup Script (Zero Cost Edition)
 *
 * ใช้สำหรับสร้างหรือเลือก Root Folder บน Google Drive ภายใต้ OAuth 2.0 Scope ขั้นต่ำ:
 *   https://www.googleapis.com/auth/drive.file
 *
 * คำสั่งใช้งาน:
 *   npm run setup:drive                       # สร้าง/ตรวจสอบโฟลเดอร์หลัก YINGO E-SARABAN DIGITAL + 10 โฟลเดอร์ย่อย
 *   npm run setup:drive -- --list             # แสดงรายชื่อโฟลเดอร์ที่ Token ปัจจุบันเข้าถึงได้
 *   npm run setup:drive -- --folder-id=<ID>   # ตรวจสอบสิทธิ์และสร้าง 10 โฟลเดอร์ย่อยในโฟลเดอร์ที่ระบุ
 *
 * หมายเหตุด้านความปลอดภัย:
 *   - สคริปต์นี้ไม่แสดงค่า GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN หรือ Access Token บนหน้าจอ
 *   - ห้าม Commit ไฟล์ .env หรือ .env.local ลง GitHub เด็ดขาด
 */

import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { DRIVE_SUBFOLDER_NAMES, ROOT_DRIVE_FOLDER_NAME } from '../server/config';

const rootDir = process.cwd();
const envLocalPath = path.resolve(rootDir, '.env.local');
const envPath = path.resolve(rootDir, '.env');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

interface DriveFolderItem {
  id: string;
  name: string;
  parents?: string[];
}

function parseCliArgs(argv: string[]) {
  const listMode = argv.includes('--list');
  const createMode = argv.includes('--create');
  const folderArg = argv.find((a) => a.startsWith('--folder-id='));
  const folderId = folderArg
    ? folderArg.slice('--folder-id='.length).trim()
    : (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();
  return { listMode, createMode, folderId };
}

function escapeQueryLiteral(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function exchangeRefreshToken(): Promise<string> {
  const clientId = (process.env.GOOGLE_DRIVE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.GOOGLE_DRIVE_REFRESH_TOKEN || '').trim();

  const missing: string[] = [];
  if (!clientId) missing.push('GOOGLE_DRIVE_CLIENT_ID');
  if (!clientSecret) missing.push('GOOGLE_DRIVE_CLIENT_SECRET');
  if (!refreshToken) missing.push('GOOGLE_DRIVE_REFRESH_TOKEN');

  if (missing.length > 0) {
    console.error('❌ ยังไม่ได้กำหนดค่า Environment Variables สำหรับ Google Drive API:');
    console.error(`   ขาดตัวแปร: ${missing.join(', ')}`);
    console.error('   วิธีแก้ไข: ตั้งค่าใน .env.local ชั่วคราว (ห้าม Commit ลง Git) หรือ export ใน Terminal แล้วรันซ้ำ');
    console.error('   ดูคู่มือขอ Refresh Token ได้ใน docs/GOOGLE_DRIVE_SETUP.md');
    process.exit(1);
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const json = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!resp.ok || !json.access_token) {
    console.error(
      `❌ ไม่สามารถขอ Access Token จาก Google OAuth 2.0 ได้: ${json.error_description || json.error || `HTTP ${resp.status}`}`
    );
    if (/invalid_grant|expired|revoked/i.test(String(json.error || ''))) {
      console.error(
        '   คำแนะนำ: หาก OAuth Consent Screen อยู่ในโหมด External Testing Refresh Token จะหมดอายุทุก 7 วัน กรุณากด Publish App (In Production) แล้วขอ Refresh Token ใหม่'
      );
    }
    process.exit(1);
  }

  return json.access_token;
}

async function checkGrantedScopes(accessToken: string): Promise<string[]> {
  try {
    const resp = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as { scope?: string };
    return String(json.scope || '')
      .split(/\s+/)
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function listAccessibleFolders(accessToken: string): Promise<DriveFolderItem[]> {
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', "mimeType = 'application/vnd.google-apps.folder' and trashed = false");
  url.searchParams.set('fields', 'files(id,name,parents)');
  url.searchParams.set('pageSize', '100');

  const resp = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`ไม่สามารถอ่านรายการโฟลเดอร์ได้ (HTTP ${resp.status}): ${errText}`);
  }
  const json = (await resp.json()) as { files?: DriveFolderItem[] };
  return json.files || [];
}

async function verifyFolderReadable(accessToken: string, folderId: string): Promise<DriveFolderItem> {
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,trashed`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!resp.ok) {
    throw new Error(
      `ไม่สามารถเข้าถึงโฟลเดอร์ ID "${folderId}" ได้ (HTTP ${resp.status}) — ภายใต้ scope drive.file แอปจะเข้าถึงได้เฉพาะโฟลเดอร์ที่สร้างโดย OAuth Client ID เดียวกันเท่านั้น`
    );
  }
  const meta = (await resp.json()) as { id: string; name: string; mimeType?: string; trashed?: boolean };
  if (meta.mimeType !== 'application/vnd.google-apps.folder' || meta.trashed) {
    throw new Error(`ID "${folderId}" ไม่ใช่โฟลเดอร์ Google Drive ที่ใช้งานได้`);
  }
  return { id: meta.id, name: meta.name };
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<{ id: string; created: boolean }> {
  const parentClause = parentId
    ? `'${escapeQueryLiteral(parentId)}' in parents and `
    : "'root' in parents and ";
  const q = `${parentClause}mimeType = 'application/vnd.google-apps.folder' and name = '${escapeQueryLiteral(
    name
  )}' and trashed = false`;

  const searchUrl = new URL('https://www.googleapis.com/drive/v3/files');
  searchUrl.searchParams.set('q', q);
  searchUrl.searchParams.set('fields', 'files(id,name)');
  searchUrl.searchParams.set('pageSize', '1');

  const searchResp = await fetch(searchUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (searchResp.ok) {
    const searchJson = (await searchResp.json()) as { files?: Array<{ id: string }> };
    if (searchJson.files && searchJson.files.length > 0) {
      return { id: searchJson.files[0].id, created: false };
    }
  }

  const createResp = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });

  if (!createResp.ok) {
    const errText = await createResp.text();
    throw new Error(`สร้างโฟลเดอร์ "${name}" ไม่สำเร็จ (HTTP ${createResp.status}): ${errText}`);
  }

  const created = (await createResp.json()) as { id: string };
  return { id: created.id, created: true };
}

async function main() {
  const { listMode, createMode, folderId } = parseCliArgs(process.argv.slice(2));
  console.log('🔐 กำลังตรวจสอบ OAuth 2.0 Refresh Token (ไม่มีการแสดงค่า Secret บนหน้าจอ)...');

  const accessToken = await exchangeRefreshToken();
  const scopes = await checkGrantedScopes(accessToken);

  const hasDriveFile = scopes.includes('https://www.googleapis.com/auth/drive.file');
  const hasFullDrive = scopes.includes('https://www.googleapis.com/auth/drive');
  console.log(
    `✅ ตรวจสอบ OAuth Token สำเร็จ · Scope: ${
      hasDriveFile ? 'drive.file (แนะนำ · สิทธิ์ขั้นต่ำ)' : hasFullDrive ? 'drive (Full Scope)' : scopes.join(', ') || 'ไม่ทราบ'
    }`
  );

  if (listMode) {
    const folders = await listAccessibleFolders(accessToken);
    console.log(`\n📁 โฟลเดอร์ที่ Token ปัจจุบันเข้าถึงได้ (${folders.length} รายการ):`);
    if (folders.length === 0) {
      console.log('   (ยังไม่มีโฟลเดอร์ — รัน `npm run setup:drive` เพื่อสร้างโฟลเดอร์หลัก YINGO E-SARABAN DIGITAL อัตโนมัติ)');
    } else {
      for (const f of folders) {
        console.log(`   - ${f.name}  [ID: ${f.id}]`);
      }
      console.log('\n💡 ต้องการเลือกโฟลเดอร์เดิมเป็น Root ให้รัน: npm run setup:drive -- --folder-id=<ID>');
    }
    return;
  }

  let rootFolderId = '';
  let rootFolderName = ROOT_DRIVE_FOLDER_NAME;

  if (folderId && !createMode) {
    const verified = await verifyFolderReadable(accessToken, folderId);
    rootFolderId = verified.id;
    rootFolderName = verified.name;
    console.log(`\n📂 ใช้โฟลเดอร์หลักที่มีอยู่แล้ว: "${rootFolderName}" (ID: ${rootFolderId})`);
  } else {
    const res = await findOrCreateFolder(accessToken, ROOT_DRIVE_FOLDER_NAME);
    rootFolderId = res.id;
    console.log(
      `\n📂 ${res.created ? 'สร้างโฟลเดอร์หลักใหม่' : 'พบโฟลเดอร์หลักเดิม'}: "${ROOT_DRIVE_FOLDER_NAME}" (ID: ${rootFolderId})`
    );
  }

  console.log('\n🗂️  กำลังตรวจสอบและสร้างโฟลเดอร์ย่อย 10 หมวดหมู่:');
  for (const subName of DRIVE_SUBFOLDER_NAMES) {
    const sub = await findOrCreateFolder(accessToken, subName, rootFolderId);
    console.log(`   ${sub.created ? '🆕 สร้างใหม่' : '✔ พบแล้ว '}  ${subName}  -> ${sub.id}`);
  }

  console.log('\n✅ ตั้งค่าโครงสร้าง Google Drive เสร็จสมบูรณ์');
  console.log('----------------------------------------------------------------------');
  console.log('นำค่าด้านล่างไปตั้งค่าใน Vercel / Production Server Environment Variables:');
  console.log(`GOOGLE_DRIVE_ROOT_FOLDER_ID=${rootFolderId}`);
  console.log('----------------------------------------------------------------------');
}

main().catch((err) => {
  console.error('❌ เกิดข้อผิดพลาด:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
