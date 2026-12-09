import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  DatabaseBackup,
  ExternalLink,
  FileSearch,
  FolderCheck,
  HardDrive,
  Hash,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, firebaseConfigData, isAppCheckConfigured, isEmulatorEnabled, isVapidConfigured } from '../../services/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { writeAuditLog } from '../../services/audit.service';
import {
  ensureDriveFoldersSetup,
  pingBackendHealth,
  triggerDriveBackup,
  verifyBackendConnections,
  type LiveConnectionsVerification,
} from '../../services/backend.service';
import {
  fetchLiveSystemResourceReport,
  FREE_TIER_LIMITS,
  type LiveSystemResourceReport,
} from '../../services/quota.service';
import { formatThaiDateTime } from '../../utils/thaiDate';
import { StatusChip } from '../../components/ui/StatusBadge';
import type { AuditLogRecord, FiscalYear, NumberingPolicy, NumberingSeries, ResetCycle } from '../../types/saraban';

type AdminTab = 'organization' | 'fiscal_years' | 'numbering' | 'departments' | 'audit' | 'monitor' | 'health';

const SERIES_LABELS: Record<NumberingSeries, string> = {
  INBOUND: 'ทะเบียนหนังสือรับ',
  OUTBOUND: 'ทะเบียนหนังสือส่ง',
  ORDER: 'ทะเบียนคำสั่งสถานศึกษา',
  CERTIFICATE: 'ทะเบียนหนังสือรับรอง',
  DIPLOMA: 'ทะเบียนวุฒิบัตร (วบ.ยอ.)',
  AWARD: 'ทะเบียนเกียรติบัตร (กบ.ยอ.)',
};

