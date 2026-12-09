# แผนและผลลัพธ์การทดสอบ (Test Plan & Honest Execution Matrix)

สถานะการทดสอบแยกตามหลักฐานการรันจริง:
- **PASS**: ทดสอบและรันผ่านจริงในสภาพแวดล้อมปัจจุบัน พร้อมหลักฐาน/ค่าที่วัดได้จริง
- **BLOCKED**: ยังรันจริงไม่ได้ในสภาพแวดล้อมปัจจุบัน เนื่องจากยังไม่ได้ใส่ Server Secrets (`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `GOOGLE_DRIVE_*`) หรือยังไม่ได้เชื่อมต่ออินเทอร์เน็ตภายนอกไปยังบัญชี Drive/Vercel จริง
- **NOT_RUN**: เตรียมสคริปต์/ข้อกำหนดครบถ้วนแล้ว แต่ยังไม่ได้รันในสภาพแวดล้อมปัจจุบัน (เช่น Emulator/Live Browser/Hardware จริง)

| Test ID | Scope | Method / File | Status | Measured / Evidence Notes |
|---|---|---|---|---|
| `UNIT-ENV-01..05` | ค่าเริ่มต้น `(default)`, `false` (Production), `/api`, `yingo-e-filling`, ลำดับความสำคัญ `VITE_*` เหนือ Preview config, Secret sanitization, Vercel 4.5 MB chunk/slice cap | `tests/unit/envConfig.test.ts` | **PASS** | 5/5 tests passed via `npm test` (`9 ms`) |
| `UNIT-DATE-01..04` | ปีงบประมาณ 1 ต.ค.–30 ก.ย., พ.ศ., overdue | `tests/unit/thaiDate.test.ts` | **PASS** | 4/4 tests passed via `npm test` (`36 ms`) |
| `UNIT-SCHEMA-01..06` | Zod validation, path-traversal IDs, classified alert | `tests/unit/schemas.test.ts` | **PASS** | 6/6 tests passed via `npm test` (`24 ms`) |
| `UNIT-EXP-01..02` | CSV/Excel formula injection neutralization (`=+-@`) | `tests/unit/export.test.ts` | **PASS** | 2/2 tests passed via `npm test` (`6 ms`) |
| `UNIT-NUM-01..04` | Period reset, formatting (`วบ.ยอ.`/`กบ.ยอ.`), idempotency hash | `tests/unit/numbering.test.ts` | **PASS** | 4/4 tests passed via `npm test` (`11 ms`) |
| `UNIT-PDF-COORD-01..08` | Normalized PDF coordinates (0°/90°/180°/270°), hit-testing, clamp | `tests/unit/pdfCoordinates.test.ts` | **PASS** | 8/8 tests passed via `npm test` (`10 ms`) |
| `UNIT-PDF-EXP-01..02` | PDF `/Sig` detection & multi-page vector annotation export | `tests/unit/pdfExport.test.ts` | **PASS** | 2/2 tests passed via `npm test` (`109 ms`) |
| `UNIT-PWA-01..03` | PWA sensitive-URL exclusion (`/api/`, Drive, Workers, PDF), 8 icons/offline assets, `vercel.json` negative-lookahead SPA rewrite + headers | `tests/unit/pwa.test.ts` | **PASS** | 3/3 tests passed via `npm test` (`10 ms`) |
| `UNIT-QUOTA-01..03` | เกณฑ์เตือน 70%/85%/95%/100%, Circuit Breaker 95%, เพดาน `20 MiB` Upload / `2 MiB` Chunk / `15,000 req/day` | `tests/unit/quota.test.ts` | **PASS** | 3/3 tests passed via `npm test` (`6 ms`) |
| `UNIT-ZERO-01..03` | ลบ `gas/`, `@google/genai`, `firebase/storage`, `firebase/functions`; ตรวจ 10 endpoints ใต้ `api/` (<= 12), 10 โฟลเดอร์ Drive, `upload_sessions` server-only rule | `tests/unit/zeroCost.test.ts` | **PASS** | 3/3 tests passed via `npm test` (`30 ms`) |
| `UNIT-API-01..03` | `GET /api/health` (`configurationRequired`, zero secret leak), `POST /api/numbering` auth/config guard, `20 MiB` + path-traversal Zod validation | `tests/unit/serverApi.test.ts` | **PASS** | 3/3 tests passed via `npm test` (`17 ms` — รวมทั้งหมด **43/43 tests across 11 files**) |
| `RULES-LINT-01` | Security Rules static & syntax validation + Rules Deploy | `npx eslint firestore.rules` & `DeployRules` RPC | **PASS** | Exit code 0 (`firestore.rules` ไม่ถูกแก้ไขเพิ่มเติมหลัง Deploy) |
| `BUILD-TS-01` | TypeScript strict check (`src/`, `server/`, `api/`, `server.ts`, `scripts/`, `tests/`) + Vite PWA build + Secret scan on `dist/` & `src/` | `tsc --noEmit`, `compile_applet`, `lint_applet`, `grep` scan | **PASS** | 0 errors; `dist/` & `src/` ตรวจไม่พบ Private Keys, Refresh Tokens หรือ Client Secrets |
| `CLI-DRIVE-01` | สคริปต์ตั้งค่า Root Folder (`scripts/setup-google-drive-root.ts`) กรณียังไม่ใส่ OAuth credentials | `npx tsx scripts/setup-google-drive-root.ts` | **PASS** | แจ้งรายการตัวแปรที่ขาด (`GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`) โดยไม่ Crash และไม่แสดง Secret |
| `HTTP-LOCAL-01` | Live Express + Vite server HTTP 200 สำหรับ `/`, `/api/health`, `/api/health?verify=1` และ JSON error ของ `/api/numbering` | `curl` against `http://localhost:3000` | **PASS** | `/` HTTP 200; `/api/health` & `/api/health?verify=1` คืนสถานะ `CONFIGURATION_REQUIRED` พร้อม `disabledPrivilegedActions` และไม่มี Secret; `POST /api/numbering` คืน JSON 401 `MISSING_TOKEN` |
| `LIVE-DRIVE-01..06` | Live Firebase Admin ID token verify, Live Drive Root Folder setup (`npm run setup:drive`), Atomic numbering transaction, 2 MiB chunked upload (สูงสุด 20 MiB), 3 MiB Range download, FCM HTTP v1 outbox, Drive JSON Backup | Live Firebase Admin SDK + Google Drive API v3 OAuth 2.0 | **BLOCKED** | `/api/health?verify=1` รายงาน `CONFIGURATION_REQUIRED` เนื่องจากยังไม่ได้ใส่ `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` ใน Environment นี้ |
| `DEPLOY-PROD-01` | GitHub Private Repo + Vercel Production / Cloudflare Pages + Workers Free live deploy & Cron execution | Live Vercel / Cloudflare Workers | **NOT_RUN** | ต้อง Push ขึ้น GitHub Private Repo และใส่ Environment Variables บน Vercel หรือ `npx wrangler deploy` ใน `cloudflare-worker/` |
| `PWA-05..07, 13` | Physical Android Chrome, iPhone/iPad Safari Add to Home Screen & standalone safe-area/stylus ergonomics | Physical Android, iPhone, iPad hardware | **NOT_RUN** | ต้องทดสอบบนอุปกรณ์จริง |
| `SEC-01..14` | Dirty Dozen + Endorsement + `upload_sessions`/`system_usage_daily`/`backup_records` Firestore Rules Emulator matrix | `tests/rules/firestore.rules.test.ts` | **NOT_RUN** | ต้องรันผ่าน Firebase Emulator Suite (`@firebase/rules-unit-testing`) |
| `HW-STYLUS-01` | Physical Apple Pencil / S Pen / Windows Stylus & Palm Rejection + Large 15–20 MiB PDF render speed | Real tablet hardware | **NOT_RUN** | ต้องทดสอบบนอุปกรณ์จริง (iPadOS / Samsung / Windows Touch) |
