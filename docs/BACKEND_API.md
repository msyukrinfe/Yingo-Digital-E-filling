# คู่มือ Backend API — Vercel Functions / Node.js / Edge Worker (`/api/*`)

Backend ทั้งหมดรันอยู่บน **`/api/*`** (10 Serverless Functions บน Vercel ภายในโควตา Hobby สูงสุด 12 Functions และรองรับ Local Express `server.ts` ที่พอร์ต `3000` รวมถึง Cloudflare Workers Free Adapter ใน `cloudflare-worker/`)

## 1. ตาราง Endpoint ทั้ง 10 ตัว

| Endpoint | Methods | สิทธิ์ขั้นต่ำ | หน้าที่หลัก |
|---|---|---|---|
| `/api/health` | `GET` | Public (Non-sensitive) | ตรวจความพร้อม Env (`adminConfigured`, `driveConfigured`, `missing*EnvVars`), ขีดจำกัด `20 MiB`/`2 MiB`/`3 MiB`, Drive Quota |
| `/api/auth` | `POST` | `SYSTEM_ADMIN` | `update_user_status_roles` (อนุมัติ/ระงับบัญชี, กำหนด Roles + แจ้งเตือน + Outbox + Audit Log) |
| `/api/numbering` | `POST` | Authenticated Active User / `SARABAN_OFFICER` / `DIRECTOR` | `allocate_single` (Auto/Manual), `allocate_batch`, `materialize_batch`, `cancel_document` แบบ Atomic Transaction |
| `/api/documents` | `POST` | `SARABAN_OFFICER` / `DIRECTOR` / เจ้าของเอกสาร | `propose_inbound`, `for_info_inbound`, `update_outbound_status`, `update_order_status`, `update_batch_item_recipient`, `attach_document_metadata`, `save_endorsement_draft`, `finalize_endorsement`, `revise_endorsement` |
| `/api/tasks` | `POST` | `DIRECTOR` / `SARABAN_OFFICER` / ผู้รับมอบหมาย | `create_task`, `transition_task` พร้อมบันทึก Timeline, แจ้งเตือน และ Outbox |
| `/api/drive/session` | `POST` | Authorized User | ตรวจ RBAC เอกสาร + SHA-256 Deduplication + เปิด Drive Resumable Session (เก็บ `driveSessionUri` ใน Firestore `upload_sessions` ฝั่ง Server เท่านั้น) |
| `/api/drive/chunk` | `PUT`, `GET`, `DELETE` | Owner of Upload Session / Admin | `PUT`: รับ Raw Binary Chunk (`<= 2 MiB`) พร้อม `Content-Range`, `GET`: ตรวจสถานะ Resume, `DELETE`: ยกเลิกเซสชัน |
| `/api/drive/download` | `GET` | Authorized User | ตรวจ RBAC, `?meta=1` ดูขนาดไฟล์, Stream Binary ผ่าน HTTP `Range` (`<= 3 MiB/slice`) |
| `/api/drive/admin` | `POST` | `SYSTEM_ADMIN` / `DIRECTOR` | `ensure_folders`, `system_status`, `backup_to_drive` |
| `/api/notifications` | `POST`, `GET` | User (`POST`) / `CRON_SECRET` (`GET`) | ส่ง FCM HTTP v1 จาก Outbox + Cron แจ้งเตือนงานครบกำหนดรายวัน |

## 2. การจัดการเมื่อยังไม่ได้ตั้งค่า Environment Variables

หากยังไม่ได้ใส่ Credentials ฝั่ง Server (เช่นใน Preview Environment หรือก่อน Deploy):
- `GET /api/health` จะตอบ HTTP `200` พร้อม `configurationRequired: true` และระบุรายชื่อตัวแปรที่ขาดใน `missingAdminEnvVars` / `missingDriveEnvVars`
- การเรียก Mutation endpoint (`/api/numbering`, `/api/documents`, `/api/drive/*`, `/api/tasks`, `/api/auth`) จะตอบ HTTP `503` รหัส `CONFIGURATION_REQUIRED` อย่างชัดเจนโดยไม่ล่มเป็น HTML
