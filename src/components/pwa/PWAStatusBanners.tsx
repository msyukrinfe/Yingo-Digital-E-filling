import { useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { usePWA } from '../../contexts/PWAContext';
import { ConfirmDialog } from '../ui/ConfirmDialog';

export function PWAStatusBanners() {
  const { isOnline, needRefresh, hasUnsavedWork, applyUpdate, dismissUpdateBanner } = usePWA();
  const [confirmUpdateOpen, setConfirmUpdateOpen] = useState(false);
  const [updating, setUpdating] = useState(false);

  const handleUpdateClick = async () => {
    if (hasUnsavedWork) {
      setConfirmUpdateOpen(true);
      return;
    }
    setUpdating(true);
    try {
      await applyUpdate();
    } finally {
      setUpdating(false);
    }
  };

  const handleConfirmUpdateWithUnsaved = async () => {
    setUpdating(true);
    try {
      await applyUpdate();
    } finally {
      setUpdating(false);
      setConfirmUpdateOpen(false);
    }
  };

  return (
    <>
      <div className="fixed bottom-3 right-3 left-3 sm:left-auto sm:max-w-md z-50 flex flex-col gap-2 pointer-events-none pb-[env(safe-area-inset-bottom)] no-print">
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex items-start gap-2.5 rounded-xl bg-[#991B1B] text-white px-4 py-3 text-xs shadow-lg border border-red-400/30"
          >
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="leading-snug">
              <div className="font-semibold">
                ไม่สามารถเชื่อมต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต
              </div>
              <div className="text-red-100 mt-0.5">
                การออกเลขทะเบียน ยืนยันเกษียน และมอบหมายงานต้องเชื่อมต่อเครือข่าย
              </div>
            </div>
          </div>
        )}

        {needRefresh && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl bg-[#101B38] text-white px-4 py-3 text-xs shadow-lg border border-[#DFB55C]/45"
          >
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw className="w-4 h-4 text-[#DFB55C] shrink-0" />
              <span className="font-medium truncate">มีแอปเวอร์ชันใหม่พร้อมใช้งาน</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={dismissUpdateBanner}
                className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white rounded-lg"
              >
                ภายหลัง
              </button>
              <button
                type="button"
                disabled={updating}
                onClick={handleUpdateClick}
                className="px-3 py-1.5 text-xs font-semibold bg-[#DFB55C] text-[#101B38] rounded-lg hover:bg-[#F7E6B9] transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {updating ? 'กำลังอัปเดต...' : 'อัปเดตแอป'}
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmUpdateOpen}
        title="พบข้อมูลหรือลายมือที่ยังไม่บันทึก"
        description="คุณมีแบบฟอร์มที่กำลังแก้ไขหรือการเกษียนหนังสือที่ยังไม่ได้บันทึก หากอัปเดตแอปตอนนี้หน้าจอจะรีโหลดและข้อมูลที่ยังไม่บันทึกอาจสูญหาย แนะนำให้บันทึกฉบับร่างก่อน"
        confirmLabel="อัปเดตและรีโหลดทันที"
        danger
        loading={updating}
        onConfirm={handleConfirmUpdateWithUnsaved}
        onCancel={() => setConfirmUpdateOpen(false)}
      />
    </>
  );
}
