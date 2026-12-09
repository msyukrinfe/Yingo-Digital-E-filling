# นโยบายควบคุมโควตาฟรี (Zero Cost Quota Policy)

เพื่อให้ระบบทำงานได้ภายใต้เพดานฟรีของ Firebase Spark Plan, Vercel / Cloudflare Workers Free และ Google Drive อย่างปลอดภัย ระบบบังคับใช้นโยบายป้องกันอัตโนมัติใน `src/services/quota.service.ts` และ `server/validation.ts`

## 1. เพดานอ้างอิงฟรีของแต่ละบริการ

| บริการ | โควตาฟรีอ้างอิง | กลไกป้องกันในโค้ด |
|---|---|---|
| **Cloud Firestore (Spark)** | Reads `50,000`/วัน · Writes `20,000`/วัน · Deletes `20,000`/วัน · Storage `1 GiB` | จำกัด Query limit 50–250 รายการ, เลี่ยง Real-time Listener ซ้ำ, ปิดการลบเอกสาร |
| **Vercel Functions / Cloudflare** | Vercel Hobby: Body Limit `4.5 MB`, Cron 1x/วัน, 12 Functions (`api/` ใช้ `10` ตัว) · Cloudflare Free: `100,000 req/day`, `10 ms CPU` | แบ่งอัปโหลด Chunk **`2 MiB`** (ไฟล์สูงสุด **`20 MiB`**) และดาวน์โหลด Range **`3 MiB`** พร้อม Daily API Circuit Breaker **`15,000 req/วัน`** |
| **Google Drive API v3** | `15 GiB` (บัญชีฟรี) หรือตามโควตา Google Workspace | SHA-256 Deduplication ป้องกันไฟล์ซ้ำ + ตรวจ Magic Bytes ก่อนรับไฟล์ |

## 2. เกณฑ์เตือนและ Circuit Breaker (70% / 85% / 95% / 100%)

- **70% (`WATCH_70`)**: แจ้งเตือนผู้ดูแลระบบใน Admin > System Resource Monitor
- **85% (`WARN_85`)**: แสดงแถบเตือนให้ลดความถี่หรือตรวจสอบขนาดไฟล์
- **95% (`RESTRICT_95`)**: หยุดรับอัปโหลดไฟล์ใหม่และการเขียนที่ไม่จำเป็นชั่วคราว (`allowsNonCriticalWrites = false`) เพื่อกันโควตาเกิน
- **100% (`BLOCKED_100`)**: เข้าสู่โหมดอ่านอย่างเดียวชั่วคราว (Read-Only Guard) แต่ยังเปิดค้นหาและดูเอกสารเดิมได้ครบถ้วน

## 3. ความปลอดภัย Service Worker (PWA)

`src/utils/pwaSecurity.ts` และ `src/sw.ts` บังคับไม่แคช URL ที่มีข้อมูลราชการ/Credentials:
- Firestore, Firebase Auth, Firebase Installations, FCM
- Endpoint `/api/*`, `*.workers.dev`, `drive.google.com`, `www.googleapis.com`
- ไฟล์ PDF ทั้งหมด (`.pdf`)
