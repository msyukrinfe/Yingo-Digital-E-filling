# YINGO E-SARABAN DIGITAL (Zero Cost Edition)

ระบบงานสารบรรณดิจิทัลและจัดการเอกสารราชการแบบบูรณาการ สำหรับ **ศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งอ (สกร.ระดับอำเภอยี่งอ)** ออกแบบตามสถาปัตยกรรม **Zero Cost 0 บาท/เดือน** โดยไม่เปิด Firebase Blaze Plan ไม่ใช้ Google Apps Script และไม่ผูกบัตรเครดิต

## เทคโนโลยีหลัก (0 บาท)

- **Frontend & PWA:** React 19, TypeScript, Vite, Tailwind CSS v4, `vite-plugin-pwa`, PDF.js, `pdf-lib`, Recharts, SheetJS (`xlsx`)
- **Database & Authentication:** **Firebase Spark Plan** (Cloud Firestore + Email/Password & Google Sign-In) — โปรเจกต์เป้าหมาย `yingo-e-filling`
- **Trusted Backend & Hosting:**
  - **Primary (Codebase & Local Dev):** **Vercel Functions (10 Endpoints ใน `api/` + `server/` + Express `server.ts`)** ด้วย Node.js 22 + Firebase Admin SDK + Google Drive API v3
  - **Official Government Agency 0 THB Option:** **Cloudflare Pages + Cloudflare Workers Free (`cloudflare-worker/`)** สำหรับการใช้งานจริงของหน่วยงานราชการภายใต้เงื่อนไขฟรี 0 บาท (เนื่องจาก Vercel Hobby จำกัดเฉพาะการใช้งานส่วนตัว/ไม่ใช่เชิงพาณิชย์)
- **Private File Storage:** **Google Drive API v3 (OAuth 2.0)** — โฟลเดอร์ `YINGO E-SARABAN DIGITAL` แยก 10 หมวดหมู่แบบ Private, อัปโหลดแบบแบ่ง **2 MiB Chunked Resumable Upload (สูงสุด 20 MiB/ไฟล์)** และดาวน์โหลดแบบ **3 MiB HTTP Range Streaming**

## โครงสร้างคู่มือสำคัญใน `docs/`

- `docs/ZERO_COST_ARCHITECTURE.md` — ภาพรวมสถาปัตยกรรม Firebase + GitHub + Vercel / Cloudflare Workers + Google Drive API v3
- `docs/DEPENDENCY_AUDIT.md` — รายงานการถอด Google Apps Script, Firebase Storage และ Cloud Functions ที่มีความเสี่ยงเสียค่าใช้จ่าย
- `docs/GOOGLE_DRIVE_SETUP.md` — คู่มือตั้งค่า Google Cloud Console, OAuth Consent Screen, Drive API v3 และ Refresh Token ทีละขั้น
- `docs/FIREBASE_SETUP.md` — คู่มือตั้งค่า Firebase Spark Plan และ Firebase Admin SDK Private Key
- `docs/DEPLOYMENT.md` — คู่มือ GitHub Private Repo, Vercel Functions, เงื่อนไข Vercel Hobby TOS และทางเลือก Cloudflare Pages + Workers Free
- `docs/BACKEND_API.md` — รายละเอียด `/api/*` Endpoints (10 Functions) และสัญญา JSON/Binary Streaming
- `docs/FREE_QUOTA_POLICY.md` — นโยบายคุมโควตาฟรี 70% / 85% / 95% / 100% และ Circuit Breaker
- `docs/BACKUP_RECOVERY.md` — คู่มือสำรองและกู้คืนข้อมูล JSON Snapshot ลง Google Drive (`System Backup`)
- `docs/TEST_PLAN.md` — ผลลัพธ์การทดสอบจริงตามหลักฐาน (`PASS` / `NOT_RUN` / `BLOCKED`)

## คำสั่งพัฒนาและตรวจสอบคุณภาพ

```bash
npm install
npm run dev          # Express + Vite middlewares + /api/* ที่พอร์ต 3000
npm run typecheck    # TypeScript check (src/, server/, api/, server.ts, tests/)
npx eslint firestore.rules
npm test             # Unit & API validation tests (Vitest)
npm run build        # Production build (dist/ + Unified PWA sw.js)
```
