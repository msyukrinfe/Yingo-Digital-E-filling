import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, CheckCheck, ExternalLink, Info, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  getWebPushCapability,
  enableWebPushForUser,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  type WebPushCapability,
} from '../../services/messaging.service';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { formatThaiDateTime } from '../../utils/thaiDate';

export function NotificationsPage() {
  const { firebaseUser, notifications, unreadCount } = useAuth();
  const navigate = useNavigate();

  const [pushCapability, setPushCapability] = useState<WebPushCapability>({
    supported: false,
    requiresHomeScreenInstall: false,
  });
  const [pushPermission, setPushPermission] = useState<string>('default');
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getWebPushCapability().then((cap) => {
      setPushCapability(cap);
      if (typeof Notification !== 'undefined') {
        setPushPermission(Notification.permission);
      }
    });
  }, []);

  const handleEnablePush = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    setPushMsg(null);
    try {
      const res = await enableWebPushForUser(firebaseUser.uid);
      setPushMsg(res.message);
      if (typeof Notification !== 'undefined') {
        setPushPermission(Notification.permission);
      }
    } catch (err) {
      setPushMsg(err instanceof Error ? err.message : 'ไม่สามารถตั้งค่า Web Push ได้');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ศูนย์แจ้งเตือน · ยังไม่ได้อ่าน {unreadCount} รายการ
          </h2>
          <p className="text-sm text-slate-500">
            แจ้งเตือนแบบเรียลไทม์ภายในระบบ และรองรับการแจ้งเตือนผ่านเบราว์เซอร์ (Web Push) โดยไม่แสดงข้อมูลราชการอ่อนไหวบนหน้าจอล็อก
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllNotificationsAsRead(notifications)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] whitespace-nowrap shrink-0"
          >
            <CheckCheck className="w-4 h-4" />
            ทำเครื่องหมายว่าอ่านแล้วทั้งหมด
          </button>
        )}
      </div>

      {/* PWA Installation Card in User Settings */}
      <PWAInstallButton variant="settings" />

      {/* Web Push Settings Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-50 text-[#1E3A8A] flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                การแจ้งเตือนผ่านเบราว์เซอร์ (FCM HTTP v1 Web Push ผ่าน Backend API · 0 บาท)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {pushCapability.supported
                  ? `สถานะสิทธิ์เบราว์เซอร์: ${
                      pushPermission === 'granted'
                        ? 'อนุญาตแล้ว'
                        : pushPermission === 'denied'
                        ? 'ถูกปฏิเสธ (ยังรับแจ้งเตือนในแอปได้ปกติ)'
                        : 'ยังไม่ได้เปิดใช้งาน'
                    }`
                  : pushCapability.reason ||
                    'เบราว์เซอร์นี้ไม่รองรับ Web Push แต่ระบบแจ้งเตือนภายในแอปยังคงทำงานปกติ'}
              </p>
            </div>
          </div>

          {pushCapability.supported && pushPermission !== 'granted' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleEnablePush}
              className="px-4 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {busy ? 'กำลังลงทะเบียนอุปกรณ์...' : 'ขออนุญาตเปิดรับแจ้งเตือนบนอุปกรณ์นี้'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          <ShieldCheck className="w-4 h-4 text-[#1E3A8A] shrink-0" />
          <span>
            เพื่อความปลอดภัยของข้อมูลราชการ ข้อความ Web Push จะแสดงเฉพาะข้อความทั่วไปและตรวจสอบสิทธิ์ก่อนเปิดเอกสารทุกครั้ง
          </span>
        </div>

        {pushMsg && (
          <div className="flex items-center gap-2 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
            <Info className="w-4 h-4 shrink-0" />
            <span>{pushMsg}</span>
          </div>
        )}
      </div>

      {/* Notification List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {notifications.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Bell className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ยังไม่มีรายการแจ้งเตือน</div>
            <p className="text-sm text-slate-500">
              เมื่อมีข้อสั่งการ การมอบหมายงาน หรือการอนุมัติบัญชี รายการแจ้งเตือนจะปรากฏที่นี่แบบเรียลไทม์
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {notifications.map((noti) => (
              <div
                key={noti.id}
                className={`p-4 flex items-start justify-between gap-4 ${
                  noti.isRead ? 'bg-white' : 'bg-blue-50/50'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-sm font-semibold ${
                        noti.isRead ? 'text-slate-800' : 'text-[#172554]'
                      }`}
                    >
                      {noti.title}
                    </span>
                    {!noti.isRead && (
                      <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-[#D97706] text-white rounded">
                        ใหม่
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600">{noti.message}</p>
                  <div className="text-xs text-slate-400 tabular-nums">
                    {formatThaiDateTime(noti.createdAt)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!noti.isRead && (
                    <button
                      type="button"
                      onClick={() => markNotificationAsRead(noti.id)}
                      className="px-2.5 py-1 text-xs text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      อ่านแล้ว
                    </button>
                  )}
                  {noti.targetRoute && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!noti.isRead) await markNotificationAsRead(noti.id);
                        navigate(noti.targetRoute || '/dashboard');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1E3A8A] text-white rounded hover:bg-[#172554]"
                    >
                      <span>เปิดดู</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
