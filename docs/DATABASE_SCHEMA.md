# Database Schema (23 Firestore Collections)

สคีมาฐานข้อมูลอย่างเป็นทางการกำหนดไว้ใน `/firebase-blueprint.json` และบังคับความถูกต้องใน `/firestore.rules`

| # | Collection Path | Purpose | Key Invariants |
|---|---|---|---|
| 1 | `users/{uid}` | บัญชีผู้ใช้ สิทธิ์ (`roles`) และสถานะการอนุมัติ (`accountStatus`) | สร้างใหม่บังคับ `PENDING_APPROVAL` + `['STAFF']` (ยกเว้น Admin Bootstrap) |
| 2 | `staff_profiles/{staffId}` | ทำเนียบบุคลากรและตำแหน่งงาน | ซิงค์จากบัญชีผู้ใช้ อ่านได้เฉพาะผู้ใช้ที่ Active |
| 3 | `departments/{departmentId}` | กลุ่มงาน/ฝ่ายภายใน สกร.อำเภอยี่งอ | แก้ไขได้เฉพาะ `SYSTEM_ADMIN` |
| 4 | `fiscal_years/{fiscalYearId}` | ปีงบประมาณราชการไทย (1 ต.ค.–30 ก.ย.) | ห้ามลบ ปรับ `OPEN`/`CLOSED` และ `allowBackdatedEdit` |
| 5 | `inbound_documents/{documentId}` | ทะเบียนหนังสือรับ (M02) | เลขทะเบียนไม่ซ้ำ ห้ามแก้ไขหลัง `CANCELLED` |
| 6 | `outbound_documents/{documentId}` | ทะเบียนหนังสือส่ง (M03) | รองรับสถานะ `RESERVED -> ATTACHED -> VERIFIED -> DISPATCHED` |
| 7 | `orders/{orderId}` | ทะเบียนคำสั่ง (M04) | เชื่อมโยงคำสั่งเดิมผ่าน `amendsOrderId` |
| 8 | `certificates/{certificateId}` | ทะเบียนหนังสือรับรอง (M05) | เก็บประเภท ผู้รับรอง ผู้ดำเนินการ ผู้ลงนาม |
| 9 | `certificate_batches/{batchId}` | ชุดจัดสรรเลขวุฒิบัตร (`DIPLOMA`) และเกียรติบัตร (`AWARD`) | แยกตัวนับชัดเจน `endNumber == startNumber + quantity - 1` |
| 10 | `certificate_items/{itemId}` | รายการผู้ได้รับวุฒิบัตร/เกียรติบัตรรายบุคคล | ออกภายใต้ช่วงเลขของ `batchId` |
| 11 | `tasks/{taskId}` | งานสั่งการและติดตามผลผู้บริหาร (M07) | อนุมัติปิดงานได้เฉพาะ `DIRECTOR` |
| 12 | `task_updates/{updateId}` | ไทม์ไลน์ความคืบหน้างาน (Append-Only) | ห้ามแก้ไขหรือลบ |
| 13 | `attachments/{attachmentId}` | เมทาดาตาและประวัติเวอร์ชันไฟล์แนบ | ตรวจสอบ Content-Type และขนาด <= 20 MiB |
| 14 | `numbering_policies/{policyId}` | นโยบายรูปแบบเลข 6 ชุด | แยก `INBOUND`, `OUTBOUND`, `ORDER`, `CERTIFICATE`, `DIPLOMA`, `AWARD` |
| 15 | `number_counters/{counterId}` | ตัวนับ High-Water-Mark ตามชุดและรอบปี | **Monotonic Increase Only** ห้ามลดค่าลง |
| 16 | `number_registry/{registryId}` | ทะเบียนกลางบันทึกเลขที่จัดสรรทุกหมายเลข | ห้ามลบ เลขที่ `CANCELLED` ไม่นำกลับมาใช้ซ้ำ |
| 17 | `idempotency_keys/{keyId}` | ป้องกันการออกเลขซ้ำเมื่อเครือข่ายทวนคำขอ | ตรวจ `payloadHash` ตรงกันจึงคืนผลเดิม |
| 18 | `notifications/{notificationId}` | กล่องข้อความแจ้งเตือนภายในระบบ | เจ้าของบัญชีอ่านและทำเครื่องหมายอ่านแล้วได้เท่านั้น |
| 19 | `audit_logs/{logId}` | บันทึกประวัติการเปลี่ยนแปลง (Append-Only) | ห้าม `update` และห้าม `delete` โดยทุกบทบาท |
| 20 | `system_settings/{settingId}` | ข้อมูลหน่วยงานและประเภทหนังสือรับรอง | แก้ไขได้เฉพาะ `SYSTEM_ADMIN` |
| 21 | `device_registrations/{registrationId}` | FCM Web Push Token ของอุปกรณ์ | อ่าน/เขียน/ลบได้เฉพาะเจ้าของ `uid` |
| 22 | `notification_outbox/{outboxId}` | คิวส่ง Web Push แบบ Generic Payload | ไม่เก็บข้อความลับหรือเนื้อหาเอกสารใน Push Payload |
| 23 | `document_endorsements/{endorsementId}` | เมทาดาตาและเวอร์ชันการเกษียน PDF ด้วยลายมือดิจิทัล | สร้าง/แก้ไขได้เฉพาะ `DIRECTOR` (`DRAFT -> FINALIZED -> SUPERSEDED`) ห้ามลบ แยกไฟล์ร่าง JSON และไฟล์ PDF เกษียนจากต้นฉบับ |
