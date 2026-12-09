# สถาปัตยกรรม YINGO E-SARABAN DIGITAL (Zero Cost Edition)

## 1. เป้าหมายทางสถาปัตยกรรม (0 บาท · ไม่มี Google Apps Script)

ระบบออกแบบให้รองรับการทำงานจริงของ สกร.ระดับอำเภอยี่งอ ด้วยงบประมาณ **0 บาท** โดย **ยกเลิกการใช้ Google Apps Script (GAS)** เพื่อลดความหน่วง Cold Start/HTTP 302 และเปลี่ยนเป็น Backend Node.js (`api/` + `server/`) ควบคู่กับ **Google Drive API v3** และมี **Cloudflare Workers Free (`cloudflare-worker/`)** เป็นทางเลือกสำหรับ Deploy ภาครัฐแบบไม่ติดข้อจำกัด Vercel Hobby

```
[ ผู้ใช้: PWA / Desktop / iPad Stylus ]
       │
       ├──(Direct Read เท่านั้น, คุมด้วย firestore.rules)──► Cloud Firestore (Firebase Spark Plan)
       ├──(Login / Email Verify)───────────────────────────► Firebase Authentication (Spark Plan)
       │
       └──(Bearer ID Token + /api/* Privileged Writes & File Streaming)──►
                     [ Vercel Functions (api/ 10 endpoints) หรือ Cloudflare Workers Free ]
                            │
                            ├──► Firebase Admin SDK (Verify ID Token, Transactions, RBAC, Audit Log, FCM HTTP v1)
                            └──► Google Drive API v3 OAuth 2.0 (Private Folders: YINGO E-SARABAN DIGITAL)
                                   ├── Upload: 2 MiB Binary Chunk Resumable (ไฟล์สูงสุด 20 MiB)
                                   └── Download: 3 MiB HTTP Range Streaming (ไม่เปิดลิงก์สาธารณะ)
```

## 2. มาตรฐานการแบ่งหน้าที่และความปลอดภัย

1. **Direct Read + Trusted Backend Write:**
   - การอ่านทะเบียน/แดชบอร์ดใช้ Firebase Client SDK ภายใต้ `firestore.rules` (ตรวจ `email_verified`, `accountStatus == 'ACTIVE'` และ RBAC)
   - การเขียนสำคัญทั้งหมด (อนุมัติผู้ใช้/บทบาท, ออกเลขทะเบียน/จัดสรรช่วงเลขแบบ Atomic Transaction, ยกเลิกเลข, มอบหมายงานและเปลี่ยนสถานะงาน, บันทึก/ยืนยันฉบับเกษียน PDF, จัดการไฟล์ Drive และส่ง Web Push) ทำงานผ่าน Backend `/api/*` เท่านั้น
2. **จัดการ Payload เกิน 4.5 MB ของ Vercel Functions อย่างปลอดภัย:**
   - **Upload (`20 MiB` max):** Browser คำนวณ SHA-256 และแบ่งไฟล์ PDF/รูปภาพเป็นก้อนละ **`2 MiB`** ส่งไบนารี (`PUT /api/drive/chunk?sessionId=...`) ผ่าน Server ไปยัง Google Drive Resumable Session (`driveSessionUri` เก็บใน `upload_sessions` ฝั่ง Server เท่านั้น ไม่ส่งให้ Browser) รองรับ Pause/Resume, Retry 3 ครั้ง และ Cancel
   - **Download (`3 MiB` slice):** Frontend ดึง Metadata แล้วร้องขอไฟล์ผ่าน `GET /api/drive/download` เป็นช่วง `Range: bytes=start-end` ทีละไม่เกิน **`3 MiB`** แล้วประกอบเป็น `Blob`/`Uint8Array` ใน Browser เพื่อเปิดใน PDF.js
3. **เก็บรักษา UI/UX, PDF Endorsement และ PWA เดิมครบ 100%:**
   - คงธีม Modern Education Navy (`#101B38`) & Champagne Gold (`#DFB55C`), ระบบเกษียนลายมือดิจิทัลบน PDF (14 เครื่องมือ + Palm Rejection), และ PWA Offline Guard + App Badging API
