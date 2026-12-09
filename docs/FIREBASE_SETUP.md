# คู่มือตั้งค่า Firebase Spark Plan, Environment Variables & Admin SDK (0 บาท)

**โปรเจกต์เป้าหมายสำหรับ Production:** `yingo-e-filling`  
**ผู้ดูแลระบบเริ่มต้น:** `M.syukrinfe@gmail.com`

---

## 1. ข้อกำหนด Zero Cost Policy & ความปลอดภัยของ Environment Variables

- **ใช้ Spark Plan (Free) เท่านั้น** — ห้ามเปิด Blaze Plan ห้ามผูกบัตรเครดิต
- **ห้ามเปิด Firebase Cloud Storage** — ระบบใช้ Google Drive API v3 แทน 100%
- **ห้าม Deploy Firebase Cloud Functions** — ใช้ Vercel Functions (`api/`) หรือ Cloudflare Workers Free (`cloudflare-worker/`) แทน
- **แยก Preview กับ Production ชัดเจน:**
  - ใน **Google AI Studio UI Preview** ระบบอ่านค่า Firebase Web Preview จาก `firebase-applet-config.json` อัตโนมัติ **โดยไม่บังคับให้กรอก `FIREBASE_PRIVATE_KEY`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` หรือ `CRON_SECRET`**
  - เมื่อ Deploy **Production (`yingo-e-filling`)** ค่า Build Frontend (`VITE_FIREBASE_*`) จะเขียนทับ Preview config อัตโนมัติ และ Server Secrets ทั้งหมดต้องเก็บไว้ใน **Vercel Environment Variables** (หรือ Cloudflare Worker Secrets) เท่านั้น

---

## 2. ค่าเริ่มต้นมาตรฐานของระบบ (Defaults)

| ตัวแปร | ค่าเริ่มต้น Production | หมายเหตุ |
|---|---|---|
| `VITE_FIREBASE_DATABASE_ID` | `(default)` | ใช้ฐานข้อมูลมาตรฐานของโปรเจกต์ `yingo-e-filling` |
| `VITE_USE_FIREBASE_EMULATOR` | `false` | ปิด Emulator อัตโนมัติเมื่อ Build Production |
| `VITE_BACKEND_API_URL` | `/api` | ใช้ Origin เดียวกันบน Vercel Production (Dev/Preview ใช้ Runtime Origin `/api`) |
| `FIREBASE_PROJECT_ID` | `yingo-e-filling` | ใช้ใน Server Admin SDK และ Cloudflare Worker |
| `VITE_FIREBASE_VAPID_KEY` | *(ตั้งค่าภายหลังได้)* | เว้นว่างได้ใน Dev — Web Push จะปิดเฉพาะปุ่มลงทะเบียนอุปกรณ์โดยไม่กระทบแอป |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | *(ตั้งค่าภายหลังได้)* | เว้นว่างได้ใน Dev — ไม่ลดทอน Firestore Rules และ Auth Verification ฝั่ง Server |

---

## 3. เปิดใช้ Authentication & Cloud Firestore

1. เปิด [Firebase Console](https://console.firebase.google.com/) > เลือกโปรเจกต์ `yingo-e-filling`
2. **Authentication > Sign-in method:** เปิดใช้งานทั้ง **Email/Password** และ **Google** (ระบุ Support Email `M.syukrinfe@gmail.com`)
3. **Authentication > Settings > Authorized domains:** เพิ่มโดเมนจริง ได้แก่:
   - `localhost`
   - โดเมน Vercel (`<your-app>.vercel.app`) หรือ Cloudflare Pages (`<your-app>.pages.dev`) และ Custom Domain ของหน่วยงาน (ถ้ามี)
4. **Firestore Database:** ตรวจสอบฐานข้อมูล `(default)` ใน Region `asia-southeast1` (Singapore) และ Deploy Security Rules & Indexes:
   ```bash
   npx eslint firestore.rules
   firebase deploy --only firestore:rules,firestore:indexes
   ```

---

## 4. สร้าง Firebase Admin SDK Service Account (Server-Side เท่านั้น)

1. ใน Firebase Console > **Project Settings (ฟันเฟือง) > Service accounts**
2. กด **Generate new private key** เพื่อดาวน์โหลดไฟล์ JSON (**ห้าม Commit ลง GitHub เด็ดขาด**)
3. นำค่ามากำหนดเฉพาะใน **Vercel Environment Variables** (Server-side เท่านั้น):
   - `FIREBASE_PROJECT_ID=yingo-e-filling`
   - `FIREBASE_CLIENT_EMAIL=<client_email จากไฟล์ JSON>`
   - `FIREBASE_PRIVATE_KEY=<private_key จากไฟล์ JSON>`

---

## 5. การตั้งค่า Web Push (VAPID) และ App Check (reCAPTCHA v3) ภายหลัง

- **Web Push (`VITE_FIREBASE_VAPID_KEY`):** ไปที่ Firebase Console > **Project Settings > Cloud Messaging > Web configuration** > กด **Generate key pair** (สามารถเพิ่มภายหลังได้ เมื่อยังไม่ตั้งค่า ระบบแจ้งเตือนแบบ Real-time ในแอปยังทำงานปกติ)
- **Firebase App Check (`VITE_FIREBASE_APP_CHECK_SITE_KEY`):** ไปที่ **App Check > Apps > Register (reCAPTCHA v3)** เพื่อสร้าง Site Key สำหรับโดเมน Production (สามารถเพิ่มภายหลังได้ใน Development โดยที่ Firestore Security Rules และ Firebase ID Token Verification บน Backend ยังคงทำงานเต็มรูปแบบ)
