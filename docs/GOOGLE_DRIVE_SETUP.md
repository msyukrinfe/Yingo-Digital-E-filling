# คู่มือตั้งค่า Google Drive API v3 (OAuth 2.0 Refresh Token & Setup Script)

ระบบใช้ **Google Drive API v3** จัดเก็บไฟล์แนบ PDF/รูปภาพ และเอกสารฉบับเกษียนแบบ **Private** ภายใต้บัญชี Google ของหน่วยงานโดยตรง (ไม่ใช้ Google Apps Script, ไม่ใช้ Firebase Storage และไม่มีค่าบริการ)

---

## ขั้นตอนที่ 1: เปิดใช้ Google Drive API บน Google Cloud Console (0 บาท)

1. เข้าสู่ระบบ [Google Cloud Console](https://console.cloud.google.com/) ด้วยบัญชี Google ที่จะใช้เป็นคลังเก็บเอกสารของหน่วยงาน (แนะนำบัญชีกลางของงานสารบรรณ)
2. เลือกโปรเจกต์ `yingo-e-filling` (หรือสร้างโปรเจกต์ฟรีโดย **ไม่ต้องผูก Billing Account**)
3. ไปที่ **APIs & Services > Library** ค้นหา **"Google Drive API"** แล้วกด **Enable**

---

## ขั้นตอนที่ 2: ตั้งค่า OAuth Consent Screen & ข้อควรระวัง Token หมดอายุ 7 วัน

1. ไปที่ **APIs & Services > OAuth consent screen** (หรือ **Google Auth Platform > Audience**)
2. เลือก **User Type**:
   - **Internal** *(แนะนำหากใช้ Google Workspace for Education ของหน่วยงานเดียวกัน)*: Refresh Token **ไม่มีวันหมดอายุ 7 วัน** และจำกัดเฉพาะผู้ใช้ภายในองค์กร
   - **External** *(หากใช้บัญชี `@gmail.com` ทั่วไป)*: กรอกชื่อแอป `YINGO E-SARABAN DIGITAL` และอีเมลผู้ดูแลระบบ (`M.syukrinfe@gmail.com`)
3. **⚠️ คำเตือนสำคัญมากเกี่ยวกับ External Testing Mode (Refresh Token หมดอายุทุก 7 วัน):**
   - เมื่อ OAuth Consent Screen แบบ **External** อยู่ในสถานะ **Testing** นโยบายของ Google จะบังคับให้ **Refresh Token หมดอายุอัตโนมัติทุก 7 วัน** ส่งผลให้ระบบอัปโหลด/ดาวน์โหลดไฟล์ไม่ได้เมื่อครบสัปดาห์ (`invalid_grant`)
   - **วิธีแก้ไขถาวรสำหรับ Production:**
     1. เพิ่ม Scope ขั้นต่ำเพียงตัวเดียวคือ `https://www.googleapis.com/auth/drive.file`
     2. ในหน้า **Audience / Publishing status** ให้กด **Publish App** เพื่อเปลี่ยนสถานะเป็น **In Production** (สำหรับบัญชีเดียวของ Admin ที่สร้าง Refresh Token เพื่อเชื่อม Backend สามารถกด Publish ใช้ Scope `drive.file` ได้ทันทีโดยไม่เสียค่าใช้จ่าย; เมื่อหน้าจอล็อกอินแสดง "Google hasn't verified this app" ให้ผู้ดูแลระบบกด *Advanced > Go to YINGO E-SARABAN DIGITAL* เพียงครั้งเดียวตอนขอ Refresh Token)

---

## ขั้นตอนที่ 3: สร้าง OAuth 2.0 Client ID (สำหรับ Backend Server เท่านั้น)

1. ไปที่ **APIs & Services > Credentials > Create Credentials > OAuth client ID**
2. Application type: **Web application**
3. ตั้งชื่อ `YINGO Drive Backend OAuth`
4. ในช่อง **Authorized redirect URIs** เพิ่ม:
   - `https://developers.google.com/oauthplayground`
5. กด **Create** แล้วบันทึกค่า 2 ตัว (สำหรับใส่ใน Vercel / Hosting Environment Variables **ห้ามใส่ใน `VITE_*`**):
   - `GOOGLE_DRIVE_CLIENT_ID`
   - `GOOGLE_DRIVE_CLIENT_SECRET`

---

## ขั้นตอนที่ 4: ขอ `GOOGLE_DRIVE_REFRESH_TOKEN` ด้วย OAuth 2.0 Playground

1. เปิด [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground/)
2. กดไอคอนรูปเฟืองมุมขวาบน (**OAuth 2.0 configuration**):
   - ติ๊กถูก **"Use your own OAuth credentials"**
   - กรอก **OAuth Client ID** และ **OAuth Client secret** จากขั้นตอนที่ 3
3. ใน Step 1 ด้านซ้าย ช่อง *"Input your own scopes"* พิมพ์:
   ```text
   https://www.googleapis.com/auth/drive.file
   ```
   แล้วกด **Authorize APIs**
4. ล็อกอินด้วย **บัญชีเจ้าของคลัง Google Drive ของหน่วยงาน** และกดยอมรับสิทธิ์ทั้งหมด
5. ใน Step 2 กดปุ่ม **Exchange authorization code for tokens**
6. คัดลอกค่า **`Refresh token`** เก็บไว้เป็น **`GOOGLE_DRIVE_REFRESH_TOKEN`** ใน Vercel / Production Server Environment Variables (ห้ามนำค่านี้ไปใส่ใน Google AI Studio Preview หรือ GitHub)

---

## ขั้นตอนที่ 5: รัน Backend Setup Script เพื่อสร้าง/เลือก Root Folder (`drive.file`)

ภายใต้ Scope ขั้นต่ำ `https://www.googleapis.com/auth/drive.file` แอปจะเข้าถึงได้เฉพาะไฟล์และโฟลเดอร์ที่ถูกสร้างขึ้นโดย OAuth Client ID เดียวกันนี้เท่านั้น โปรเจกต์จึงมีสคริปต์ช่วยเหลือฝั่ง Backend ให้ใช้งานทันที:

```bash
# 1) ใส่ค่า OAuth ชั่วคราวใน .env.local (ห้าม Commit ลง Git) หรือ export ใน Terminal
export GOOGLE_DRIVE_CLIENT_ID="..."
export GOOGLE_DRIVE_CLIENT_SECRET="..."
export GOOGLE_DRIVE_REFRESH_TOKEN="..."

# 2) สร้างโฟลเดอร์หลัก "YINGO E-SARABAN DIGITAL" + 10 โฟลเดอร์ย่อยอัตโนมัติ
npm run setup:drive

# (ตัวเลือก) แสดงรายชื่อโฟลเดอร์ที่มีอยู่ซึ่ง Token นี้เข้าถึงได้
npm run setup:drive -- --list

# (ตัวเลือก) ตรวจสอบและสร้าง 10 โฟลเดอร์ย่อยในโฟลเดอร์เดิมที่ระบุ ID
npm run setup:drive -- --folder-id=<YOUR_FOLDER_ID>
```

สคริปต์จะ **ไม่แสดง Client Secret, Refresh Token หรือ Access Token บนหน้าจอ** และจะแสดงผลลัพธ์เฉพาะ:
```text
GOOGLE_DRIVE_ROOT_FOLDER_ID=<รหัสโฟลเดอร์หลักที่ได้>
```
นำค่านี้ไปตั้งค่าใน Vercel Environment Variables และตรวจสอบความพร้อมใช้งานจริงได้ที่เมนู **ผู้ดูแลระบบ > System Health** หรือ `GET /api/health?verify=1`

---

## โครงสร้างโฟลเดอร์ 10 หมวดหมู่ & ข้อจำกัด Payload

โฟลเดอร์ย่อยภายใต้ `YINGO E-SARABAN DIGITAL` (สร้างอัตโนมัติ):
1. `01 หนังสือรับ`
2. `02 หนังสือส่ง`
3. `03 คำสั่งสถานศึกษา`
4. `04 หนังสือรับรอง`
5. `05 วุฒิบัตร`
6. `06 เกียรติบัตร`
7. `07 หนังสือฉบับเกษียน`
8. `08 หลักฐานการปฏิบัติงาน`
9. `09 เอกสารอื่น ๆ`
10. `System Backup`

- **ขนาดไฟล์สูงสุด:** `20 MiB` สำหรับไฟล์ PDF / JPEG / PNG (แบ่งอัปโหลด Resumable Chunk ละ **`2 MiB`** และดาวน์โหลด Range Stream ทีละ **`3 MiB`** เพื่อให้อยู่ต่ำกว่าเพดาน `4.5 MB` ของ Vercel Serverless Function เสมอ)
- **ลายมือเกษียน Draft JSON:** สูงสุด `5 MiB`
