# คู่มือ Deploy, Free-Tier Terms Audit & Large PDF Verification (0 บาท)

เอกสารนี้สรุปขั้นตอนการนำ **YINGO E-SARABAN DIGITAL (Zero Cost Edition)** ขึ้นใช้งานจริง พร้อมการตรวจสอบเงื่อนไขผู้ให้บริการ (Terms of Service) และการทดสอบขนาด Payload ก่อนขึ้น Production

---

## 1. Free-Tier Terms of Service Audit (ตรวจสอบก่อนใช้งานจริงของหน่วยงานราชการ)

| บริการ | โควตาฟรี 0 บาท | เงื่อนไขสำคัญสำหรับหน่วยงานภาครัฐ | แนวทางที่แนะนำ |
|---|---|---|---|
| **Firebase Spark Plan** (Auth + Cloud Firestore) | 50,000 Reads / 20,000 Writes / 1 GiB Storage ต่อวัน | ใช้งานฟรีถาวร ไม่ผูกบัตรเครดิต | เหมาะสำหรับ Production ระดับอำเภอ (`yingo-e-filling`) |
| **Google Drive API v3** (`drive.file` scope) | 15 GB (บัญชีฟรี) หรือพื้นที่ Workspace ขององค์กร | หากใช้ OAuth แบบ **External Testing Mode** Refresh Token จะหมดอายุทุก 7 วัน | ใช้ **Google Workspace Internal** หรือกด **Publish App (In Production)** พร้อม scope `drive.file` |
| **Vercel Hobby** (`api/` 10 Endpoints) | Serverless Bandwidth 100 GB/เดือน, Max Body **4.5 MB/request**, 12 Functions | ⚠️ **จำกัดเฉพาะ Personal / Non-Commercial Use เท่านั้น** และตั้งเวลา Cron ได้วันละ 1 ครั้ง (`0 1 * * *`) | ใช้สำหรับทดสอบ/โปรเจกต์ส่วนตัวของนักพัฒนา (หากใช้ในนามหน่วยงานราชการอย่างเป็นทางการ แนะนำทางเลือก B หรือ C) |
| **Cloudflare Pages + Workers Free** (`cloudflare-worker/`) | 100,000 Requests/วัน, Cron Triggers ฟรี 3 ตัว, ไม่จำกัดเชิงพาณิชย์ในแผน Free | มีเพดาน CPU 10 ms/request (Edge Adapter ออกแบบให้ Pass-through stream และ Cache JWT/JWKS) | ✅ **แนะนำสูงสุดสำหรับ สกร.ระดับอำเภอยี่งอ** ในงบประมาณ 0 บาทอย่างถูกต้องตามเงื่อนไข |
| **On-Premise Node.js Express (`server.ts`)** | ไม่จำกัดขนาด Body ด้วย Serverless gateway | รันบนเครื่องเซิร์ฟเวอร์ของสถานศึกษาผ่าน Nginx / Cloudflare Tunnel | ✅ **แนะนำรอง** เมื่อมีเครื่องเซิร์ฟเวอร์ในหน่วยงาน |

---

## 2. การตรวจสอบการอัปโหลด/ดาวน์โหลด PDF ขนาดใหญ่ภายใต้เพดาน Vercel 4.5 MB

ระบบออกแบบให้รองรับไฟล์ PDF สูงสุด **`20 MiB`** ผ่าน Backend API เดียวกันทั้งหมด โดยไม่เกินขีดจำกัด Payload **`4.5 MB`** ของ Vercel Functions:
- **อัปโหลด (Chunked Resumable Upload):** Client ตัดไฟล์เป็นชิ้นละ **`2 MiB`** (`DEFAULT_CHUNK_SIZE_BYTES = 2 * 1024 * 1024`, Hard Cap ฝั่ง Server `3 MiB`) ส่งทีละ Chunk ผ่าน `PUT /api/drive/chunk` ไปยัง Google Drive Resumable Session
- **ดาวน์โหลด (HTTP Range Streaming):** `GET /api/drive/download` จำกัดขนาดต่อ Slice ไม่เกิน **`3 MiB`** (`DOWNLOAD_STREAM_SLICE_BYTES = 3 * 1024 * 1024`) และ Client (`fetchAuthorizedAttachmentBlob`) จะต่อ Slice ให้ครบไฟล์อัตโนมัติสำหรับ PDF ขนาด 4–20 MiB

