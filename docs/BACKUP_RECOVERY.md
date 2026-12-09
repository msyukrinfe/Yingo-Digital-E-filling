# คู่มือการสำรองและกู้คืนข้อมูล (Zero Cost Backup & Recovery)

**ระบบ:** YINGO E-SARABAN DIGITAL (Zero Cost Edition)  
**ตำแหน่งเก็บข้อมูลสำรอง:** โฟลเดอร์ **`YINGO E-SARABAN DIGITAL / System Backup`** บน Google Drive ของหน่วยงาน

---

## 1. สถาปัตยกรรมสำรองข้อมูลแบบ 0 บาท

เนื่องจากไม่เปิดใช้ Blaze Plan (ไม่มี Firestore Managed Export ไปยัง Cloud Storage GCS หรือ Blaze PITR) ระบบจึงใช้กลไกสำรองข้อมูลฟรี 100%:

1. **สำรองฐานข้อมูล Firestore ลง Google Drive (`POST /api/drive/admin` action `backup_to_drive`):**
   - ดึงข้อมูลจาก 16 คอลเลกชันหลัก (`users`, `staff_profiles`, `departments`, `fiscal_years`, `numbering_policies`, `number_counters`, `number_registry`, `inbound_documents`, `outbound_documents`, `orders`, `certificates`, `certificate_batches`, `tasks`, `attachments`, `document_endorsements`, `system_settings`)
   - บันทึกเป็นไฟล์ JSON Snapshot ชื่อ `yingo_saraban_backup_YYYY-MM-DD_<timestamp>.json` ไว้ในโฟลเดอร์ `System Backup` (Private)
   - บันทึกสถานะลง Firestore `backup_records` เพื่อให้ผู้ดูแลระบบตรวจสอบย้อนหลังได้จากเมนู **Admin > System Resource Monitor**
2. **ไฟล์แนบเอกสาร PDF และฉบับเกษียน:**
   - จัดเก็บเป็นไฟล์จริงแยกโฟลเดอร์ `01`–`09` บน Google Drive ของหน่วยงาน (พร้อมประวัติ Trash Recovery ของ Google Drive 30 วัน)

---

## 2. วิธีสั่งสำรองข้อมูลด้วยตนเอง (Manual Backup)

1. เข้าสู่ระบบด้วยบัญชี `SYSTEM_ADMIN` หรือ `DIRECTOR`
2. ไปที่ **บริหารจัดการระบบ (Admin) > System Resource Monitor**
3. กดปุ่ม **"สำรองข้อมูลลง Google Drive ทันที"**
4. ตรวจสอบรายการสถานะ `SUCCESS` ในตารางประวัติและไฟล์ `.json` ใน Google Drive โฟลเดอร์ `System Backup`

> **แนะนำเพิ่มเติมสำหรับผู้ดูแลระบบ:** ทุกสิ้นไตรมาสหรือก่อนปิดปีงบประมาณ ให้ดาวน์โหลดไฟล์ Backup ล่าสุดจาก `System Backup` และไฟล์ Export ทะเบียน Excel (`M10 รายงาน`) เก็บสำรองแบบ Offline ในสื่อบันทึกของหน่วยงานอีก 1 ชุด

---

## 3. แนวทางกู้คืนข้อมูลและรักษา High-Water Mark ของเลขทะเบียน

1. หากเกิดความเสียหายกับข้อมูลคอลเลกชัน ให้ใช้สคริปต์ Firebase Admin SDK (`firebase-admin`) อ่านไฟล์ `yingo_saraban_backup_*.json` ล่าสุดจาก `System Backup` เพื่อกู้คืนข้อมูลกลับสู่ Cloud Firestore
2. **ข้อห้ามสำคัญหลังการกู้คืน:**
   - ห้ามลดค่า `number_counters.currentValue` ให้ต่ำกว่าค่าสูงสุดใน `number_registry` เด็ดขาด (ต้องซิงค์ `currentValue >= max(allocated sequence)` เสมอ)
   - ห้ามลบหรือเขียนทับ `audit_logs` และ `number_registry`
