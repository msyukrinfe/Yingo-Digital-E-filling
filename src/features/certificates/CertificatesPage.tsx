import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileBadge,
  Loader2,
  Plus,
  Search,
  Shield,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';
import {
  cancelRegisteredDocument,
  createCertificateDocument,
  createNewRequestId,
  fetchCertificates,
} from '../../services/documents.service';
import { CertificateCreateSchema } from '../../schemas/saraban.schemas';
import { formatThaiDate, getBangkokNow } from '../../utils/thaiDate';
import { StatusChip } from '../../components/ui/StatusBadge';
import { FileUploadSection } from '../../components/ui/FileUploadSection';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import type { CertificateDocument } from '../../types/saraban';

const DEFAULT_CERT_TYPES = [
  'หนังสือรับรองการเป็นบุคลากร',
  'หนังสือรับรองการปฏิบัติงาน',
  'หนังสือรับรองการเป็นนักศึกษา',
  'หนังสือรับรองอื่น ๆ',
];

export function CertificatesPage() {
  const {
    firebaseUser,
    userProfile,
    selectedFiscalYear,
    departments,
    numberingPolicies,
    systemSetting,
    hasAnyRole,
    hasRole,
  } = useAuth();

  const isSaraban = hasRole('SARABAN_OFFICER');
  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);
  const certTypes = systemSetting?.certificateTypes?.length ? systemSetting.certificateTypes : DEFAULT_CERT_TYPES;

  const [items, setItems] = useState<CertificateDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [requestId, setRequestId] = useState(() => createNewRequestId('cert'));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [certificateType, setCertificateType] = useState(certTypes[0]);
  const [recipientName, setRecipientName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [operatorName, setOperatorName] = useState(() => userProfile?.displayName || '');
  const [signerName, setSignerName] = useState('ผู้อำนวยการ สกร.ระดับอำเภอยี่งอ');
  const [documentDate, setDocumentDate] = useState(() => getBangkokNow().dateStr);
  const [departmentId, setDepartmentId] = useState(() => userProfile?.departmentId || departments[0]?.id || 'dept_admin');
  const [remarks, setRemarks] = useState('');

  const [selectedCert, setSelectedCert] = useState<CertificateDocument | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CertificateDocument | null>(null);

  useUnsavedWorkGuard('certificates-form', Boolean(showCreate && (recipientName || purpose || remarks)));

  const loadData = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCertificates({
        fiscalYear: selectedFiscalYear,
        uid: firebaseUser.uid,
        isPrivileged,
      });
      setItems(data);
      if (selectedCert) {
        const refreshed = data.find((c) => c.id === selectedCert.id);
        if (refreshed) setSelectedCert(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดทะเบียนหนังสือรับรองได้');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged, selectedCert]);

  useEffect(() => {
    loadData();
  }, [firebaseUser?.uid, selectedFiscalYear, isPrivileged]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setFormError(null);

    const parsed = CertificateCreateSchema.safeParse({
      certificateType,
      recipientName,
      purpose,
      operatorName: operatorName || userProfile.displayName,
      signerName,
      documentDate,
      departmentId,
      remarks,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง');
      return;
    }

    setSubmitting(true);
    try {
      const deptName = departments.find((d) => d.id === departmentId)?.name || 'งานบริหารทั่วไป';
      const res = await createCertificateDocument({
        policy: numberingPolicies.CERTIFICATE,
        requestId,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
        certificateType,
        recipientName,
        purpose,
        operatorName: operatorName || userProfile.displayName,
        signerName,
        documentDate,
        departmentId,
        departmentName: deptName,
        remarks,
      });
      setSuccessNotice(`ออกเลขหนังสือรับรอง ${res.formattedNumber} สำเร็จ`);
      setShowCreate(false);
      setRecipientName('');
      setPurpose('');
      setRemarks('');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถออกเลขหนังสือรับรองได้');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = items.filter((item) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${item.certificateNumber} ${item.recipientName} ${item.certificateType} ${item.purpose}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ทะเบียนหนังสือรับรอง · ปีงบประมาณ {selectedFiscalYear}
          </h2>
          <p className="text-sm text-slate-500 flex items-center gap-1.5 mt-0.5">
            <Shield className="w-3.5 h-3.5 text-[#1E3A8A]" />
            ข้อมูลผู้ได้รับการรับรองได้รับการคุ้มครองส่วนบุคคล (เข้าถึงได้เฉพาะผู้ขอ ผอ. และเจ้าหน้าที่สารบรรณ)
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setRequestId(createNewRequestId('cert'));
            setFormError(null);
            setShowCreate(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          ขอเลขหนังสือรับรอง
        </button>
      </div>

      {successNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successNotice}</span>
          </div>
          <button type="button" onClick={() => setSuccessNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาเลขที่หนังสือรับรอง, ชื่อผู้ได้รับการรับรอง หรือประเภท..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดทะเบียนหนังสือรับรอง...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileBadge className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ไม่พบรายการหนังสือรับรอง</div>
            <p className="text-sm text-slate-500">กดปุ่ม "ขอเลขหนังสือรับรอง" เพื่อออกเลขทะเบียนใหม่</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">เลขที่หนังสือรับรอง</th>
                  <th className="py-3 px-4 whitespace-nowrap">วันที่ออก</th>
                  <th className="py-3 px-4">ผู้ได้รับการรับรอง / ประเภท</th>
                  <th className="py-3 px-4 whitespace-nowrap">ผู้ลงนาม</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((cert) => (
                  <tr key={cert.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setSelectedCert(cert)}>
                    <td className="py-3 px-4 font-mono font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                      {cert.certificateNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatThaiDate(cert.documentDate)}
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 truncate">{cert.recipientName}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {cert.certificateType} · {cert.purpose}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{cert.signerName}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusChip status={cert.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setSelectedCert(cert)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-100"
                      >
                        รายละเอียด
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
              <h3 className="text-lg font-semibold text-slate-900">ขอเลขหนังสือรับรอง</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            {formError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">
                {formError}
              </div>
            )}
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทหนังสือรับรอง *</label>
                  <select
                    value={certificateType}
                    onChange={(e) => setCertificateType(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {certTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">วันที่ออกหนังสือ *</label>
                  <input
                    type="date"
                    required
                    value={documentDate}
                    onChange={(e) => setDocumentDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อผู้ได้รับการรับรอง *</label>
                <input
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="ชื่อ - นามสกุล ผู้ได้รับการรับรอง"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">วัตถุประสงค์ *</label>
                <input
                  type="text"
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="เช่น ใช้ประกอบการยื่นขอสินเชื่อ / สมัครสอบ"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ผู้ดำเนินการ *</label>
                  <input
                    type="text"
                    required
                    value={operatorName}
                    onChange={(e) => setOperatorName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ผู้ลงนาม *</label>
                  <input
                    type="text"
                    required
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มงาน *</label>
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
                <label className="block text-xs font-medium text-slate-700 mb-1">หมายเหตุ</label>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                >
                  {submitting ? 'กำลังออกเลข...' : 'ออกเลขหนังสือรับรอง'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedCert && (
        <div className="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono text-lg font-bold text-[#1E3A8A] tabular-nums">
                    {selectedCert.certificateNumber}
                  </span>
                  <StatusChip status={selectedCert.status} />
                </div>
                <h3 className="text-base font-semibold text-slate-900">{selectedCert.recipientName}</h3>
              </div>
              <button type="button" onClick={() => setSelectedCert(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-slate-500">ประเภท:</span> {selectedCert.certificateType}
              </div>
              <div>
                <span className="text-slate-500">วันที่ออก:</span> {formatThaiDate(selectedCert.documentDate, true)}
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">วัตถุประสงค์:</span> {selectedCert.purpose}
              </div>
              <div>
                <span className="text-slate-500">ผู้ดำเนินการ:</span> {selectedCert.operatorName}
              </div>
              <div>
                <span className="text-slate-500">ผู้ลงนาม:</span> {selectedCert.signerName}
              </div>
            </div>

            <FileUploadSection
              parentCollection="certificates"
              parentDocumentId={selectedCert.id}
              category="certificates"
              fiscalYear={selectedCert.fiscalYear}
              currentFileVersion={selectedCert.fileVersion || 0}
              currentStatus={selectedCert.status}
              currentAttachmentName={selectedCert.attachmentName}
              currentAttachmentPath={selectedCert.attachmentPath}
              authorizedUids={[]}
              canUpload={isSaraban || selectedCert.ownerUid === firebaseUser?.uid}
              onUploaded={loadData}
            />

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              {(isSaraban || selectedCert.ownerUid === firebaseUser?.uid) &&
                selectedCert.status !== 'CANCELLED' && (
                  <button
                    type="button"
                    onClick={() => setCancelTarget(selectedCert)}
                    className="px-3 py-2 text-xs font-medium text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    ยกเลิกเลขหนังสือรับรอง
                  </button>
                )}
              <button
                type="button"
                onClick={() => setSelectedCert(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg ml-auto"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="ยืนยันการยกเลิกเลขหนังสือรับรอง"
        description={`เลขที่ ${cancelTarget?.certificateNumber} จะถูกบันทึกสถานะยกเลิกในทะเบียน`}
        confirmLabel="ยืนยันยกเลิก"
        requireReason
        danger
        loading={submitting}
        onCancel={() => setCancelTarget(null)}
        onConfirm={async (reason) => {
          if (!cancelTarget || !firebaseUser || !userProfile || !reason) return;
          setSubmitting(true);
          try {
            await cancelRegisteredDocument({
              collectionName: 'certificates',
              series: 'CERTIFICATE',
              documentId: cancelTarget.id,
              numberingPeriodId: cancelTarget.numberingPeriodId,
              sequenceNumber: cancelTarget.sequenceNumber,
              formattedNumber: cancelTarget.certificateNumber,
              reason,
              version: cancelTarget.version,
              actorUid: firebaseUser.uid,
              actorName: userProfile.displayName,
            });
            setCancelTarget(null);
            setSelectedCert(null);
            setSuccessNotice(`ยกเลิกเลข ${cancelTarget.certificateNumber} แล้ว`);
            await loadData();
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </div>
  );
}