---

## 3. ทางเลือก A: Deploy บน Vercel + GitHub Private Repo

1. Push โค้ดขึ้น **GitHub Private Repository** (ตรวจสอบ `.gitignore` ว่าไม่มี `.env`, `.env.local` หรือไฟล์ Service Account `.json`)
2. ใน [Vercel Dashboard](https://vercel.com/) > **Add New Project** > เลือก Repo แล้วตั้งค่า **Environment Variables**:
   - **Frontend (`VITE_*`):**
     - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID=yingo-e-filling`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
     - `VITE_FIREBASE_DATABASE_ID=(default)`
     - `VITE_USE_FIREBASE_EMULATOR=false`
     - `VITE_BACKEND_API_URL=/api`
     - *(Optional เพิ่มภายหลังได้)* `VITE_FIREBASE_VAPID_KEY`, `VITE_FIREBASE_APP_CHECK_SITE_KEY`
   - **Server-Side Secrets (สำหรับ Backend API เท่านั้น):**
     - `FIREBASE_PROJECT_ID=yingo-e-filling`
     - `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`
     - `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`
     - `GOOGLE_DRIVE_ROOT_FOLDER_ID` *(สร้างจาก `npm run setup:drive`)*
     - `CRON_SECRET`
     - `ALLOWED_ORIGINS=https://<your-project>.vercel.app,https://yingo-e-filling.web.app`
3. หลัง Deploy สำเร็จ ตรวจสอบสถานะจริงได้ที่:
   - `GET https://<your-project>.vercel.app/api/health?verify=1` (รายงานเฉพาะสถานะ Pass/Fail และ Latency ไม่เปิดเผย Secret)
   - หรือในแอป เมนู **ผู้ดูแลระบบ > System Health** > กด **ทดสอบเชื่อมต่อ Firebase Admin & Drive API**

---

## 4. ทางเลือก B: Cloudflare Pages + Cloudflare Workers Free (0 บาทสำหรับหน่วยงานภาครัฐ)

1. Deploy Edge Worker จากโฟลเดอร์ `cloudflare-worker/`:
   ```bash
   cd cloudflare-worker
   npx wrangler secret put FIREBASE_CLIENT_EMAIL
   npx wrangler secret put FIREBASE_PRIVATE_KEY
   npx wrangler secret put GOOGLE_DRIVE_CLIENT_ID
   npx wrangler secret put GOOGLE_DRIVE_CLIENT_SECRET
   npx wrangler secret put GOOGLE_DRIVE_REFRESH_TOKEN
   npx wrangler secret put GOOGLE_DRIVE_ROOT_FOLDER_ID
   npx wrangler secret put CRON_SECRET
   npx wrangler deploy
   ```
2. ตั้งค่า `VITE_BACKEND_API_URL=https://yingo-saraban-edge-api.<subdomain>.workers.dev/api` ใน Cloudflare Pages Build Settings แล้ว Deploy Frontend
3. เพิ่มโดเมนใน **Firebase Console > Authentication > Authorized domains** และใน `ALLOWED_ORIGINS` ของ Worker

---

## 5. ทางเลือก C: รัน Node.js Express Server ภายในหน่วยงาน (`server.ts`)

```bash
npm ci
npm run build
NODE_ENV=production PORT=3000 npm start
```
เสิร์ฟทั้ง Frontend (`dist/`) และ Backend API (`/api/*`) บน Origin เดียวกันที่พอร์ต `3000`
