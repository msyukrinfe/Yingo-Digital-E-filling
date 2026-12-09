import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Edit3, Loader2, Search, ShieldCheck, Users, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  fetchActiveStaffDirectory,
  updateAccountApprovalAndRoles,
  updateOwnProfile,
} from '../../services/auth.service';
import { ROLE_LABELS, StatusChip } from '../../components/ui/StatusBadge';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import type { AccountStatus, StaffProfile, UserRole } from '../../types/saraban';

const ALL_ROLES: UserRole[] = ['SYSTEM_ADMIN', 'DIRECTOR', 'SARABAN_OFFICER', 'STAFF'];

export function StaffDirectoryPage() {
  const { firebaseUser, userProfile, departments, hasRole, refreshProfile } = useAuth();
  const isAdmin = hasRole('SYSTEM_ADMIN');

  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AccountStatus>('ALL');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Edit own profile modal
  const [editSelfOpen, setEditSelfOpen] = useState(false);
  const [prefix, setPrefix] = useState(userProfile?.prefix || '');
  const [firstName, setFirstName] = useState(userProfile?.firstName || '');
  const [lastName, setLastName] = useState(userProfile?.lastName || '');
  const [position, setPosition] = useState(userProfile?.position || '');
  const [departmentId, setDepartmentId] = useState(userProfile?.departmentId || departments[0]?.id || 'dept_admin');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [saving, setSaving] = useState(false);

  // Admin approval/role modal
  const [adminEditTarget, setAdminEditTarget] = useState<StaffProfile | null>(null);
  const [editStatus, setEditStatus] = useState<AccountStatus>('ACTIVE');
  const [editRoles, setEditRoles] = useState<UserRole[]>(['STAFF']);
  const [editDeptId, setEditDeptId] = useState('');
  const [editPosition, setEditPosition] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchActiveStaffDirectory();
      setStaff(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดทำเนียบบุคลากรได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const handleSaveOwnProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    setError(null);
    try {
      const deptName = departments.find((d) => d.id === departmentId)?.name || 'งานบริหารทั่วไป';
      await updateOwnProfile({
        uid: firebaseUser.uid,
        prefix,
        firstName,
        lastName,
        position,
        departmentId,
        departmentName: deptName,
        phone,
      });
      await refreshProfile();
      await loadStaff();
      setEditSelfOpen(false);
      setNotice('บันทึกข้อมูลส่วนตัวเรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลส่วนตัวได้');
    } finally {
      setSaving(false);
    }
  };

  const openAdminModal = (member: StaffProfile) => {
    setAdminEditTarget(member);
    setEditStatus(member.accountStatus);
    setEditRoles(member.roles?.length ? member.roles : ['STAFF']);
    setEditDeptId(member.departmentId);
    setEditPosition(member.position);
    setRejectionReason('');
  };

  const handleAdminSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEditTarget || !firebaseUser || !userProfile) return;
    if (editRoles.length === 0) {
      setError('กรุณาเลือกบทบาทอย่างน้อย 1 บทบาท');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const deptName = departments.find((d) => d.id === editDeptId)?.name || adminEditTarget.departmentName || '';
      await updateAccountApprovalAndRoles({
        targetUid: adminEditTarget.uid,
        targetName: adminEditTarget.displayName,
        accountStatus: editStatus,
        roles: editRoles,
        departmentId: editDeptId,
        departmentName: deptName,
        position: editPosition,
        rejectionReason: rejectionReason || undefined,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
      });
      setAdminEditTarget(null);
      setNotice(`อัปเดตสิทธิ์และสถานะของ ${adminEditTarget.displayName} แล้ว`);
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสิทธิ์ผู้ใช้งานได้');
    } finally {
      setSaving(false);
    }
  };

  const toggleRole = (role: UserRole) => {
    setEditRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const filtered = staff.filter((m) => {
    if (!isAdmin && m.accountStatus !== 'ACTIVE') return false;
    if (isAdmin && statusFilter !== 'ALL' && m.accountStatus !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${m.displayName} ${m.position} ${m.departmentName || ''} ${m.email}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">ทำเนียบครูและบุคลากร</h2>
          <p className="text-sm text-slate-500">
            ข้อมูลบุคลากรจากฐานข้อมูลกลาง (ผู้ใช้ทั่วไปแก้ไขเฉพาะข้อมูลส่วนตัว ไม่สามารถแก้ไขบทบาทหรือสถานะบัญชีตนเองได้)
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setPrefix(userProfile?.prefix || '');
            setFirstName(userProfile?.firstName || '');
            setLastName(userProfile?.lastName || '');
            setPosition(userProfile?.position || '');
            setDepartmentId(userProfile?.departmentId || departments[0]?.id || 'dept_admin');
            setPhone(userProfile?.phone || '');
            setEditSelfOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Edit3 className="w-4 h-4 text-[#1E3A8A]" />
          แก้ไขข้อมูลส่วนตัวของฉัน
        </button>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อ, ตำแหน่ง, กลุ่มงาน หรืออีเมล..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        {isAdmin && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AccountStatus)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">ทุกสถานะบัญชี</option>
            <option value="PENDING_APPROVAL">รออนุมัติบัญชี</option>
            <option value="ACTIVE">ใช้งานปกติ</option>
            <option value="SUSPENDED">ระงับบัญชี</option>
            <option value="REJECTED">ไม่อนุมัติ</option>
          </select>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดทำเนียบบุคลากร...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ไม่พบข้อมูลบุคลากร</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">ชื่อ - นามสกุล</th>
                  <th className="py-3 px-4">ตำแหน่ง / กลุ่มงาน</th>
                  <th className="py-3 px-4">บทบาทในระบบ</th>
                  <th className="py-3 px-4">สถานะบัญชี</th>
                  {isAdmin && <th className="py-3 px-4 text-right">จัดการสิทธิ์</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((m) => (
                  <tr key={m.staffId} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{m.displayName}</div>
                      <div className="text-xs text-slate-500">
                        {m.email} {m.phone ? `· ${m.phone}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900">{m.position}</div>
                      <div className="text-xs text-slate-500">{m.departmentName || m.departmentId}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {m.roles?.map((r) => (
                          <span
                            key={r}
                            className="text-xs px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded"
                          >
                            {ROLE_LABELS[r]}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusChip status={m.accountStatus} />
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openAdminModal(m)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          อนุมัติ / กำหนดสิทธิ์
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Own Profile Modal */}
      {editSelfOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900">แก้ไขข้อมูลส่วนตัว</h3>
              <button type="button" onClick={() => setEditSelfOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveOwnProfile} className="space-y-3.5">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">คำนำหน้า</label>
                  <input
                    type="text"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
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
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มงาน</label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {departments.map((d) => (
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
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditSelfOpen(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg"
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
                </button>
              </div>
            </form>
            <PWAInstallButton variant="login" />
          </div>
        </div>
      )}

      {/* Admin Role & Approval Modal */}
      {adminEditTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                อนุมัติบัญชีและกำหนดสิทธิ์: {adminEditTarget.displayName}
              </h3>
              <button type="button" onClick={() => setAdminEditTarget(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdminSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">สถานะบัญชี</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="PENDING_APPROVAL">PENDING_APPROVAL (รออนุมัติ)</option>
                  <option value="ACTIVE">ACTIVE (อนุมัติใช้งาน)</option>
                  <option value="SUSPENDED">SUSPENDED (ระงับบัญชี)</option>
                  <option value="REJECTED">REJECTED (ไม่อนุมัติ)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">บทบาทที่ได้รับอนุญาต</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_ROLES.map((r) => (
                    <label
                      key={r}
                      className="flex items-center gap-2 p-2.5 border border-slate-200 rounded-lg text-xs font-medium cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={editRoles.includes(r)}
                        onChange={() => toggleRole(r)}
                      />
                      <span>{ROLE_LABELS[r]}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มงาน</label>
                  <select
                    value={editDeptId}
                    onChange={(e) => setEditDeptId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ตำแหน่ง</label>
                  <input
                    type="text"
                    value={editPosition}
                    onChange={(e) => setEditPosition(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {(editStatus === 'REJECTED' || editStatus === 'SUSPENDED') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">เหตุผล</label>
                  <input
                    type="text"
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="ระบุเหตุผลการไม่อนุมัติหรือระงับบัญชี"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setAdminEditTarget(null)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกการเปลี่ยนแปลง'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
