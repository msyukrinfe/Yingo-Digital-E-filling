import { Settings, Terminal } from 'lucide-react';
import { BrandHeader } from '../branding/BrandHeader';

export function ConfigRequiredView() {
  return (
    <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-6">
      <div className="max-w-2xl w-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div
          className="px-8 py-5 border-b border-[#DFB55C]/25"
          style={{
            background: 'linear-gradient(135deg, #101B38 0%, #1E3562 55%, #244C80 100%)',
          }}
        >
          <BrandHeader size="md" />
        </div>
        <div className="p-8">
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-6 flex items-start gap-3">
            <Settings className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-amber-900">
                Configuration Required: จำเป็นต้องตั้งค่า Firebase Web Configuration
              </h2>
              <p className="text-sm text-amber-800 mt-1">
                ระบบไม่อนุญาตให้ทำงานด้วยข้อมูลจำลอง กรุณากำหนดค่า Firebase Web Config (`VITE_FIREBASE_*`) ใน Environment Build หรือใช้{' '}
                <code className="font-mono bg-amber-100 px-1 rounded">firebase-applet-config.json</code> ในโหมด Preview
              </p>
            </div>
          </div>

          <div className="space-y-3 text-sm text-slate-700">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Terminal className="w-4 h-4 text-[#1E3A8A]" />
              <span>ตัวแปร Frontend ที่จำเป็น (.env.example)</span>
            </div>
            <pre className="bg-slate-900 text-slate-100 p-4 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
{`VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=yingo-e-filling.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=yingo-e-filling
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_DATABASE_ID=(default)
VITE_USE_FIREBASE_EMULATOR=false
VITE_BACKEND_API_URL=/api`}
            </pre>
            <p className="text-xs text-slate-500">
              หมายเหตุ: Server-Side Secrets (`FIREBASE_PRIVATE_KEY`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`, `CRON_SECRET`) ให้ตั้งค่าเฉพาะใน Vercel / Production Server เท่านั้น — ดูคู่มือใน{' '}
              <code className="font-mono">docs/FIREBASE_SETUP.md</code>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
