import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  FileOutput,
  Loader2,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';
import {
  cancelRegisteredDocument,
  createNewRequestId,
  createOutboundDocument,
  fetchOutboundDocuments,
  updateOutboundStatus,
} from '../../services/documents.service';
import { containsClassifiedWarning, OutboundCreateSchema } from '../../schemas/saraban.schemas';
import { formatThaiDate, getBangkokNow } from '../../utils/thaiDate';
import { StatusChip } from '../../components/ui/StatusBadge';
import { FileUploadSection } from '../../components/ui/FileUploadSection';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import type { OutboundDocument } from '../../types/saraban';

export function OutboundPage() {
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

  const [items, setItems] = useState<OutboundDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [showCreate, setShowCreate] = useState(false);
  const [requestId, setRequestId] = useState(() => createNewRequestId('out'));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [documentDate, setDocumentDate] = useState(() => getBangkokNow().dateStr);
  const [subject, setSubject] = useState('');
  const [from, setFrom] = useState(() => systemSetting?.organizationName || 'ศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งอ');
  const [to, setTo] = useState('');
  const [departmentId, setDepartmentId] = useState(() => userProfile?.departmentId || departments[0]?.id || 'dept_admin');
  const [remarks, setRemarks] = useState('');
  const [useManual, setUseManual] = useState(false);
  const [manualNumber, setManualNumber] = useState('');
  const [manualReason, setManualReason] = useState('');

  const [selectedDoc, setSelectedDoc] = useState<OutboundDocument | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OutboundDocument | null>(null);

  const [dispatchChannel, setDispatchChannel] = useState('สารบรรณอิเล็กทรอนิกส์');
  const [dispatchedDate, setDispatchedDate] = useState(() => getBangkokNow().dateStr);

  useUnsavedWorkGuard('outbound-form', Boolean(showCreate && (subject || to || remarks || manualNumber)));

  const loadData = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOutboundDocuments({
        fiscalYear: selectedFiscalYear,
        uid: firebaseUser.uid,
        isPrivileged,
      });
      setItems(data);
      if (selectedDoc) {
        const refreshed = data.find((d) => d.id === selectedDoc.id);
        if (refreshed) setSelectedDoc(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดทะเบียนหนังสือส่งได้');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged, selectedDoc]);

  useEffect(() => {
    loadData();
  }, [firebaseUser?.uid, selectedFiscalYear, isPrivileged]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setFormError(null);

    if (containsClassifiedWarning(subject) || containsClassifiedWarning(remarks)) {
      setFormError('V2.0 ไม่รองรับการจัดเก็บเอกสารที่มีชั้นความลับของทางราชการ');
      return;
    }

    const parsedManual = useManual && manualNumber.trim() ? Number(manualNumber.trim()) : undefined;
    if (useManual && (!isSaraban || !numberingPolicies.OUTBOUND.allowManual)) {
      setFormError('เฉพาะเจ้าหน้าที่สารบรรณที่ได้รับสิทธิ์เท่านั้นที่สามารถออกเลข Manual ได้');
      return;
    }
    if (useManual && (!parsedManual || !Number.isInteger(parsedManual) || parsedManual <= 0)) {
      setFormError('เลข Manual ต้องเป็นจำนวนเต็มบวก');
      return;
    }
    if (useManual && !manualReason.trim()) {
      setFormError('กรุณาระบุเหตุผลการออกเลข Manual');
      return;
    }

    const parsed = OutboundCreateSchema.safeParse({
      documentDate,
      subject,
      from,
      to,
      departmentId,
      remarks,
      manualNumber: parsedManual,
      manualReason: manualReason || undefined,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง');
      return;
    }

    setSubmitting(true);
    try {
      const deptName = departments.find((d) => d.id === departmentId)?.name || 'งานบริหารทั่วไป';
      const result = await createOutboundDocument({
        policy: numberingPolicies.OUTBOUND,
        requestId,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
        documentDate,
        subject,
        from,
        to,
        departmentId,
        departmentName: deptName,
        remarks,
        manualNumber: parsedManual,
        manualReason: manualReason || undefined,
      });

      setSuccessNotice(`ออกเลขหนังสือส่ง ${result.formattedNumber} สำเร็จ (สถานะ: จองเลขแล้ว รอแนบไฟล์)`);
      setShowCreate(false);
      setSubject('');
      setTo('');
      setRemarks('');
      setUseManual(false);
      setManualNumber('');
      setManualReason('');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถขอเลขหนังสือส่งได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyNumber = async (num: string) => {
    await navigator.clipboard.writeText(num);
    setSuccessNotice(`คัดลอกเลขหนังสือ "${num}" แล้ว`);
  };

  const filtered = items.filter((item) => {
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${item.officialDocNumber} ${item.subject} ${item.to} ${item.requesterName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ทะเบียนหนังสือส่งและขอเลขหนังสือ · ปีงบประมาณ {selectedFiscalYear}
          </h2>
          <p className="text-sm text-slate-500">
            บุคลากรที่มีบัญชีใช้งานสามารถขอเลขหนังสือส่งได้ทันที และแนบไฟล์เอกสารฉบับจริงภายหลัง
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setRequestId(createNewRequestId('out'));
            setFormError(null);
            setShowCreate(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          ขอเลขหนังสือส่ง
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

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาเลขที่หนังสือ, เรื่อง, ผู้รับ หรือผู้ขอเลข..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="ALL">ทุกสถานะ</option>
          <option value="RESERVED">จองเลขแล้ว (รอแนบไฟล์)</option>
          <option value="ATTACHED">แนบไฟล์แล้ว</option>
          <option value="VERIFIED">ตรวจสอบแล้ว</option>
          <option value="DISPATCHED">ส่งหนังสือแล้ว</option>
          <option value="CANCELLED">ยกเลิกแล้ว</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดทะเบียนหนังสือส่ง...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileOutput className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ไม่พบรายการหนังสือส่ง</div>
            <p className="text-sm text-slate-500">กดปุ่ม "ขอเลขหนังสือส่ง" เพื่อจองเลขทะเบียนหนังสือส่งใหม่</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">เลขที่หนังสือส่ง</th>
                  <th className="py-3 px-4 whitespace-nowrap">ลงวันที่</th>
                  <th className="py-3 px-4">เรื่อง / ถึง</th>
                  <th className="py-3 px-4 whitespace-nowrap">ผู้ขอเลข</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setSelectedDoc(item)}>
                    <td className="py-3 px-4 font-mono font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{item.officialDocNumber}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopyNumber(item.officialDocNumber);
                          }}
                          className="p-1 text-slate-400 hover:text-[#1E3A8A] rounded"
                          title="คัดลอกเลขหนังสือ"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatThaiDate(item.documentDate)}
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 line-clamp-1">{item.subject}</div>
                      <div className="text-xs text-slate-500 truncate">
                        ถึง: {item.to} · {item.departmentName || item.departmentId}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{item.requesterName}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusChip status={item.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setSelectedDoc(item)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-100"
                      >
                        เปิดดู / แนบไฟล์
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Outbound Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
              <h3 className="text-lg font-semibold text-slate-900">ขอเลขทะเบียนหนังสือส่ง</h3>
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">วันที่ลงหนังสือ *</label>
                  <input
                    type="date"
                    required
                    value={documentDate}
                    onChange={(e) => setDocumentDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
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
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">เรื่อง *</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="ระบุชื่อเรื่องหนังสือส่ง"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">จาก *</label>
                  <input
                    type="text"
                    required
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ถึง *</label>
                  <input
                    type="text"
                    required
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    placeholder="ระบุผู้รับหรือหน่วยงานปลายทาง"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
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

              {isSaraban && numberingPolicies.OUTBOUND.allowManual && (
                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={useManual}
                      onChange={(e) => setUseManual(e.target.checked)}
                    />
                    ออกเลขหนังสือส่งแบบ Manual (สำหรับเจ้าหน้าที่สารบรรณ)
                  </label>
                  {useManual && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={1}
                        value={manualNumber}
                        onChange={(e) => setManualNumber(e.target.value)}
                        placeholder="เลขลำดับ เช่น 105"
                        className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        type="text"
                        value={manualReason}
                        onChange={(e) => setManualReason(e.target.value)}
                        placeholder="เหตุผลการออกเลข Manual *"
                        className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  )}
                </div>
              )}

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
                  className="px-5 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554] disabled:opacity-50"
                >
                  {submitting ? 'กำลังจัดสรรเลข...' : 'ยืนยันขอเลขหนังสือส่ง'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedDoc && (
        <div className="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono text-lg font-bold text-[#1E3A8A] tabular-nums">
                    {selectedDoc.officialDocNumber}
                  </span>
                  <StatusChip status={selectedDoc.status} />
                </div>
                <h3 className="text-base font-semibold text-slate-900">{selectedDoc.subject}</h3>
              </div>
              <button type="button" onClick={() => setSelectedDoc(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-slate-500">ลงวันที่:</span>{' '}
                <span className="font-medium text-slate-900">{formatThaiDate(selectedDoc.documentDate, true)}</span>
              </div>
              <div>
                <span className="text-slate-500">ผู้ขอเลข:</span>{' '}
                <span className="font-medium text-slate-900">{selectedDoc.requesterName}</span>
              </div>
              <div>
                <span className="text-slate-500">จาก:</span>{' '}
                <span className="font-medium text-slate-900">{selectedDoc.from}</span>
              </div>
              <div>
                <span className="text-slate-500">ถึง:</span>{' '}
                <span className="font-medium text-slate-900">{selectedDoc.to}</span>
              </div>
            </div>

            <FileUploadSection
              parentCollection="outbound_documents"
              parentDocumentId={selectedDoc.id}
              category="outbound"
              fiscalYear={selectedDoc.fiscalYear}
              currentFileVersion={selectedDoc.fileVersion || 0}
              currentStatus={selectedDoc.status}
              currentAttachmentName={selectedDoc.attachmentName}
              currentAttachmentPath={selectedDoc.attachmentPath}
              authorizedUids={selectedDoc.authorizedUids || []}
              canUpload={isSaraban || selectedDoc.ownerUid === firebaseUser?.uid}
              onUploaded={loadData}
            />

            {isSaraban && selectedDoc.status === 'ATTACHED' && (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (!firebaseUser || !userProfile) return;
                    await updateOutboundStatus({
                      docItem: selectedDoc,
                      nextStatus: 'VERIFIED',
                      actorUid: firebaseUser.uid,
                      actorName: userProfile.displayName,
                    });
                    setSuccessNotice(`ตรวจสอบหนังสือ ${selectedDoc.officialDocNumber} เรียบร้อยแล้ว`);
                    loadData();
                  }}
                  className="px-4 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                >
                  ยืนยันตรวจสอบความครบถ้วน
                </button>
              </div>
            )}

            {isSaraban && (selectedDoc.status === 'ATTACHED' || selectedDoc.status === 'VERIFIED') && (
              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-2">
                <div className="text-xs font-semibold text-slate-700">บันทึกการส่งหนังสือจริง</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={dispatchChannel}
                    onChange={(e) => setDispatchChannel(e.target.value)}
                    placeholder="ช่องทางการส่ง"
                    className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    type="date"
                    value={dispatchedDate}
                    onChange={(e) => setDispatchedDate(e.target.value)}
                    className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!firebaseUser || !userProfile) return;
                    await updateOutboundStatus({
                      docItem: selectedDoc,
                      nextStatus: 'DISPATCHED',
                      dispatchChannel,
                      dispatchedDate,
                      actorUid: firebaseUser.uid,
                      actorName: userProfile.displayName,
                    });
                    setSuccessNotice(`บันทึกการส่งหนังสือ ${selectedDoc.officialDocNumber} แล้ว`);
                    loadData();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                >
                  <Send className="w-3.5 h-3.5" />
                  บันทึกว่าส่งหนังสือแล้ว
                </button>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              {(isSaraban || selectedDoc.ownerUid === firebaseUser?.uid) &&
                selectedDoc.status !== 'CANCELLED' && (
                  <button
                    type="button"
                    onClick={() => setCancelTarget(selectedDoc)}
                    className="px-3 py-2 text-xs font-medium text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    ยกเลิกเลขหนังสือส่ง
                  </button>
                )}
              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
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
        title="ยืนยันยกเลิกเลขหนังสือส่ง"
        description={`เลขที่ ${cancelTarget?.officialDocNumber} จะถูกบันทึกสถานะยกเลิกในทะเบียนและไม่นำกลับมาใช้ซ้ำ`}
        confirmLabel="ยืนยันยกเลิกเลข"
        requireReason
        danger
        loading={submitting}
        onCancel={() => setCancelTarget(null)}
        onConfirm={async (reason) => {
          if (!cancelTarget || !firebaseUser || !userProfile || !reason) return;
          setSubmitting(true);
          try {
            await cancelRegisteredDocument({
              collectionName: 'outbound_documents',
              series: 'OUTBOUND',
              documentId: cancelTarget.id,
              numberingPeriodId: cancelTarget.numberingPeriodId,
              sequenceNumber: cancelTarget.sequenceNumber,
              formattedNumber: cancelTarget.officialDocNumber,
              reason,
              version: cancelTarget.version,
              actorUid: firebaseUser.uid,
              actorName: userProfile.displayName,
            });
            setCancelTarget(null);
            setSelectedDoc(null);
            setSuccessNotice(`ยกเลิกเลข ${cancelTarget.officialDocNumber} แล้ว`);
            await loadData();
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </div>
  );
}
