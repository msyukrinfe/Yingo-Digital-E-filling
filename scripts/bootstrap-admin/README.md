# Admin Bootstrap CLI (`scripts/bootstrap-admin`)

สคริปต์นี้ใช้สำหรับตั้งค่าบัญชี `SYSTEM_ADMIN` คนแรกใน Firestore และ `staff_profiles` แบบปลอดภัยโดยใช้ **Application Default Credentials (ADC)** และไม่เก็บไฟล์กุญแจ (Service Account JSON) หรือรหัสผ่านไว้ในโค้ด

## ขั้นตอนการใช้งาน
1. สร้างบัญชีผู้ดูแลระบบใน Firebase Authentication ก่อน (ผ่าน Firebase Console หรือให้ผู้ใช้สมัคร/ลงชื่อเข้าใช้ครั้งแรก)
2. ติดตั้ง Dependencies:
   ```bash
   cd scripts/bootstrap-admin
   npm install
   ```
3. ยืนยันตัวตนด้วย gcloud ADC หรือตั้งค่า environment variable ชั่วคราวนอกโฟลเดอร์โปรเจกต์:
   ```bash
   gcloud auth application-default login
   # หรือ export GOOGLE_APPLICATION_CREDENTIALS="/path/outside/repo/sa-key.json"
   ```
4. รันสคริปต์:
   ```bash
   FIREBASE_PROJECT_ID="yingo-e-filling" \
   ADMIN_EMAIL="M.syukrinfe@gmail.com" \
   npm run bootstrap
   ```
5. ลบไฟล์ key ชั่วคราว (หากใช้) ออกจากเครื่องหลังทำงานเสร็จ
