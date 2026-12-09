# Cloudflare Workers Free Edge Adapter (ทางเลือก 0 บาท สำหรับหน่วยงานราชการ)

โฟลเดอร์ `cloudflare-worker/` เป็น Backend Edge Adapter แบบ **Standalone 0 บาท** สำหรับ部署บน **Cloudflare Workers Free Plan + Cloudflare Pages** โดย **ไม่ต้องใช้ Google Apps Script**, ไม่ต้องใช้ KV/Durable Objects/R2 แบบเสียเงิน และไม่ต้องผูกบัตรเครดิต

## เหตุผลที่ต้องมี Adapter นี้ควบคู่กับ Vercel (`api/`)

1. **เงื่อนไขการใช้งานของ Vercel Hobby**: แผน Vercel Hobby (ฟรี) จำกัดเฉพาะการใช้งานส่วนตัว/ไม่ใช่เชิงพาณิชย์ (Personal & Non-Commercial) ซึ่งไม่ครอบคลุมการใช้งานอย่างเป็นทางการของหน่วยงานราชการ/สถานศึกษาของรัฐ (สกร.ระดับอำเภอยี่งอ)
2. **ทางเลือก 0 บาทที่ถูกเงื่อนไขสำหรับภาครัฐ**: การจับคู่ **Cloudflare Pages + Cloudflare Workers Free + Firebase Spark Plan + Google Drive API v3** ให้โควตาฟรี 100,000 requests/วัน พร้อม Cron Trigger ฟรี และไม่จำกัดเฉพาะบุคคล
3. **ข้อจำกัดสำคัญของ Cloudflare Workers Free (10 ms CPU Limit)**:
   - Cloudflare Workers Free จำกัด **CPU Time ที่ 10 มิลลิวินาทีต่อคำขอ** (เวลา I/O รอตอบกลับจาก Firestore/Google Drive ไม่นับรวมใน 10 ms)
   - โค้ด `worker.js` จึงถูกออกแบบให้ใช้ Web Crypto (`crypto.subtle`) แบบ Native + Cache Token ใน Isolate + Pass-through Binary Stream (`arrayBuffer` / `ReadableStream`) สำหรับ Chunk 2 MiB และ HTTP Range 3 MiB เพื่อไม่ให้เกินเพดาน 10 ms CPU

## การตั้งค่า Secrets (ห้ามใส่ค่าจริงลงใน `wrangler.toml`)

```bash
cd cloudflare-worker
npx wrangler secret put FIREBASE_CLIENT_EMAIL
npx wrangler secret put FIREBASE_PRIVATE_KEY
npx wrangler secret put GOOGLE_DRIVE_CLIENT_ID
npx wrangler secret put GOOGLE_DRIVE_CLIENT_SECRET
npx wrangler secret put GOOGLE_DRIVE_REFRESH_TOKEN
npx wrangler secret put CRON_SECRET
npx wrangler deploy
```

จากนั้นกำหนดค่าใน Environment Build ของ Frontend (Cloudflare Pages / Firebase Hosting):
```env
VITE_BACKEND_API_URL=https://yingo-saraban-edge-api.<subdomain>.workers.dev/api
```
