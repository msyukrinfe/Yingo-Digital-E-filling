import React, { useState } from 'react';
import { Clock, LogOut, MailCheck, RefreshCw, ShieldAlert, UserCheck, XCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  createPendingProfile,
  DEFAULT_DEPARTMENTS,
  logoutUser,
  resendVerificationEmail,
} from '../../services/auth.service';
import { StatusChip } from '../../components/ui/StatusBadge';
import { BrandHeader } from '../../components/branding/BrandHeader';

export function AccountStatusGate({ children }: { children: React.ReactNode }) {
  const { firebaseUser, userProfile, refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Onboarding form if signed in with Google without a Firestore profile yet
  const [prefix, setPrefix] = useState('');
  const [firstName, setFirstName] = useState(() => firebaseUser?.displayName?.split(' ')[0] || '');
  const [lastName, setLastName] = useState(
    () => firebaseUser?.displayName?.split(' ').slice(1).join(' ') || ''
  );
  const [position, setPosition] = useState('');
  const [departmentId, setDepartmentId] = useState(DEFAULT_DEPARTMENTS[0].id);
  const [phone, setPhone] = useState('');

  if (!firebaseUser) return null;

  const handleResend = async () => {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await resendVerificationEmail();
      setMsg('ส่งอีเมลยืนยันอีกครั้งเรียบร้อยแล้ว กรุณาตรวจสอบกล่องข้อความ (Inbox / Spam)');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'ไม่สามารถส่งอีเมลยืนยันได้');
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await refreshProfile();
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !position.trim()) {
      setErr('กรุณากรอกชื่อ นามสกุล และตำแหน่งให้ครบถ้วน');
      return;
    }
    setBusy(true);
    setErr(null);
    const deptName = DEFAULT_DEPARTMENTS.find((d) => d.id === departmentId)?.name || 'งานบริหารทั่วไป';
    try {
      await createPendingProfile(firebaseUser, {
        prefix,
        firstName,
        lastName,
        position,
        departmentId,
        departmentName: deptName,
        phone,
      });
      await refreshProfile();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'ไม่สามารถบันทึกข้อมูลคำขอได้');
    } finally {
      setBusy(false);
    }
  };

  // Gate 1: Email verification required
  if (!firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div
            className="px-6 py-4 border-b border-[#DFB55C]/25"
            style={{
              background: 'linear-gradient(135deg, #101B38 0%, #1E3562 55%, #244C80 100%)',
            }}
          >
            <BrandHeader size="sm" />
          </div>
          <div className="p-8">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mb-4">
            <MailCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 mb-2">กรุณายืนยันอีเมลของคุณ</h1>
          <p className="text-sm text-slate-600 mb-4 leading-relaxed">
            ระบบได้ส่งลิงก์ยืนยันตัวตนไปยังอีเมล{' '}
            <span className="font-semibold text-slate-900">{firebaseUser.email}</span>{' '}
            กรุณากดลิงก์ในอีเมลเพื่อยืนยันความถูกต้องก่อนดำเนินการต่อ
          </p>
          {msg && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-4">{msg}</p>}
          {err && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-4">{err}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleRefresh}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
            >
              <RefreshCw className="w-4 h-4" />
              ตรวจสอบสถานะอีกครั้ง
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleResend}
              className="px-4 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
            >
              ส่งอีเมลยืนยันซ้ำ
            </button>
            <button
              type="button"
              onClick={logoutUser}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-slate-600 hover:text-slate-900 ml-auto"
            >
              <LogOut className="w-4 h-4" />
              ออกจากระบบ
            </button>
          </div>
          </div>
        </div>
      </div>
    );
  }

  // Gate 2: Profile does not exist yet (e.g. first Google login for non-bootstrap user)
  if (!userProfile) {
    return (
      <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div
            className="px-6 py-4 border-b border-[#DFB55C]/25"
            style={{
              background: 'linear-gradient(135deg, #101B38 0%, #1E3562 55%, #244C80 100%)',
            }}
          >
            <BrandHeader size="sm" />
          </div>
          <div className="p-8">
          <div className="mb-4">
            <h1 className="text-lg font-bold text-slate-900">กรอกข้อมูลบุคลากรเพื่อขออนุมัติใช้งาน</h1>
            <p className="text-xs text-slate-500 mt-0.5">{firebaseUser.email}</p>
          </div>
          {err && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-4">{err}</p>}
          <form onSubmit={handleCompleteOnboarding} className="space-y-3.5">
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">คำนำหน้า</label>
                <input
                  type="text"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="นาย/นาง/น.ส."
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อ *</label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">นามสกุล *</label>
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ตำแหน่ง *</label>
              <input
                type="text"
                required
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="เช่น ครู / เจ้าหน้าที่สารบรรณ"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มงาน *</label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {DEFAULT_DEPARTMENTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={logoutUser}
                className="text-sm text-slate-600 hover:text-slate-900"
              >
                ออกจากระบบ
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
              >
                <UserCheck className="w-4 h-4" />
                ส่งคำขออนุมัติบัญชี
              </button>
            </div>
          </form>
          </div>
        </div>
      </div>
    );
  }

  // Gate 3: Account status must be ACTIVE
  if (userProfile.accountStatus !== 'ACTIVE') {
    const status = userProfile.accountStatus;
    const isRejected = status === 'REJECTED';
    const isSuspended = status === 'SUSPENDED';

    return (
      <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div
            className="px-6 py-4 border-b border-[#DFB55C]/25"
            style={{
              background: 'linear-gradient(135deg, #101B38 0%, #1E3562 55%, #244C80 100%)',
            }}
          >
            <BrandHeader size="sm" />
          </div>
          <div className="p-8">
          <div className="flex items-center justify-between mb-5">
            <div
              className={`w-12 h-12 rounded-full flex items-center justify-center ${
                isRejected || isSuspended
                  ? 'bg-red-50 text-red-600'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {isRejected ? (
                <XCircle className="w-6 h-6" />
              ) : isSuspended ? (
                <ShieldAlert className="w-6 h-6" />
              ) : (
                <Clock className="w-6 h-6" />
              )}
            </div>
            <StatusChip status={status} />
          </div>

          <h1 className="text-xl font-bold text-slate-900 mb-2">
            {status === 'PENDING_APPROVAL' && 'บัญชีของคุณอยู่ระหว่างรอการอนุมัติ'}
            {status === 'REJECTED' && 'คำขอเปิดบัญชีไม่ได้รับการอนุมัติ'}
            {status === 'SUSPENDED' && 'บัญชีผู้ใช้งานถูกระงับชั่วคราว'}
          </h1>

          <p className="text-sm text-slate-600 mb-4 leading-relaxed">
            {status === 'PENDING_APPROVAL' &&
              'ผู้ดูแลระบบ (SYSTEM_ADMIN) กำลังตรวจสอบข้อมูลตำแหน่ง กลุ่มงาน และกำหนดบทบาทการใช้งานของคุณ ท่านจะสามารถเข้าถึงทะเบียนราชการได้เมื่อบัญชีได้รับการอนุมัติแล้ว'}
            {status === 'REJECTED' &&
              `คำขอของคุณไม่ผ่านการอนุมัติ${userProfile.rejectionReason ? `: ${userProfile.rejectionReason}` : ''}`}
            {status === 'SUSPENDED' &&
              `บัญชีนี้ถูกระงับสิทธิ์การเข้าถึงข้อมูลราชการ${userProfile.rejectionReason ? ` เหตุผล: ${userProfile.rejectionReason}` : ''} กรุณาติดต่อผู้ดูแลระบบ`}
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-sm text-slate-700 space-y-1 mb-6">
            <div>
              <span className="text-slate-500">ชื่อผู้ใช้งาน:</span> {userProfile.displayName}
            </div>
            <div>
              <span className="text-slate-500">ตำแหน่ง:</span> {userProfile.position}
            </div>
            <div>
              <span className="text-slate-500">กลุ่มงาน:</span> {userProfile.departmentName || userProfile.departmentId}
            </div>
            <div>
              <span className="text-slate-500">อีเมล:</span> {userProfile.email}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              disabled={busy}
              onClick={handleRefresh}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
            >
              <RefreshCw className="w-4 h-4" />
              รีเฟรชสถานะ
            </button>
            <button
              type="button"
              onClick={logoutUser}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
            >
              <LogOut className="w-4 h-4" />
              ออกจากระบบ
            </button>
          </div>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
