import { PlusSquare, Share, Smartphone, X } from 'lucide-react';

interface IOSInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
  isIPad?: boolean;
}

const IOS_STEPS = [
  'เปิดเว็บไซต์ผ่าน Safari',
  'กดปุ่มแชร์',
  'เลือกเพิ่มไปยังหน้าจอโฮม (Add to Home Screen)',
  'เปิดตัวเลือก Open as Web App หากมี',
  'กดเพิ่ม (Add)',
];

export function IOSInstallGuideModal({ open, onClose, isIPad = false }: IOSInstallGuideModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#101B38]/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]">
        {/* Header */}
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[#DFB55C]/30"
          style={{
            background: 'linear-gradient(135deg, #101B38 0%, #1E3562 60%, #244C80 100%)',
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icons/icon-192x192.png"
              alt="YINGO E-SARABAN DIGITAL"
              className="w-11 h-11 rounded-xl ring-1 ring-[#DFB55C]/45 shrink-0"
            />
            <div className="min-w-0">
              <h3 id="ios-install-title" className="text-sm font-semibold text-white truncate">
                ติดตั้งแอปบน {isIPad ? 'iPad' : 'iPhone และ iPad'}
              </h3>
              <p className="text-xs text-[#F7E6B9] truncate">YINGO E-SARABAN DIGITAL</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 shrink-0"
            aria-label="ปิดหน้าต่างแนะนำการติดตั้ง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Steps */}
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-2.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <Smartphone className="w-4 h-4 text-[#1E3A8A] shrink-0 mt-0.5" />
            <span>
              เบราว์เซอร์บน iOS / iPadOS ใช้การเพิ่มผ่านเมนูแชร์ของ Safari เพื่อเปิดใช้งานแบบเต็มจอและรองรับการแจ้งเตือนจากหน้าจอโฮม
            </span>
          </div>

          <ol className="space-y-2.5">
            {IOS_STEPS.map((step, index) => (
              <li
                key={step}
                className="flex items-center gap-3 text-sm text-slate-800 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5"
              >
                <span className="w-6 h-6 rounded-full bg-[#101B38] text-[#DFB55C] text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                  {index + 1}
                </span>
                <span className="flex-1 leading-snug">{step}</span>
                {index === 1 && <Share className="w-4 h-4 text-[#1E3A8A] shrink-0" aria-hidden="true" />}
                {index === 2 && <PlusSquare className="w-4 h-4 text-[#1E3A8A] shrink-0" aria-hidden="true" />}
              </li>
            ))}
          </ol>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#101B38] text-white text-sm font-semibold rounded-xl hover:bg-[#1E3562] transition-colors"
          >
            เข้าใจแล้ว
          </button>
        </div>
      </div>
    </div>
  );
}
