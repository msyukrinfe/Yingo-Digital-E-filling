# รายงานการตรวจสอบ Dependency และบริการที่ถอดออก (Dependency & Zero-Cost Audit)

| ลำดับ | รายการที่ตรวจพบ / ถอดออก | ตำแหน่งเดิม | เหตุผลตามนโยบาย 0 บาท | การทดแทนในสถาปัตยกรรมปัจจุบัน |
|---|---|---|---|---|
| 1 | Google Apps Script (`gas/*.gs`, `appsscript.json`) | `gas/`, `src/utils/pwaSecurity.ts`, `firebase.json` | ต้องการลดความหน่วง 302 Redirect/V8 limit 6 นาที และข้อจำกัดเพดาน Base64 `10 MiB` | **ถอดออก 100%** แทนที่ด้วย **Vercel Functions (`api/` + `server/`)** และ **Cloudflare Workers Free (`cloudflare-worker/`)** |
| 2 | `firebase/storage` (`getStorage`, `storage.rules`) | `src/services/firebase.ts`, `firebase.json` | โปรเจกต์ใหม่บน Firebase มักบังคับ Blaze Plan เพื่อใช้ Cloud Storage | **ถอดออกทั้งหมด** ใช้ **Google Drive API v3 (OAuth 2.0 Private)** ผ่าน Chunked Resumable Upload (2 MiB chunk, สูงสุด 20 MiB) |
| 3 | `firebase/functions` (`functions/`, Cloud Scheduler) | `functions/src/index.ts`, `.env.example` | Cloud Functions (Node/Cloud Run) และ Cloud Scheduler บังคับ Blaze Plan + Billing | **ถอดออกทั้งหมด** ย้ายไป `/api/*` (Node 22 `firebase-admin`) + Cron `/api/notifications` |
| 4 | `@google/genai` | `package.json` | ไม่จำเป็นต่อระบบสารบรรณและอาจก่อให้เกิดค่าใช้จ่าย API | **ถอดออกทั้งหมด** |
| 5 | Blaze Cloud Storage Export / PITR | `src/features/administration/AdminPage.tsx` | ต้องเปิด Billing | ใช้ JSON Backup Snapshot ลงโฟลเดอร์ `System Backup` ใน Google Drive |
| 6 | Wildcard CORS (`*`) & การเก็บ OAuth Token ใน Browser | — | เสี่ยงต่อ CSRF และ Token รั่วไหล | ล็อก CORS ด้วย `ALLOWED_ORIGINS` และเก็บ Drive Refresh Token / `driveSessionUri` ฝั่ง Server เท่านั้น |

## รายการแพ็กเกจและบริการที่ใช้จริง (0 บาท)
1. **Firebase Spark Plan**: Authentication, Cloud Firestore (`(default)` หรือ `ai-studio-*`), `firebase-admin` (Server-side SDK ไม่เสียค่าใช้จ่ายเพิ่มเมื่อใช้กับ Auth/Firestore ภายในโควตา Spark)
2. **Google Drive API v3 (OAuth 2.0)**: จัดเก็บไฟล์ Private สูงสุด 15 GB (บัญชีฟรี) หรือตามโควตา Google Workspace ของหน่วยงาน
3. **GitHub Private Repository + Vercel Hobby / Cloudflare Pages & Workers Free**: Hosting + Serverless Backend + Cron (ดูเงื่อนไข Vercel Hobby TOS สำหรับภาครัฐใน `docs/DEPLOYMENT.md`)
4. **Firebase Cloud Messaging (FCM HTTP v1 API)**: Web Push Notification ฟรีไม่จำกัดข้อความ
