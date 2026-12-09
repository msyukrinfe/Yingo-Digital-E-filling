# รายงานสถานะการพัฒนา (Development Status Report — Firebase + Vercel / Cloudflare + Google Drive API v3)

**เวอร์ชัน:** 2.0.0 (Zero Cost Edition — No GAS)  
**สถานะรวม:** Refactor สถาปัตยกรรมเสร็จสมบูรณ์ — ยกเลิก Google Apps Script (`gas/`) ทั้งหมด และเปลี่ยนมาใช้ **Vercel Functions (Node.js 22 + `firebase-admin`) / Local Express (`server.ts`) + Cloudflare Workers Free Adapter + Google Drive API v3 (OAuth 2.0)** พร้อม Chunked Resumable Upload (`2 MiB` / สูงสุด `20 MiB`) และ Range Streaming Download (`3 MiB`)

## สรุปการปรับปรุงสถาปัตยกรรม
1. **ถอด Google Apps Script (`gas/*.gs`) ออก 100%** — ไม่มีไฟล์ `.gs`, ไม่มี `script.google.com` ใน CSP หรือ Service Worker Exclusion List
2. **Backend API มาตรฐาน (`api/` + `server/` + `server.ts`)**:
   - จำนวน **10 Serverless Functions** ใต้ `api/` (อยู่ในเกณฑ์ Vercel Hobby <= 12 Functions) และใช้โมดูลร่วมจาก `server/`
   - Local development รันผ่าน Express (`server.ts` พอร์ต `3000`) พร้อม Vite middleware
   - เก็บ `driveSessionUri` ฝั่ง Server เท่านั้นในคอลเลกชัน `upload_sessions` (`allow read, write: if false;` ใน `firestore.rules`)
3. **Chunked Upload & Range Streaming Download (`20 MiB` PDF Support)**:
   - Upload แบ่ง Binary Chunk **`2 MiB`** ผ่าน `PUT /api/drive/chunk` (ปลอดภัยต่ำกว่า 4.5 MB limit ของ Vercel) พร้อมปุ่ม Cancel/Resume และ Retry 3 ครั้ง
   - Download ใช้ `GET /api/drive/download` แบบ HTTP Range **`<= 3 MiB/slice`**
4. **Cloudflare Workers Free Edge Adapter (`cloudflare-worker/`)**:
   - อัปเกรดจาก GAS Proxy เดิมเป็น Edge Backend แบบ Standalone ด้วย Web Crypto (`crypto.subtle`) + Firestore REST + Drive API v3 + FCM HTTP v1 + Cron Triggers เพื่อรองรับการ Deploy ฟรีของหน่วยงานราชการที่ไม่ติดข้อจำกัด Personal Use ของ Vercel Hobby
5. **Configuration-Required UX Guard**:
   - หากยังไม่ได้ตั้งค่า Server Env Vars (`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `GOOGLE_DRIVE_*`), `/api/health` รายงานตัวแปรที่ขาดชัดเจน และ Admin Monitor แสดงแบนเนอร์แจ้งเตือนโดยไม่ทำให้ระบบอ่านข้อมูลล่ม

## สิ่งที่ผู้ดูแลระบบต้องตั้งค่าก่อนใช้งาน Production จริง
1. **ตั้งค่า Firebase Service Account** (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) ตาม `docs/FIREBASE_SETUP.md`
2. **ตั้งค่า Google Drive API v3 OAuth 2.0** (`GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`) ตาม `docs/GOOGLE_DRIVE_SETUP.md` (แนะนำ Publish Consent Screen เป็น Production เพื่อป้องกัน Token หมดอายุ 7 วัน)
3. **เลือกแพลตฟอร์ม Deploy ที่ตรงเงื่อนไขหน่วยงาน** ตาม `docs/DEPLOYMENT.md` (Vercel สำหรับทดสอบ/ส่วนตัว หรือ Cloudflare Pages + Workers Free สำหรับหน่วยงานราชการ 0 บาท)
4. **ตรวจสอบผลการทดสอบจริงใน `docs/TEST_PLAN.md`**: การเรียก Google Drive API จริงและ Firebase Admin Transaction จริงยังระบุสถานะ `BLOCKED` / `NOT_RUN` จนกว่าผู้ดูแลระบบจะใส่ Secrets ใน Environment จริง
