import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPlus,
  Eye,
  FileCheck2,
  FileInput,
  Loader2,
  PenTool,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';
import {
  acknowledgeInboundForInformation,
  cancelRegisteredDocument,
  createInboundDocument,
  createNewRequestId,
  fetchInboundDocuments,
  proposeInboundToDirector,
} from '../../services/documents.service';
import { fetchActiveStaffDirectory } from '../../services/auth.service';
import { createDirectorTask } from '../../services/tasks.service';
import { containsClassifiedWarning, InboundCreateSchema } from '../../schemas/saraban.schemas';
import { formatThaiDate, getBangkokNow } from '../../utils/thaiDate';
import { PriorityChip, StatusChip } from '../../components/ui/StatusBadge';
import { FileUploadSection } from '../../components/ui/FileUploadSection';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PdfEndorsementWorkspace } from '../../components/endorsement/PdfEndorsementWorkspace';
import { AnnotatedPdfModal } from '../../components/endorsement/AnnotatedPdfModal';
import type { InboundDocument, PriorityLevel, StaffProfile } from '../../types/saraban';

export function InboundPage() {
  const {
    firebaseUser,
    userProfile,
    selectedFiscalYear,
    departments,
    numberingPolicies,
    hasAnyRole,
    hasRole,
  } = useAuth();

  const isSaraban = hasRole('SARABAN_OFFICER');
  const isDirector = hasRole('DIRECTOR');
  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);

  const [items, setItems] = useState<InboundDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');

  // Create Modal
  const [showCreate, setShowCreate] = useState(false);
  const [requestId, setRequestId] = useState(() => createNewRequestId('inb'));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const [sourceDocNumber, setSourceDocNumber] = useState('');
  const [documentDate, setDocumentDate] = useState(() => getBangkokNow().dateStr);
  const [receivedDate, setReceivedDate] = useState(() => getBangkokNow().dateStr);
  const [senderOrg, setSenderOrg] = useState('');
  const [recipientName, setRecipientName] = useState('ผู้อำนวยการ สกร.ระดับอำเภอยี่งอ');
  const [subject, setSubject] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('NORMAL');
  const [channel, setChannel] = useState('สารบรรณอิเล็กทรอนิกส์');
  const [documentType, setDocumentType] = useState('หนังสือภายนอก');
  const [departmentId, setDepartmentId] = useState(() => departments[0]?.id || 'dept_admin');
  const [remarks, setRemarks] = useState('');
  const [useManual, setUseManual] = useState(false);
  const [manualNumber, setManualNumber] = useState('');
  const [manualReason, setManualReason] = useState('');

  // Selected Document Detail Drawer
  const [selectedDoc, setSelectedDoc] = useState<InboundDocument | null>(null);
  const [cancelTarget, setCancelTarget] = useState<InboundDocument | null>(null);
  const [endorsementTarget, setEndorsementTarget] = useState<InboundDocument | null>(null);
  const [viewerTarget, setViewerTarget] = useState<InboundDocument | null>(null);

  // Director Instruction Modal
  const [directTarget, setDirectTarget] = useState<InboundDocument | null>(null);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [actionMode, setActionMode] = useState<'ACTION_REQUIRED' | 'FOR_INFORMATION'>('ACTION_REQUIRED');
  const [instructionText, setInstructionText] = useState('');
  const [primaryAssigneeUid, setPrimaryAssigneeUid] = useState('');
  const [dueDate, setDueDate] = useState(() => getBangkokNow().dateStr);

  const isPdfDoc = (item: InboundDocument) =>
    Boolean(item.attachmentPath && item.attachmentName?.toLowerCase().endsWith('.pdf'));

  useUnsavedWorkGuard(
    'inbound-form',
    Boolean(
      (showCreate && (sourceDocNumber || senderOrg || subject || remarks || manualNumber)) ||
        (directTarget && instructionText)
    )
  );

  const loadData = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchInboundDocuments({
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
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลทะเบียนหนังสือรับได้');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged, selectedDoc]);

  useEffect(() => {
    loadData();
  }, [firebaseUser?.uid, selectedFiscalYear, isPrivileged]);

  const handleOpenCreate = () => {
    setRequestId(createNewRequestId('inb'));
    setFormError(null);
    setShowCreate(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setFormError(null);

    if (containsClassifiedWarning(subject) || containsClassifiedWarning(remarks)) {
      setFormError('V2.0 ไม่อนุญาตให้จัดเก็บเอกสารที่มีชั้นความลับของทางราชการ กรุณาตรวจสอบนโยบายหน่วยงาน');
      return;
    }

    const parsedManual = useManual && manualNumber.trim() ? Number(manualNumber.trim()) : undefined;
    if (useManual && (!parsedManual || !Number.isInteger(parsedManual) || parsedManual <= 0)) {
      setFormError('เลข Manual ต้องเป็นจำนวนเต็มบวก');
      return;
    }
    if (useManual && !manualReason.trim()) {
      setFormError('กรุณาระบุเหตุผลการออกเลข Manual');
      return;
    }

    const parsed = InboundCreateSchema.safeParse({
      sourceDocNumber,
      documentDate,
      receivedDate,
      senderOrg,
      recipientName,
      subject,
      priority,
      channel,
      documentType,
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
      const result = await createInboundDocument({
        policy: numberingPolicies.INBOUND,
        requestId,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
        sourceDocNumber,
        documentDate,
        receivedDate,
        senderOrg,
        recipientName,
        subject,
        priority,
        channel,
        documentType,
        departmentId,
        departmentName: deptName,
        remarks,
        manualNumber: parsedManual,
        manualReason: manualReason || undefined,
      });

      setSuccessNotice(`ลงทะเบียนหนังสือรับเลขที่ ${result.formattedNumber} เรียบร้อยแล้ว`);
      setShowCreate(false);
      setSourceDocNumber('');
      setSenderOrg('');
      setSubject('');
      setRemarks('');
      setUseManual(false);
      setManualNumber('');
      setManualReason('');
      await loadData();
    } catch (err) {
      // Preserve requestId on error so retry is idempotent!
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถลงทะเบียนหนังสือรับได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenDirectorModal = async (docItem: InboundDocument) => {
    setDirectTarget(docItem);
    setInstructionText(docItem.directorInstruction || '');
    setActionMode('ACTION_REQUIRED');
    try {
      const staff = await fetchActiveStaffDirectory();
      const active = staff.filter((s) => s.accountStatus === 'ACTIVE');
      setStaffList(active);
      if (active[0]) setPrimaryAssigneeUid(active[0].uid);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDirectorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directTarget || !firebaseUser || !userProfile) return;
    setSubmitting(true);
    try {
      if (actionMode === 'FOR_INFORMATION') {
        await acknowledgeInboundForInformation({
          docItem: directTarget,
          directorInstruction: instructionText || 'ทราบ',
          actorUid: firebaseUser.uid,
          actorName: userProfile.displayName,
        });
        setSuccessNotice(`บันทึกเกษียนเพื่อทราบสำหรับเลขรับ ${directTarget.registerNumber} แล้ว`);
      } else {
        const assignee = staffList.find((s) => s.uid === primaryAssigneeUid);
        if (!assignee) {
          throw new Error('กรุณาเลือกผู้รับผิดชอบหลัก');
        }
        await createDirectorTask({
          inboundDoc: directTarget,
          taskTitle: `ดำเนินการตามหนังสือรับ ${directTarget.registerNumber}: ${directTarget.subject}`.slice(0, 290),
          directorInstruction: instructionText || 'ดำเนินการตามระเบียบที่เกี่ยวข้อง',
          primaryAssigneeUid: assignee.uid,
          primaryAssigneeName: assignee.displayName,
          assignedToUids: [assignee.uid],
          departmentId: assignee.departmentId || directTarget.departmentId,
          departmentName: assignee.departmentName || directTarget.departmentName || '',
          fiscalYear: directTarget.fiscalYear,
          priority: directTarget.priority,
          dueDate,
          actorUid: firebaseUser.uid,
          actorName: userProfile.displayName,
        });
        setSuccessNotice(`เกษียนสั่งการและมอบหมายงานให้ ${assignee.displayName} แล้ว`);
      }
      setDirectTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อสั่งการได้');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = items.filter((item) => {
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
    if (priorityFilter !== 'ALL' && item.priority !== priorityFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${item.registerNumber} ${item.sourceDocNumber} ${item.senderOrg} ${item.subject}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ทะเบียนหนังสือรับ · ปีงบประมาณ {selectedFiscalYear}
          </h2>
          <p className="text-sm text-slate-500">
            รอบเลขทะเบียนหนังสือรับใช้วงรอบปีปฏิทินตามระเบียบงานสารบรรณ
          </p>
        </div>
        {isSaraban && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            ลงทะเบียนหนังสือรับ
          </button>
        )}
      </div>

      {successNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successNotice}</span>
          </div>
          <button type="button" onClick={() => setSuccessNotice(null)} className="text-emerald-700">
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

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาเลขทะเบียนรับ, เลขที่หนังสือ, หน่วยงานผู้ส่ง หรือเรื่อง..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="ALL">ทุกสถานะ</option>
          <option value="REGISTERED">ลงทะเบียนแล้ว</option>
          <option value="PROPOSED">รอเสนอ ผอ.</option>
          <option value="DIRECTED">ผอ. สั่งการแล้ว</option>
          <option value="IN_PROGRESS">กำลังดำเนินการ</option>
          <option value="COMPLETED">เสร็จสิ้น</option>
          <option value="CANCELLED">ยกเลิกแล้ว</option>
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="ALL">ทุกชั้นความเร็ว</option>
          <option value="NORMAL">ปกติ</option>
          <option value="URGENT">ด่วน</option>
          <option value="VERY_URGENT">ด่วนมาก</option>
          <option value="MOST_URGENT">ด่วนที่สุด</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดทะเบียนหนังสือรับ...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileInput className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ไม่พบรายการหนังสือรับ</div>
            <p className="text-sm text-slate-500">
              {items.length === 0
                ? 'ยังไม่มีการลงทะเบียนหนังสือรับในปีงบประมาณที่เลือก'
                : 'ไม่พบรายการที่ตรงกับเงื่อนไขการค้นหา'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">เลขทะเบียนรับ</th>
                  <th className="py-3 px-4 whitespace-nowrap">วันที่รับ</th>
                  <th className="py-3 px-4 whitespace-nowrap">เลขที่หนังสือต้นทาง</th>
                  <th className="py-3 px-4">หน่วยงานผู้ส่ง / เรื่อง</th>
                  <th className="py-3 px-4 whitespace-nowrap">ชั้นความเร็ว</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((docItem) => (
                  <tr
                    key={docItem.id}
                    className="hover:bg-slate-50 cursor-pointer"
                    onClick={() => setSelectedDoc(docItem)}
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                      {docItem.registerNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatThaiDate(docItem.receivedDate)}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {docItem.sourceDocNumber}
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 line-clamp-1">{docItem.subject}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {docItem.senderOrg} · {docItem.departmentName || docItem.departmentId}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <PriorityChip priority={docItem.priority} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusChip status={docItem.status} />
                        {docItem.annotatedAttachmentPath && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                            <FileCheck2 className="w-3 h-3" />
                            เกษียน PDF v{docItem.endorsementVersion || 1}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-2">
                        {isSaraban && docItem.status === 'REGISTERED' && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!firebaseUser || !userProfile) return;
                              await proposeInboundToDirector({
                                docItem,
                                actorUid: firebaseUser.uid,
                                actorName: userProfile.displayName,
                              });
                              setSuccessNotice(`เสนอหนังสือรับ ${docItem.registerNumber} ให้ ผอ. พิจารณาแล้ว`);
                              loadData();
                            }}
                            className="px-2.5 py-1 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded hover:bg-amber-100"
                          >
                            เสนอ ผอ.
                          </button>
                        )}
                        {isDirector && docItem.status !== 'CANCELLED' && isPdfDoc(docItem) && (
                          <button
                            type="button"
                            onClick={() => setEndorsementTarget(docItem)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-700 text-white rounded hover:bg-blue-800"
                          >
                            <PenTool className="w-3 h-3" />
                            เกษียน PDF
                          </button>
                        )}
                        {isDirector && (docItem.status === 'PROPOSED' || docItem.status === 'REGISTERED') && (
                          <button
                            type="button"
                            onClick={() => handleOpenDirectorModal(docItem)}
                            className="px-2.5 py-1 text-xs font-medium bg-[#1E3A8A] text-white rounded hover:bg-[#172554]"
                          >
                            เกษียนสั่งการ
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedDoc(docItem)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-100"
                        >
                          รายละเอียด
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Inbound Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
              <h3 className="text-lg font-semibold text-slate-900">ลงทะเบียนหนังสือรับใหม่</h3>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">เลขที่หนังสือต้นทาง *</label>
                  <input
                    type="text"
                    required
                    value={sourceDocNumber}
                    onChange={(e) => setSourceDocNumber(e.target.value)}
                    placeholder="เช่น ศธ 07100/ว 125"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">หน่วยงานผู้ส่ง *</label>
                  <input
                    type="text"
                    required
                    value={senderOrg}
                    onChange={(e) => setSenderOrg(e.target.value)}
                    placeholder="เช่น สำนักงาน สกร.ประจำจังหวัดนราธิวาส"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">วันที่รับจริง *</label>
                  <input
                    type="date"
                    required
                    value={receivedDate}
                    onChange={(e) => setReceivedDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชั้นความเร็ว *</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="NORMAL">ปกติ</option>
                    <option value="URGENT">ด่วน</option>
                    <option value="VERY_URGENT">ด่วนมาก</option>
                    <option value="MOST_URGENT">ด่วนที่สุด</option>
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
                  placeholder="ระบุชื่อเรื่องหนังสือรับ"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มงานที่เกี่ยวข้อง *</label>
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">ช่องทางรับ</label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="สารบรรณอิเล็กทรอนิกส์">สารบรรณอิเล็กทรอนิกส์</option>
                    <option value="ไปรษณีย์ / ส่งด้วยตนเอง">ไปรษณีย์ / ส่งด้วยตนเอง</option>
                    <option value="อีเมลราชการ">อีเมลราชการ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทเอกสาร</label>
                  <select
                    value={documentType}
                    onChange={(e) => setDocumentType(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="หนังสือภายนอก">หนังสือภายนอก</option>
                    <option value="หนังสือภายใน">หนังสือภายใน</option>
                    <option value="หนังสือประทับตรา">หนังสือประทับตรา</option>
                    <option value="หนังสือประชาสัมพันธ์">หนังสือประชาสัมพันธ์</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ผู้รับหนังสือ</label>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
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

              {numberingPolicies.INBOUND.allowManual && (
                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={useManual}
                      onChange={(e) => setUseManual(e.target.checked)}
                    />
                    กำหนดเลขทะเบียนรับเอง (Manual Number)
                  </label>
                  {useManual && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={1}
                        value={manualNumber}
                        onChange={(e) => setManualNumber(e.target.value)}
                        placeholder="ระบุเลขลำดับ เช่น 45"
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

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-medium text-white bg-[#1E3A8A] rounded-lg hover:bg-[#172554] disabled:opacity-50"
                >
                  {submitting ? 'กำลังออกเลขทะเบียน...' : 'บันทึกและออกเลขทะเบียนรับ'}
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
                    เลขรับ {selectedDoc.registerNumber}
                  </span>
                  <StatusChip status={selectedDoc.status} />
                  <PriorityChip priority={selectedDoc.priority} />
                </div>
                <h3 className="text-base font-semibold text-slate-900">{selectedDoc.subject}</h3>
              </div>
              <button type="button" onClick={() => setSelectedDoc(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-slate-500">เลขที่หนังสือต้นทาง:</span>{' '}
                <span className="font-medium text-slate-900">{selectedDoc.sourceDocNumber}</span>
              </div>
              <div>
                <span className="text-slate-500">หน่วยงานผู้ส่ง:</span>{' '}
                <span className="font-medium text-slate-900">{selectedDoc.senderOrg}</span>
              </div>
              <div>
                <span className="text-slate-500">วันที่ลงหนังสือ:</span>{' '}
                <span className="font-medium text-slate-900">{formatThaiDate(selectedDoc.documentDate, true)}</span>
              </div>
              <div>
                <span className="text-slate-500">วันที่รับจริง:</span>{' '}
                <span className="font-medium text-slate-900">{formatThaiDate(selectedDoc.receivedDate, true)}</span>
              </div>
              <div>
                <span className="text-slate-500">กลุ่มงาน:</span>{' '}
                <span className="font-medium text-slate-900">{selectedDoc.departmentName || selectedDoc.departmentId}</span>
              </div>
              <div>
                <span className="text-slate-500">ช่องทางรับ:</span>{' '}
                <span className="font-medium text-slate-900">{selectedDoc.channel || '-'}</span>
              </div>
            </div>

            {selectedDoc.directorInstruction && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3.5 text-sm">
                <div className="font-semibold text-[#172554] mb-1">ข้อสั่งการผู้อำนวยการ</div>
                <p className="text-slate-800">{selectedDoc.directorInstruction}</p>
              </div>
            )}

            <FileUploadSection
              parentCollection="inbound_documents"
              parentDocumentId={selectedDoc.id}
              category="inbound"
              fiscalYear={selectedDoc.fiscalYear}
              currentFileVersion={selectedDoc.fileVersion || (selectedDoc.attachmentId ? 1 : 0)}
              currentStatus={selectedDoc.status}
              currentAttachmentName={selectedDoc.attachmentName}
              currentAttachmentPath={selectedDoc.attachmentPath}
              authorizedUids={selectedDoc.authorizedUids || []}
              canUpload={isSaraban}
              onUploaded={loadData}
            />

            {(selectedDoc.annotatedAttachmentPath || isPdfDoc(selectedDoc)) && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-semibold text-slate-900">
                    {selectedDoc.annotatedAttachmentPath
                      ? `มีไฟล์ PDF ฉบับเกษียนแล้ว (เวอร์ชัน v${selectedDoc.endorsementVersion || 1})`
                      : 'ไฟล์ PDF พร้อมเปิดอ่านและเกษียนด้วยลายมือดิจิทัล'}
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    {selectedDoc.annotatedAttachmentName || selectedDoc.attachmentName}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewerTarget(selectedDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {selectedDoc.annotatedAttachmentPath ? 'เปิดอ่าน / ดาวน์โหลดฉบับเกษียน' : 'เปิดอ่าน PDF'}
                  </button>
                  {isDirector && selectedDoc.status !== 'CANCELLED' && isPdfDoc(selectedDoc) && (
                    <button
                      type="button"
                      onClick={() => setEndorsementTarget(selectedDoc)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      <PenTool className="w-3.5 h-3.5" />
                      {selectedDoc.annotatedAttachmentPath ? 'เกษียนแก้ไข (เวอร์ชันใหม่)' : 'เปิดอ่านและเกษียน PDF'}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
              {isSaraban && selectedDoc.status !== 'CANCELLED' && (
                <button
                  type="button"
                  onClick={() => setCancelTarget(selectedDoc)}
                  className="px-3 py-2 text-xs font-medium text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                >
                  ยกเลิกเลขทะเบียน
                </button>
              )}
              <div className="flex items-center gap-2 ml-auto">
                {isSaraban && selectedDoc.status === 'REGISTERED' && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!firebaseUser || !userProfile) return;
                      await proposeInboundToDirector({
                        docItem: selectedDoc,
                        actorUid: firebaseUser.uid,
                        actorName: userProfile.displayName,
                      });
                      setSuccessNotice(`เสนอหนังสือรับ ${selectedDoc.registerNumber} ให้ ผอ. พิจารณาแล้ว`);
                      loadData();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-amber-600 text-white rounded-lg hover:bg-amber-700"
                  >
                    <Send className="w-4 h-4" />
                    เสนอผู้อำนวยการ
                  </button>
                )}
                {isDirector && (selectedDoc.status === 'PROPOSED' || selectedDoc.status === 'REGISTERED') && (
                  <button
                    type="button"
                    onClick={() => handleOpenDirectorModal(selectedDoc)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                  >
                    <ClipboardPlus className="w-4 h-4" />
                    เกษียนสั่งการ / มอบหมายงาน
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Director Instruction Modal */}
      {directTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                เกษียนสั่งการหนังสือรับ {directTarget.registerNumber}
              </h3>
              <button type="button" onClick={() => setDirectTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleDirectorSubmit} className="space-y-4">
              <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setActionMode('ACTION_REQUIRED')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md ${
                    actionMode === 'ACTION_REQUIRED' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  สั่งการและมอบหมายงาน
                </button>
                <button
                  type="button"
                  onClick={() => setActionMode('FOR_INFORMATION')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md ${
                    actionMode === 'FOR_INFORMATION' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  เพื่อทราบ (ปิดเรื่องโดยไม่สร้างงาน)
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ข้อความเกษียนสั่งการ *</label>
                <textarea
                  rows={3}
                  required
                  value={instructionText}
                  onChange={(e) => setInstructionText(e.target.value)}
                  placeholder={actionMode === 'FOR_INFORMATION' ? 'ทราบ' : 'ระบุข้อสั่งการของผู้อำนวยการ...'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {actionMode === 'ACTION_REQUIRED' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">ผู้รับผิดชอบหลัก *</label>
                    <select
                      required
                      value={primaryAssigneeUid}
                      onChange={(e) => setPrimaryAssigneeUid(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {staffList.map((s) => (
                        <option key={s.uid} value={s.uid}>
                          {s.displayName} ({s.position})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">กำหนดส่งงาน *</label>
                    <input
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDirectTarget(null)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                >
                  {submitting ? 'กำลังบันทึก...' : 'บันทึกข้อสั่งการ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="ยืนยันการยกเลิกเลขทะเบียนหนังสือรับ"
        description={`การยกเลิกเลขรับ ${cancelTarget?.registerNumber} จะคงเลขทะเบียนไว้ในระบบและไม่นำกลับมาใช้ใหม่`}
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
              collectionName: 'inbound_documents',
              series: 'INBOUND',
              documentId: cancelTarget.id,
              numberingPeriodId: cancelTarget.numberingPeriodId,
              sequenceNumber: cancelTarget.sequenceNumber,
              formattedNumber: cancelTarget.registerNumber,
              reason,
              version: cancelTarget.version,
              actorUid: firebaseUser.uid,
              actorName: userProfile.displayName,
            });
            setCancelTarget(null);
            setSelectedDoc(null);
            setSuccessNotice(`ยกเลิกเลขรับ ${cancelTarget.registerNumber} แล้ว`);
            await loadData();
          } finally {
            setSubmitting(false);
          }
        }}
      />

      {endorsementTarget && firebaseUser && userProfile && (
        <PdfEndorsementWorkspace
          docItem={endorsementTarget}
          actorUid={firebaseUser.uid}
          actorName={userProfile.displayName}
          isDirector={isDirector}
          onClose={() => setEndorsementTarget(null)}
          onFinalized={async (msg) => {
            setEndorsementTarget(null);
            setSuccessNotice(msg);
            await loadData();
          }}
        />
      )}

      {viewerTarget && (
        <AnnotatedPdfModal
          open={Boolean(viewerTarget)}
          onClose={() => setViewerTarget(null)}
          documentId={viewerTarget.id}
          registerNumber={viewerTarget.registerNumber}
          subject={viewerTarget.subject}
          originalPath={viewerTarget.attachmentPath}
          originalName={viewerTarget.attachmentName}
          annotatedPath={viewerTarget.annotatedAttachmentPath}
          annotatedName={viewerTarget.annotatedAttachmentName}
          endorsementVersion={viewerTarget.endorsementVersion}
        />
      )}
    </div>
  );
}
