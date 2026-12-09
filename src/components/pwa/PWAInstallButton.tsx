import { useState } from 'react';
import { CheckCircle2, Download, Info, Smartphone } from 'lucide-react';
import { usePWA } from '../../contexts/PWAContext';
import { IOSInstallGuideModal } from './IOSInstallGuideModal';

interface PWAInstallButtonProps {
  variant?: 'login' | 'sidebar' | 'settings';
  className?: string;
}

export function PWAInstallButton({ variant = 'login', className = '' }: PWAInstallButtonProps) {
  const { isInstalled, isInstallable, isIOS, isIPad, installStatus, promptInstall } = usePWA();
  const [iosModalOpen, setIosModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleInstallClick = async () => {
    setFeedback(null);
    if (isInstallable) {
      const outcome = await promptInstall();
      if (outcome === 'dismissed') {
        setFeedback('คุณสามารถกดติดตั้งแอปได้อีกครั้งเมื่อพร้อมใช้งาน');
      }
      return;
    }
    if (isIOS) {
      setIosModalOpen(true);
    }
  };

  // Suppress button on Login & Sidebar when already running as installed standalone app
  if (isInstalled && variant !== 'settings') {
    return null;
  }

  // On Login & Sidebar, show only when browser supports installation or is iOS/iPadOS
  if (variant !== 'settings' && !isInstallable && !isIOS) {
    return null;
  }

  if (variant === 'settings') {
    return (
      <>
        <div className={`bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3 ${className}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <img
                src="/icons/icon-192x192.png"
                alt="YINGO E-SARABAN DIGITAL"
                className="w-10 h-10 rounded-lg border border-[#DFB55C]/40 shrink-0"
              />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  ติดตั้งแอปพลิเคชัน (PWA)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isInstalled
                    ? 'กำลังเปิดใช้งานจากแอปที่ติดตั้งแล้ว (Standalone Mode)'
                    : isInstallable
                    ? 'เบราว์เซอร์นี้รองรับการติดตั้งลงบนหน้าจอหลักเพื่อเปิดใช้งานแบบแอป'
                    : isIOS
                    ? `รองรับการเพิ่มลงหน้าจอโฮมบน ${isIPad ? 'iPad' : 'iPhone / iPad'} ผ่าน Safari`
                    : 'เบราว์เซอร์ปัจจุบันไม่รองรับการเรียกหน้าต่างติดตั้งอัตโนมัติ หรือยังไม่มีเงื่อนไขการติดตั้งในเซสชันนี้'}
                </p>
              </div>
            </div>

            {isInstalled ? (
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
                <span>ติดตั้งแล้ว</span>
              </div>
            ) : (isInstallable || isIOS) && (
              <button
                type="button"
                disabled={installStatus === 'prompting'}
                onClick={handleInstallClick}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold bg-[#101B38] text-[#F7E6B9] border border-[#DFB55C]/40 rounded-lg hover:bg-[#1E3562] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isIOS ? <Smartphone className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                <span>{installStatus === 'prompting' ? 'กำลังเปิดหน้าต่างติดตั้ง...' : 'ติดตั้งแอป'}</span>
              </button>
            )}
          </div>

          {feedback && (
            <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <Info className="w-4 h-4 text-[#1E3A8A] shrink-0" />
              <span>{feedback}</span>
            </div>
          )}
        </div>

        <IOSInstallGuideModal
          open={iosModalOpen}
          onClose={() => setIosModalOpen(false)}
          isIPad={isIPad}
        />
      </>
    );
  }

  if (variant === 'sidebar') {
    return (
      <>
        <div className={`px-3 py-3 border-t border-[#DFB55C]/20 ${className}`}>
          <button
            type="button"
            disabled={installStatus === 'prompting'}
            onClick={handleInstallClick}
            className="w-full min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[#F7E6B9] bg-white/10 hover:bg-white/15 border border-[#DFB55C]/35 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {isIOS ? <Smartphone className="w-4 h-4 text-[#DFB55C] shrink-0" /> : <Download className="w-4 h-4 text-[#DFB55C] shrink-0" />}
            <span>ติดตั้งแอป</span>
          </button>
        </div>

        <IOSInstallGuideModal
          open={iosModalOpen}
          onClose={() => setIosModalOpen(false)}
          isIPad={isIPad}
        />
      </>
    );
  }

  // Default: compact Navy & Champagne Gold button for bottom of Login card
  return (
    <>
      <div className={`pt-4 mt-4 border-t border-slate-100 ${className}`}>
        <button
          type="button"
          disabled={installStatus === 'prompting'}
          onClick={handleInstallClick}
          className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-[#101B38] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#DFB55C]/60 transition-colors whitespace-nowrap disabled:opacity-50"
        >
          {isIOS ? <Smartphone className="w-4 h-4 text-[#B45309] shrink-0" /> : <Download className="w-4 h-4 text-[#B45309] shrink-0" />}
          <span>ติดตั้งแอป</span>
        </button>
        {feedback && <p className="text-[11px] text-slate-500 text-center mt-1.5">{feedback}</p>}
      </div>

      <IOSInstallGuideModal
        open={iosModalOpen}
        onClose={() => setIosModalOpen(false)}
        isIPad={isIPad}
      />
    </>
  );
}