export function AdminPage() {
  const {
    firebaseUser,
    userProfile,
    systemSetting,
    fiscalYears,
    departments,
    numberingPolicies,
    isConnectionReady,
    refreshReferenceData,
  } = useAuth();

  const [tab, setTab] = useState<AdminTab>('organization');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Organization Settings State
  const [orgName, setOrgName] = useState(systemSetting?.organizationName || 'ศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งอ');
  const [shortName, setShortName] = useState(systemSetting?.shortName || 'สกร.ระดับอำเภอยี่งอ');
  const [officialCode, setOfficialCode] = useState(systemSetting?.officialCode || 'ศธ 07119/');
  const [address, setAddress] = useState(systemSetting?.address || '');
  const [contactInfo, setContactInfo] = useState(systemSetting?.contactInfo || '');
  const [certTypesRaw, setCertTypesRaw] = useState(
    (systemSetting?.certificateTypes || []).join('\n')
  );

  // Fiscal Year State
  const [newFyBE, setNewFyBE] = useState<number>(2571);

  // Department State
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');

  // Audit Logs
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // System Resource Monitor & Live Connection Verification
  const [resourceReport, setResourceReport] = useState<LiveSystemResourceReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [runningDriveCheck, setRunningDriveCheck] = useState(false);
  const [liveVerification, setLiveVerification] = useState<LiveConnectionsVerification | null>(null);
  const [verifyingConnections, setVerifyingConnections] = useState(false);

  // Editable Policies
  const [policyDrafts, setPolicyDrafts] = useState<Record<NumberingSeries, NumberingPolicy>>(numberingPolicies);

  useEffect(() => {
    setPolicyDrafts(numberingPolicies);
  }, [numberingPolicies]);

  useEffect(() => {
    if (systemSetting) {
      setOrgName(systemSetting.organizationName);
      setShortName(systemSetting.shortName);
      setOfficialCode(systemSetting.officialCode);
      setAddress(systemSetting.address || '');
      setContactInfo(systemSetting.contactInfo || '');
      setCertTypesRaw((systemSetting.certificateTypes || []).join('\n'));
    }
  }, [systemSetting]);

  const loadAuditLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const q = query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(100));
      const snap = await getDocs(q);
      setAuditLogs(snap.docs.map((d) => d.data() as AuditLogRecord));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลด Audit Log ได้');
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  const loadResourceReport = useCallback(async () => {
    setLoadingReport(true);
    setError(null);
    try {
      const report = await fetchLiveSystemResourceReport();
      setResourceReport(report);
      if (report.backendHealth.verification) {
        setLiveVerification(report.backendHealth.verification);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถดึงรายงานทรัพยากรระบบได้');
    } finally {
      setLoadingReport(false);
    }
  }, []);

  const handleVerifyLiveConnections = useCallback(async () => {
    setVerifyingConnections(true);
    setError(null);
    setNotice(null);
    try {
      let result: LiveConnectionsVerification | null = null;
      try {
        result = await verifyBackendConnections();
      } catch {
        const healthRes = await pingBackendHealth(true);
        result = healthRes.verification || null;
      }
      if (result) {
        setLiveVerification(result);
        if (result.overallOk) {
          setNotice('ตรวจสอบการเชื่อมต่อจริงสำเร็จ: Firebase Admin SDK และ Google Drive API v3 พร้อมใช้งาน');
        } else if (result.configurationRequired) {
          setNotice('ตรวจสอบสถานะแล้ว: ระบบอยู่ในโหมด Configuration Required (บางฟังก์ชันฝั่ง Server ถูกปิดไว้ชั่วคราวจนกว่าจะตั้งค่า Server Env Vars)');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบการเชื่อมต่อระบบหลังบ้านได้');
    } finally {
      setVerifyingConnections(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'audit') {
      loadAuditLogs();
    } else if (tab === 'monitor' || tab === 'health') {
      loadResourceReport();
    }
  }, [tab, loadAuditLogs, loadResourceReport]);

  const handleRunDriveBackup = async () => {
    setRunningBackup(true);
    setError(null);
    setNotice(null);
    try {
      const res = await triggerDriveBackup();
      setNotice(`สำรองฐานข้อมูล (${res.totalRecords} รายการ) ไปยัง Google Drive สำเร็จ: ${res.fileName}`);
      await loadResourceReport();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสำรองข้อมูลไปยัง Google Drive ได้');
    } finally {
      setRunningBackup(false);
    }
  };

  const handleEnsureDriveFolders = async () => {
    setRunningDriveCheck(true);
    setError(null);
    setNotice(null);
    try {
      const res = await ensureDriveFoldersSetup();
      setNotice(`ตรวจสอบและสร้างโฟลเดอร์หลัก "${res.rootFolder}" และโฟลเดอร์ย่อย ${res.subfolders.length} โฟลเดอร์บน Google Drive เรียบร้อยแล้ว`);
      await loadResourceReport();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบโฟลเดอร์ Google Drive ได้');
    } finally {
      setRunningDriveCheck(false);
    }
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setSaving(true);
    setError(null);
    try {
      const certTypes = certTypesRaw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await setDoc(doc(db, 'system_settings', 'organization'), {
        id: 'organization',
        organizationName: orgName.trim(),
        shortName: shortName.trim(),
        officialCode: officialCode.trim(),
        address: address.trim(),
        contactInfo: contactInfo.trim(),
        certificateTypes: certTypes,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid: firebaseUser.uid,
        actorNameSnapshot: userProfile.displayName,
        action: 'UPDATE_ORG_SETTINGS',
        resourceType: 'system_settings',
        resourceId: 'organization',
        changeSummary: `อัปเดตข้อมูลหน่วยงาน ${orgName} (${officialCode})`,
      });
      await refreshReferenceData();
      setNotice('บันทึกข้อมูลหน่วยงานเรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลหน่วยงานได้');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFiscalYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setError(null);
    const fyId = `FY_${newFyBE}`;
    if (fiscalYears.some((f) => f.id === fyId || f.yearBE === newFyBE)) {
      setError(`ปีงบประมาณ พ.ศ. ${newFyBE} มีอยู่ในระบบแล้ว ระบบไม่อนุญาตให้สร้างซ้ำหรือเขียนทับข้อมูลเดิม`);
      return;
    }

    setSaving(true);
    try {
      const yearAD = newFyBE - 543;
      await setDoc(doc(db, 'fiscal_years', fyId), {
        id: fyId,
        yearBE: newFyBE,
        yearAD,
        startDate: `${yearAD - 1}-10-01`,
        endDate: `${yearAD}-09-30`,
        status: 'OPEN',
        isDefault: false,
        allowBackdatedEdit: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid: firebaseUser.uid,
        actorNameSnapshot: userProfile.displayName,
        action: 'CREATE_FISCAL_YEAR',
        resourceType: 'fiscal_years',
        resourceId: fyId,
        changeSummary: `เปิดปีงบประมาณ พ.ศ. ${newFyBE} (ไม่รีเซตตัวนับเดิม)`,
      });
      await refreshReferenceData();
      setNotice(`เพิ่มปีงบประมาณ พ.ศ. ${newFyBE} เรียบร้อยแล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างปีงบประมาณได้');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFiscalYearStatus = async (fy: FiscalYear) => {
    if (!firebaseUser || !userProfile) return;
    const nextStatus = fy.status === 'OPEN' ? 'CLOSED' : 'OPEN';
    await updateDoc(doc(db, 'fiscal_years', fy.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: firebaseUser.uid,
      actorNameSnapshot: userProfile.displayName,
      action: 'TOGGLE_FISCAL_YEAR',
      resourceType: 'fiscal_years',
      resourceId: fy.id,
      changeSummary: `เปลี่ยนสถานะปีงบประมาณ ${fy.yearBE} เป็น ${nextStatus}`,
    });
    await refreshReferenceData();
    setNotice(`อัปเดตสถานะปีงบประมาณ ${fy.yearBE} แล้ว`);
  };

  const handleSetDefaultFiscalYear = async (fy: FiscalYear) => {
    const batch = writeBatch(db);
    for (const item of fiscalYears) {
      batch.update(doc(db, 'fiscal_years', item.id), {
        isDefault: item.id === fy.id,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await refreshReferenceData();
    setNotice(`ตั้งปีงบประมาณ พ.ศ. ${fy.yearBE} เป็นค่าเริ่มต้นแล้ว`);
  };

  const handleSavePolicy = async (series: NumberingSeries) => {
    if (!firebaseUser || !userProfile) return;
    const policy = policyDrafts[series];
    setSaving(true);
    try {
      await setDoc(doc(db, 'numbering_policies', series), {
        ...policy,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid: firebaseUser.uid,
        actorNameSnapshot: userProfile.displayName,
        action: 'UPDATE_NUMBERING_POLICY',
        resourceType: 'numbering_policies',
        resourceId: series,
        changeSummary: `อัปเดตนโยบายเลขทะเบียน ${series}: รูปแบบ ${policy.formatTemplate} รอบ ${policy.resetCycle}`,
      });
      await refreshReferenceData();
      setNotice(`บันทึกนโยบายเลขทะเบียน ${SERIES_LABELS[series]} แล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกนโยบายเลขทะเบียนได้');
    } finally {
      setSaving(false);
    }
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptCode.trim() || !deptName.trim() || !firebaseUser || !userProfile) return;
    const id = `dept_${deptCode.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
    setSaving(true);
    try {
      await setDoc(doc(db, 'departments', id), {
        id,
        code: deptCode.trim().toUpperCase(),
        name: deptName.trim(),
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid: firebaseUser.uid,
        actorNameSnapshot: userProfile.displayName,
        action: 'CREATE_DEPARTMENT',
        resourceType: 'departments',
        resourceId: id,
        changeSummary: `เพิ่มกลุ่มงาน ${deptName.trim()} (${deptCode.trim()})`,
      });
      setDeptCode('');
      setDeptName('');
      await refreshReferenceData();
      setNotice('เพิ่มกลุ่มงานใหม่เรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเพิ่มกลุ่มงานได้');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-slate-900">บริหารจัดการระบบ (System Administration)</h2>
        <p className="text-sm text-slate-500">
          การตั้งค่าองค์กร ปีงบประมาณ นโยบายเลขทะเบียน กลุ่มงาน และตรวจสอบ Audit Log
        </p>

        <div className="flex flex-wrap gap-1.5 mt-4 pt-3 border-t border-slate-100">
          {[
            { key: 'organization', label: 'ข้อมูลหน่วยงาน', icon: Building2 },
            { key: 'fiscal_years', label: 'ปีงบประมาณ', icon: Calendar },
            { key: 'numbering', label: 'นโยบายเลขทะเบียน', icon: Hash },
            { key: 'departments', label: 'กลุ่มงาน', icon: Plus },
            { key: 'audit', label: 'Audit Log', icon: FileSearch },
            { key: 'monitor', label: 'System Resource Monitor', icon: Activity },
            { key: 'health', label: 'สถานะและความพร้อมระบบ', icon: Server },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key as AdminTab)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  tab === item.key
                    ? 'bg-[#1E3A8A] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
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

      {/* Tab: Organization */}
      {tab === 'organization' && (
        <form onSubmit={handleSaveOrg} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 max-w-2xl">
          <h3 className="text-base font-semibold text-slate-900">ตั้งค่าข้อมูลหน่วยงานและตราสัญลักษณ์</h3>
          <div className="flex items-center gap-4 p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <img src="/logo.png" alt="Agency Seal" className="w-14 h-14 object-contain" />
            <div className="text-xs text-slate-600">
              ใช้ตราสัญลักษณ์ประจำศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งออย่างเป็นทางการ (<code className="font-mono">/logo.png</code>)
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อหน่วยงานเต็ม *</label>
            <input
              type="text"
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อย่อ *</label>
              <input
                type="text"
                required
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">รหัสหนังสือราชการ (Prefix) *</label>
              <input
                type="text"
                required
                value={officialCode}
                onChange={(e) => setOfficialCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ที่อยู่หน่วยงาน</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ข้อมูลติดต่อ</label>
            <input
              type="text"
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ประเภทหนังสือรับรอง (บรรทัดละ 1 ประเภท)
            </label>
            <textarea
              rows={4}
              value={certTypesRaw}
              onChange={(e) => setCertTypesRaw(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าหน่วยงาน'}
          </button>
        </form>
      )}

      {/* Tab: Fiscal Years */}
      {tab === 'fiscal_years' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateFiscalYear} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">เปิดปีงบประมาณใหม่ (พ.ศ.)</label>
              <input
                type="number"
                min={2565}
                max={2650}
                value={newFyBE}
                onChange={(e) => setNewFyBE(Number(e.target.value))}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
            >
              เพิ่มปีงบประมาณ
            </button>
            <p className="text-xs text-slate-500 w-full">
              การเพิ่มหรือสลับปีงบประมาณจะไม่ล้างข้อมูลเอกสารเดิม และไม่รีเซตตัวนับเลขทะเบียนที่เคยออกเลขแล้ว
            </p>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">ปีงบประมาณ</th>
                  <th className="py-3 px-4">ช่วงวันที่</th>
                  <th className="py-3 px-4">สถานะ</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fiscalYears.map((fy) => (
                  <tr key={fy.id}>
                    <td className="py-3 px-4 font-semibold tabular-nums">
                      พ.ศ. {fy.yearBE}{' '}
                      {fy.isDefault && (
                        <span className="ml-2 text-xs px-2 py-0.5 bg-blue-50 text-[#1E3A8A] border border-blue-200 rounded">
                          ค่าเริ่มต้น
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums">
                      {fy.startDate} ถึง {fy.endDate}
                    </td>
                    <td className="py-3 px-4">
                      <StatusChip status={fy.status} />
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      {!fy.isDefault && (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultFiscalYear(fy)}
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                        >
                          ตั้งเป็นค่าเริ่มต้น
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleFiscalYearStatus(fy)}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                      >
                        {fy.status === 'OPEN' ? 'ปิดปีงบประมาณ' : 'เปิดใช้งานอีกครั้ง'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Numbering Policies */}
      {tab === 'numbering' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900">
            นโยบายเลขทะเบียนใหม่จะมีผลกับการออกเลขครั้งถัดไป โดยไม่เปลี่ยนแปลงเลขเอกสารที่เคยจัดสรรแล้วในอดีต และห้ามรีเซต Counter ที่ใช้งานแล้ว
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(Object.keys(SERIES_LABELS) as NumberingSeries[]).map((series) => {
              const p = policyDrafts[series];
              if (!p) return null;
              return (
                <div key={series} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900">{SERIES_LABELS[series]}</h4>
                    <span className="text-xs font-mono text-slate-500">{series}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-slate-600 mb-1">คำนำหน้า (Prefix)</label>
                      <input
                        type="text"
                        value={p.prefix}
                        onChange={(e) =>
                          setPolicyDrafts((prev) => ({
                            ...prev,
                            [series]: { ...p, prefix: e.target.value },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">รูปแบบ (Template)</label>
                      <input
                        type="text"
                        value={p.formatTemplate}
                        onChange={(e) =>
                          setPolicyDrafts((prev) => ({
                            ...prev,
                            [series]: { ...p, formatTemplate: e.target.value },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">รอบการนับเลข (Reset Cycle)</label>
                      <select
                        value={p.resetCycle}
                        onChange={(e) =>
                          setPolicyDrafts((prev) => ({
                            ...prev,
                            [series]: { ...p, resetCycle: e.target.value as ResetCycle },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                      >
                        <option value="CALENDAR_YEAR">ปีปฏิทิน (ม.ค.–ธ.ค.)</option>
                        <option value="FISCAL_YEAR">ปีงบประมาณ (ต.ค.–ก.ย.)</option>
                        <option value="NEVER">ต่อเนื่องตลอดไป</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">จำนวนหลักเลข (Padding)</label>
                      <input
                        type="number"
                        min={0}
                        max={8}
                        value={p.padding}
                        onChange={(e) =>
                          setPolicyDrafts((prev) => ({
                            ...prev,
                            [series]: { ...p, padding: Number(e.target.value) },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={p.allowManual}
                        onChange={(e) =>
                          setPolicyDrafts((prev) => ({
                            ...prev,
                            [series]: { ...p, allowManual: e.target.checked },
                          }))
                        }
                      />
                      อนุญาตออกเลข Manual
                    </label>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSavePolicy(series)}
                      className="px-3.5 py-1.5 text-xs font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                    >
                      บันทึกนโยบาย
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab: Departments */}
      {tab === 'departments' && (
        <div className="space-y-4 max-w-2xl">
          <form onSubmit={handleAddDepartment} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">รหัสกลุ่มงาน *</label>
              <input
                type="text"
                required
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value)}
                placeholder="เช่น EDU"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono w-32"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อกลุ่มงาน *</label>
              <input
                type="text"
                required
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="เช่น งานเทคโนโลยีการศึกษา"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
            >
              เพิ่มกลุ่มงาน
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">รหัส</th>
                  <th className="py-2.5 px-4">ชื่อกลุ่มงาน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departments.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 px-4 font-mono text-xs">{d.code}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{d.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Audit Logs */}
      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">
              บันทึกการตรวจสอบย้อนหลัง (Append-Only Audit Log)
            </span>
            <button
              type="button"
              onClick={loadAuditLogs}
              className="text-xs font-medium text-[#1E3A8A] hover:underline"
            >
              รีเฟรช
            </button>
          </div>
          {loadingLogs ? (
            <div className="p-10 text-center text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>กำลังโหลด Audit Log...</span>
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">ยังไม่มีบันทึกเหตุการณ์ในระบบ</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">วันเวลา</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">ผู้ดำเนินการ</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">เหตุการณ์</th>
                    <th className="py-2.5 px-4">รายละเอียด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.eventId}>
                      <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                        {formatThaiDateTime(log.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {log.actorNameSnapshot}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-[#1E3A8A] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {log.changeSummary}
                        {log.reason && (
                          <div className="text-xs text-slate-500">เหตุผล: {log.reason}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab: System Resource Monitor (Zero Cost Quota & Drive Telemetry) */}
      {tab === 'monitor' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Activity className="w-5 h-5 text-[#101B38]" />
                System Resource Monitor (Zero Cost Edition · 0 บาท)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                แสดงจำนวนข้อมูลจริงที่นับจากฐานข้อมูล, ปริมาณคำขอ Backend ที่บันทึกไว้, เกณฑ์ป้องกัน Free Tier (70% / 85% / 95% / 100%) และสถานะ Google Drive
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingReport}
                onClick={loadResourceReport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
                รีเฟรชข้อมูลจริง
              </button>
              <button
                type="button"
                disabled={
                  runningDriveCheck ||
                  !resourceReport?.backendConfigured ||
                  Boolean(resourceReport?.backendHealth.configurationRequired)
                }
                onClick={handleEnsureDriveFolders}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                {runningDriveCheck ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderCheck className="w-3.5 h-3.5 text-[#101B38]" />
                )}
                ตรวจสอบโฟลเดอร์ Drive (10 โฟลเดอร์)
              </button>
              <button
                type="button"
                disabled={
                  runningBackup ||
                  !resourceReport?.backendConfigured ||
                  Boolean(resourceReport?.backendHealth.configurationRequired)
                }
                onClick={handleRunDriveBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#101B38] text-[#DFB55C] rounded-lg hover:bg-[#1E2E5C] disabled:opacity-50"
              >
                {runningBackup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <DatabaseBackup className="w-3.5 h-3.5" />
                )}
                สำรองข้อมูลลง Google Drive ทันที
              </button>
            </div>
          </div>

          {loadingReport && !resourceReport ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>กำลังอ่านข้อมูลทรัพยากรจริงจาก Cloud Firestore และ Backend API...</span>
            </div>
          ) : resourceReport ? (
            <>
              {/* Configuration Required Banner when server-side secrets are not yet provided */}
              {(resourceReport.backendHealth.configurationRequired ||
                !resourceReport.backendHealth.adminConfigured ||
                !resourceReport.backendHealth.driveConfigured) && (
                <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl p-4 text-xs space-y-2">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1.5 flex-1">
                      <div className="font-semibold">
                        Configuration Required: ยังตั้งค่า Server Environment Variables บน Backend ไม่ครบถ้วน
                      </div>
                      <p className="text-amber-900 leading-relaxed">
                        UI Preview และ Cloud Firestore อ่านข้อมูลทำงานได้ปกติโดยไม่ต้องกรอก Secret ใน AI Studio แต่ระบบปิดเฉพาะฟังก์ชันที่ต้องใช้สิทธิ์สูงฝั่ง Server ดังนี้ (ไม่มีการจำลองข้อมูลหรือปลอมผลสำเร็จ):
                      </p>
                      {!!resourceReport.backendHealth.disabledPrivilegedActions?.length && (
                        <ul className="list-disc pl-5 space-y-0.5 text-amber-900">
                          {resourceReport.backendHealth.disabledPrivilegedActions.map((item) => (
                            <li key={item.action}>{item.label}</li>
                          ))}
                        </ul>
                      )}
                      {!!resourceReport.backendHealth.missingAdminEnvVars?.length && (
                        <div className="font-mono text-[11px] bg-white/80 border border-amber-200 rounded px-2.5 py-1">
                          Firebase Admin SDK (ตั้งค่าใน Vercel): {resourceReport.backendHealth.missingAdminEnvVars.join(', ')}
                        </div>
                      )}
                      {!!resourceReport.backendHealth.missingDriveEnvVars?.length && (
                        <div className="font-mono text-[11px] bg-white/80 border border-amber-200 rounded px-2.5 py-1">
                          Google Drive API v3 OAuth 2.0 (ตั้งค่าใน Vercel): {resourceReport.backendHealth.missingDriveEnvVars.join(', ')}
                        </div>
                      )}
                      <div className="text-[11px] text-amber-800">
                        ดูขั้นตอนตั้งค่าใน <code className="font-mono">docs/FIREBASE_SETUP.md</code>, <code className="font-mono">docs/GOOGLE_DRIVE_SETUP.md</code> และ <code className="font-mono">docs/DEPLOYMENT.md</code>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Quota Warning Banner */}
              {resourceReport.apiQuotaEval.level !== 'NORMAL' && (
                <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl p-4 text-xs flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      สถานะโควตา API Backend วันนี้: {resourceReport.apiQuotaEval.label} ({resourceReport.apiQuotaEval.percentage}%)
                    </div>
                    <div className="mt-0.5 text-amber-800">
                      ระบบจะชะลอการอัปโหลด/เขียนใหม่โดยอัตโนมัติเมื่อถึง 95% เพื่อคงนโยบาย Zero Cost 0 บาท
                    </div>
                  </div>
                </div>
              )}

              {/* Measured Counts Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">เอกสารทะเบียนทั้งหมด (วัดผลจริง)</div>
                  <div className="text-2xl font-bold text-[#101B38] tabular-nums mt-1">
                    {resourceReport.counts.totalDocuments.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    รับ {resourceReport.counts.inbound} · ส่ง {resourceReport.counts.outbound} · คำสั่ง {resourceReport.counts.orders} · รับรอง {resourceReport.counts.certificates} · ชุด {resourceReport.counts.batches}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">ไฟล์ PDF / รูปภาพ และลายมือเกษียน</div>
                  <div className="text-2xl font-bold text-[#101B38] tabular-nums mt-1">
                    {resourceReport.counts.attachments.toLocaleString()} ไฟล์
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    PDF {resourceReport.counts.pdfAttachments} · รูปภาพ {resourceReport.counts.imageAttachments} · เกษียน {resourceReport.counts.endorsements} · รวม {(resourceReport.measuredAttachmentBytes / (1024 * 1024)).toFixed(2)} MiB{resourceReport.attachmentsSampleTruncated ? ' (500 ไฟล์ล่าสุด)' : ''}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">คำขอ Backend API วันนี้ (ที่บันทึกจริง)</div>
                  <div className="text-2xl font-bold text-[#101B38] tabular-nums mt-1">
                    {(resourceReport.usageToday?.totalApiRequests || 0).toLocaleString()} / {FREE_TIER_LIMITS.dailyApiRequestsCap.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    อัปโหลด {resourceReport.usageToday?.uploads || 0} · ดาวน์โหลด {resourceReport.usageToday?.downloads || 0} · Push {resourceReport.usageToday?.pushDispatches || 0} ({resourceReport.apiQuotaEval.percentage}%)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Backend API &amp; Google Drive API v3</div>
                  <div className="text-sm font-bold mt-1 flex items-center gap-1.5">
                    {resourceReport.backendHealth.ok && !resourceReport.backendHealth.configurationRequired ? (
                      <span className="text-emerald-700">พร้อมใช้งานเต็มรูปแบบ (0 บาท)</span>
                    ) : resourceReport.backendHealth.configurationRequired ? (
                      <span className="text-amber-700">รอตั้งค่า Credentials (Configuration Required)</span>
                    ) : (
                      <span className="text-red-700">ไม่สามารถติดต่อ Backend API</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    สูงสุด {Math.round(FREE_TIER_LIMITS.maxUploadPdfBytes / (1024 * 1024))} MiB/ไฟล์ (Chunk {Math.round(FREE_TIER_LIMITS.uploadChunkBytes / (1024 * 1024))} MiB) · ผู้ใช้ {resourceReport.counts.users}
                  </div>
                </div>
              </div>

              {/* Google Drive Storage & Spark Reference Limits */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <HardDrive className="w-4 h-4 text-[#101B38]" />
                      พื้นที่จัดเก็บไฟล์ Google Drive ของหน่วยงาน (Private API v3)
                    </h4>
                    <a
                      href="https://drive.google.com/drive/quota"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A8A] hover:underline"
                    >
                      เปิดดูใน Google Drive <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {resourceReport.driveQuota?.quotaAvailable ? (
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between tabular-nums">
                        <span className="text-slate-600">บัญชี Drive: {resourceReport.driveQuota.ownerEmail || '-'}</span>
                        <span className="font-semibold text-slate-900">
                          ใช้ไป {((resourceReport.driveQuota.usageBytes || 0) / (1024 * 1024 * 1024)).toFixed(2)} GB
                          {resourceReport.driveQuota.limitBytes
                            ? ` / ${(resourceReport.driveQuota.limitBytes / (1024 * 1024 * 1024)).toFixed(0)} GB`
                            : ' (Workspace Quota)'}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#101B38]"
                          style={{ width: `${Math.min(100, resourceReport.driveStorageEval.percentage)}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                      <div className="font-medium text-slate-800">
                        ปริมาณไฟล์แนบในระบบที่บันทึกไว้: {(resourceReport.measuredAttachmentBytes / (1024 * 1024)).toFixed(2)} MiB
                      </div>
                      <p className="text-slate-500">
                        {resourceReport.driveQuota?.note ||
                          'ยังไม่ได้อ่านพื้นที่รวมจาก Google Drive API โดยตรง (ระบบจะไม่สร้างตัวเลขประมาณการปลอม — สามารถเปิดดูพื้นที่จริงของบัญชีได้จากลิงก์ด้านบน)'}
                      </p>
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500">
                    โฟลเดอร์หลัก: <code className="font-mono">YINGO E-SARABAN DIGITAL</code> · เอกสารทุกฉบับเก็บแบบ Private (อัปโหลดแบ่ง Chunk 2 MiB · ดาวน์โหลด Stream 3 MiB)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900">
                      เกณฑ์อ้างอิงฟรี Spark Plan + Vercel / Cloudflare Free
                    </h4>
                    <a
                      href={`https://console.firebase.google.com/project/${resourceReport.firebaseProjectId}/usage`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A8A] hover:underline"
                    >
                      เปิด Firebase Usage Console <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-slate-500">Firestore Reads / Writes</div>
                      <div className="font-semibold text-slate-900 tabular-nums">50,000 / 20,000 ต่อวัน</div>
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-slate-500">Backend Payload Cap</div>
                      <div className="font-semibold text-slate-900 tabular-nums">Chunk 2 MiB (&lt; 4.5 MB Vercel)</div>
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-slate-500">Firestore Storage</div>
                      <div className="font-semibold text-slate-900 tabular-nums">1 GiB ฟรี (Spark Plan)</div>
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-slate-500">เกณฑ์ป้องกันอัตโนมัติ</div>
                      <div className="font-semibold text-slate-900 tabular-nums">70% · 85% · 95% · 100%</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Backup Records */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">
                    ประวัติการสำรองข้อมูลลง Google Drive (System Backup)
                  </span>
                  <span className="text-xs text-slate-500">
                    ดูคู่มือใน <code className="font-mono">docs/BACKUP_RECOVERY.md</code>
                  </span>
                </div>
                {resourceReport.latestBackups.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    ยังไม่มีบันทึกการสำรองข้อมูลลง Google Drive (สามารถกดปุ่ม &quot;สำรองข้อมูลลง Google Drive ทันที&quot; เมื่อตั้งค่า Credentials ครบแล้ว)
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">วันเวลา</th>
                          <th className="py-2.5 px-4">ไฟล์ Snapshot</th>
                          <th className="py-2.5 px-4">จำนวนข้อมูล</th>
                          <th className="py-2.5 px-4">ผู้ดำเนินการ</th>
                          <th className="py-2.5 px-4">สถานะ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {resourceReport.latestBackups.map((b) => (
                          <tr key={b.id}>
                            <td className="py-2.5 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                              {formatThaiDateTime(b.createdAt)}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-slate-800">{b.fileName}</td>
                            <td className="py-2.5 px-4 tabular-nums">
                              {b.totalRecords.toLocaleString()} รายการ ({(b.sizeBytes / 1024).toFixed(1)} KB)
                            </td>
                            <td className="py-2.5 px-4">{b.triggeredByName}</td>
                            <td className="py-2.5 px-4">
                              <StatusChip status={b.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Tab: System Health & Readiness */}
      {tab === 'health' && (
        <div className="space-y-4 max-w-4xl">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#1E3A8A]" />
                  ตรวจสอบการเชื่อมต่อจริง (Live Connectivity Verification · Status Only)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ทดสอบการเชื่อมต่อ Firebase Admin SDK และ Google Drive API v3 บนฝั่ง Server โดยไม่เปิดเผยคีย์ลับหรือ Token
                </p>
              </div>
              <button
                type="button"
                disabled={verifyingConnections}
                onClick={handleVerifyLiveConnections}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#101B38] text-[#DFB55C] rounded-lg hover:bg-[#1E2E5C] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {verifyingConnections ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                ทดสอบเชื่อมต่อ Firebase Admin &amp; Drive API
              </button>
            </div>

            {liveVerification && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-4 border border-slate-200 rounded-lg space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <Server className="w-4 h-4 text-[#101B38]" />
                      Firebase Admin SDK (Server)
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                        liveVerification.firebaseAdmin.ok
                          ? 'bg-emerald-100 text-emerald-800'
                          : liveVerification.firebaseAdmin.status === 'CONFIGURATION_REQUIRED'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {liveVerification.firebaseAdmin.status}
                    </span>
                  </div>
                  <div className="text-slate-600">{liveVerification.firebaseAdmin.message}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Project: <code className="font-mono">{liveVerification.firebaseAdmin.projectId}</code> · Database:{' '}
                    <code className="font-mono">{liveVerification.firebaseAdmin.databaseId}</code>
                    {liveVerification.firebaseAdmin.latencyMs !== null
                      ? ` · Latency: ${liveVerification.firebaseAdmin.latencyMs} ms`
                      : ''}
                  </div>
                </div>

                <div className="p-4 border border-slate-200 rounded-lg space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <HardDrive className="w-4 h-4 text-[#101B38]" />
                      Google Drive API v3 (OAuth 2.0)
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                        liveVerification.googleDrive.ok
                          ? 'bg-emerald-100 text-emerald-800'
                          : liveVerification.googleDrive.status === 'CONFIGURATION_REQUIRED'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {liveVerification.googleDrive.status}
                    </span>
                  </div>
                  <div className="text-slate-600">{liveVerification.googleDrive.message}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Scope: <code className="font-mono">{liveVerification.googleDrive.scopeMode}</code> · Root Folder:{' '}
                    {liveVerification.googleDrive.rootFolderAccessible ? 'เข้าถึงได้' : 'ยังไม่ได้กำหนด/ตรวจสอบ'}
                    {liveVerification.googleDrive.latencyMs !== null
                      ? ` · Latency: ${liveVerification.googleDrive.latencyMs} ms`
                      : ''}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="p-3.5 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Frontend Firebase Web SDK (Runtime)</div>
                <div className="font-semibold text-slate-900 mt-1">
                  {isConnectionReady
                    ? `${firebaseConfigData.projectId} · DB: ${firebaseConfigData.firestoreDatabaseId}`
                    : 'ยังไม่ได้ยืนยันการเชื่อมต่อ'}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  โหมดค่า: {firebaseConfigData.configSource === 'env' ? 'Environment Build' : 'AI Studio Preview'} · Emulator:{' '}
                  {isEmulatorEnabled ? 'เปิดใช้งาน (Dev)' : 'ปิด (false)'}
                </div>
              </div>

              <div className="p-3.5 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Security เสริม (ตั้งค่าภายหลังได้ใน Development)</div>
                <div className="font-semibold text-slate-900 mt-1">
                  App Check: {isAppCheckConfigured ? 'เปิดใช้งานแล้ว' : 'รอตั้งค่า (Optional)'} · Web Push VAPID:{' '}
                  {isVapidConfigured ? 'เปิดใช้งานแล้ว' : 'รอตั้งค่า (Optional)'}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Security Rules และ Server Auth Token Verification ทำงานเต็มรูปแบบแม้ยังไม่ได้ใส่คีย์เสริม
                </div>
              </div>

              <div className="p-3.5 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">การจัดเก็บไฟล์และความปลอดภัยเอกสาร</div>
                <div className="font-semibold text-slate-900 mt-1">
                  Google Drive API v3 (OAuth 2.0 Private) · Chunk 2 MiB / Stream 3 MiB (สูงสุด 20 MiB/ไฟล์)
                </div>
              </div>

              <div className="p-3.5 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">การยืนยันรหัสหนังสือราชการ</div>
                <div className="font-semibold text-slate-900 mt-1">
                  ค่าเริ่มต้น: {officialCode} (ตรวจสอบรหัสจริงก่อนเปิดใช้งาน Production)
                </div>
              </div>
            </div>

            {liveVerification?.disabledPrivilegedActions?.length ? (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-900 space-y-1">
                <div className="font-semibold">
                  รายการคำสั่งฝั่ง Server ที่ถูกปิดชั่วคราว (Configuration Required):
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {liveVerification.disabledPrivilegedActions.map((item) => (
                    <li key={item.action}>{item.label}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3.5 text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold text-[#101B38]">ข้อควรทราบด้านเงื่อนไขการใช้งาน (Deployment Terms):</span>{' '}
              Vercel Hobby จำกัดเฉพาะการใช้งานส่วนตัว/ไม่ใช่เชิงพาณิชย์ (Personal / Non-Commercial) และตั้งเวลา Cron ได้วันละ 1 ครั้ง หากหน่วยงานราชการต้องการใช้งานจริงระยะยาวภายใต้เงื่อนไข 0 บาทอย่างถูกต้อง แนะนำให้ใช้{' '}
              <span className="font-semibold">Cloudflare Pages + Cloudflare Workers Free (cloudflare-worker/) + Firebase Spark + Google Drive API</span>{' '}
              ดูรายละเอียดเพิ่มเติมใน <code className="font-mono">docs/DEPLOYMENT.md</code>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
