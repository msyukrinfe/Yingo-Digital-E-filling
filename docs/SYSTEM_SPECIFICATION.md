# System Specification & Feature Traceability Matrix (Zero Cost Edition)

**ระบบ:** YINGO E-SARABAN DIGITAL — ศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งอ  
**เขตเวลา & ปฏิทิน:** `Asia/Bangkok` แสดงผลปีพุทธศักราช (พ.ศ. = ค.ศ. + 543)  
**ปีงบประมาณราชการไทย:** 1 ตุลาคม – 30 กันยายน (เดือน ต.ค.–ธ.ค. จัดอยู่ในปีงบประมาณ `พ.ศ. + 1`)

## สถาปัตยกรรม Zero Cost Edition (0 บาท)
1. **Frontend SPA & PWA**: React 19, TypeScript, Vite, React Router v7, Tailwind CSS v4, Zod, Recharts, SheetJS (`xlsx`), PDF.js (`pdfjs-dist`), `pdf-lib` โฮสต์บน **Vercel / Cloudflare Pages / Firebase Hosting Spark**
2. **Firebase Services (Spark Plan Only)**:
   - **Authentication**: Email/Password และ Google Sign-In พร้อมการตรวจ `email_verified` และประตูสถานะบัญชี (`PENDING_APPROVAL`, `ACTIVE`, `REJECTED`, `SUSPENDED`)
   - **Cloud Firestore**: ฐานข้อมูลหลัก 26 คอลเลกชัน (รวม `system_usage_daily`, `backup_records`, และ `upload_sessions` ที่ล็อก `allow read, write: if false;` ให้ใช้ได้เฉพาะฝั่ง Server) ไม่มีข้อมูลจำลอง
   - **Unified PWA & FCM Web Push**: `vite-plugin-pwa` (`injectManifest`) รวม Unified Service Worker (`src/sw.ts`) ที่ Scope `/` ร่วมกับ FCM HTTP v1 Web Push
3. **Backend API (`/api/*` บน Node.js 22 / Vercel Functions หรือ `cloudflare-worker/` Edge Adapter) + Google Drive API v3 (OAuth 2.0)**:
   - ยกเลิก Google Apps Script ทั้งหมด (0 ไฟล์ `.gs`)
   - Verify Firebase ID Token (`verifyIdToken(token, true)`) + ตรวจ Role & Status จริงใน `users/{uid}` ทุกคำขอ
   - เก็บไฟล์ Private ในโฟลเดอร์ `YINGO E-SARABAN DIGITAL` (10 โฟลเดอร์ย่อย) รองรับไฟล์สูงสุด **`20 MiB`** ผ่าน **2 MiB Chunked Resumable Upload** และ **3 MiB HTTP Range Streaming Download** พร้อม SHA-256 Deduplication
4. **System Resource Monitor & Quota Guard**:
   - ติดตามจำนวนเอกสาร, ขนาดไฟล์แนบ, คำขอ Backend รายวัน, สถานะ Configuration Env, และบังคับใช้เกณฑ์ `70% / 85% / 95% / 100%`

## Feature Traceability Matrix
| Module | Features | Implementation Files |
|---|---|---|
| Auth & Gate | Login, Register -> PENDING, Email Verify, Google Sign-In, Admin role update API | `src/features/auth/AuthPage.tsx`, `AccountStatusGate.tsx`, `api/auth/index.ts`, `src/services/auth.service.ts` |
| Backend & Drive v3 | 10 Serverless Functions + Express `server.ts` + Cloudflare Edge Adapter, 2 MiB Chunked Upload, 3 MiB Range Streaming, SHA-256 dedup | `api/*.ts`, `server/*.ts`, `server.ts`, `cloudflare-worker/worker.js`, `src/services/backend.service.ts`, `storage.service.ts`, `quota.service.ts` |
| PWA Core | Manifest, 8 Icon Assets, Unified SW (`injectManifest`), Offline Guard & `/offline.html`, Install UI + iOS Guide, Update Banner, App Badging API | `vite.config.ts`, `src/sw.ts`, `src/contexts/PWAContext.tsx`, `src/components/pwa/*`, `public/offline.html`, `vercel.json`, `firebase.json` |
| M01 Dashboard | Live KPI cards, charts by type & department, pending tasks | `src/features/dashboard/DashboardPage.tsx` |
| M02 Inbound | Atomic numbering (auto/manual), director proposal, cancel with reason | `src/features/inbound/InboundPage.tsx`, `api/numbering/index.ts`, `src/services/documents.service.ts` |
| M02+ PDF Endorsement | Digital handwritten endorsement (14 tools, Pointer Events, Pen-Only mode, PDF.js + pdf-lib export, 20 MiB Drive chunked save, signature warning) | `src/components/endorsement/PdfEndorsementWorkspace.tsx`, `PdfAnnotationCanvas.tsx`, `AnnotatedPdfModal.tsx`, `src/services/endorsement.service.ts`, `pdfExport.service.ts`, `src/utils/pdfCoordinates.ts` |
| M03 Outbound | Reserve number, upload versions, verify/dispatch, link inbound | `src/features/outbound/OutboundPage.tsx` |
| M04 Orders | Order reserve/attach/verify/archive, amend prior order | `src/features/orders/OrdersPage.tsx` |
| M05 Certificates | Official certificate register with signer/operator metadata | `src/features/certificates/CertificatesPage.tsx` |
| M06 Diplomas/Awards | Isolated `DIPLOMA` (`วบ.ยอ.`) & `AWARD` (`กบ.ยอ.`), batch range + Excel import | `src/features/diplomas/DiplomasPage.tsx`, `src/utils/export.ts` |
| M07 Tasks | Assign, acknowledge, progress 0–100%, submit, revision, approve, view annotated PDF | `src/features/tasks/TasksPage.tsx`, `api/tasks/index.ts`, `src/services/tasks.service.ts` |
| M08 Archive | Cross-register digital search by fiscal year, dept, status, keyword | `src/features/archive/ArchivePage.tsx` |
| M09 Staff Directory | Personnel directory & work status lookup | `src/features/staff/StaffDirectoryPage.tsx` |
| M10 Reports & Export | A4 Print register + formula-safe CSV/XLSX export | `src/features/reports/ReportsPage.tsx`, `src/utils/export.ts` |
| M11 Notifications | Real-time inbox + Unified Web Push toggle (FCM HTTP v1 via `/api/notifications`) + App Badging sync | `src/features/notifications/NotificationsPage.tsx`, `api/notifications/index.ts`, `src/services/messaging.service.ts` |
| M12 Admin & Monitor | User approval/roles, 6 numbering policies, fiscal years, depts, audit logs, **System Resource Monitor & Missing Env Banner** | `src/features/administration/AdminPage.tsx`, `src/services/bootstrap.service.ts`, `src/services/quota.service.ts` |
