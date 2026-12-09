import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FileCheck2,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';
import {
  cancelRegisteredDocument,
  createNewRequestId,
  createOrderDocument,
  fetchOrders,
  updateOrderStatus,
} from '../../services/documents.service';
import { containsClassifiedWarning, OrderCreateSchema } from '../../schemas/saraban.schemas';
import { formatThaiDate, getBangkokNow } from '../../utils/thaiDate';
import { StatusChip } from '../../components/ui/StatusBadge';
import { FileUploadSection } from '../../components/ui/FileUploadSection';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { exportRowsToXlsx } from '../../utils/export';
import type { OrderDocument } from '../../types/saraban';

export function OrdersPage() {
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
  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);

  const [items, setItems] = useState<OrderDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [showCreate, setShowCreate] = useState(false);
  const [requestId, setRequestId] = useState(() => createNewRequestId('ord'));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [orderDate, setOrderDate] = useState(() => getBangkokNow().dateStr);
  const [title, setTitle] = useState('');
  const [departmentId, setDepartmentId] = useState(() => userProfile?.departmentId || departments[0]?.id || 'dept_admin');
  const [amendsOrderId, setAmendsOrderId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [useManual, setUseManual] = useState(false);
  const [manualNumber, setManualNumber] = useState('');
  const [manualReason, setManualReason] = useState('');

  const [selectedOrder, setSelectedOrder] = useState<OrderDocument | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OrderDocument | null>(null);

  useUnsavedWorkGuard('orders-form', Boolean(showCreate && (title || remarks || manualNumber)));

  const loadData = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOrders({
        fiscalYear: selectedFiscalYear,
        uid: firebaseUser.uid,
        isPrivileged,
      });
      setItems(data);
      if (selectedOrder) {
        const refreshed = data.find((o) => o.id === selectedOrder.id);
        if (refreshed) setSelectedOrder(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดทะเบียนคำสั่งสถานศึกษาได้');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged, selectedOrder]);

  useEffect(() => {
    loadData();
  }, [firebaseUser?.uid, selectedFiscalYear, isPrivileged]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setFormError(null);

    if (containsClassifiedWarning(title) || containsClassifiedWarning(remarks)) {
      setFormError('V2.0 ไม่รองรับการจัดเก็บเอกสารที่มีชั้นความลับของทางราชการ');
      return;
    }

    const parsedManual = useManual && manualNumber.trim() ? Number(manualNumber.trim()) : undefined;
    if (useManual && (!isSaraban || !numberingPolicies.ORDER.allowManual)) {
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

    const parsed = OrderCreateSchema.safeParse({
      orderDate,
      title,
      departmentId,
      amendsOrderId: amendsOrderId || undefined,
      remarks,
      manualNumber: parsedManual,
      manualReason: manualReason || undefined,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'ข้อมูลคำสั่งไม่ถูกต้อง');
      return;
    }

    setSubmitting(true);
    try {
      const deptName = departments.find((d) => d.id === departmentId)?.name || 'งานบริหารทั่วไป';
      const res = await createOrderDocument({
        policy: numberingPolicies.ORDER,
        requestId,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
        orderDate,
        title,
        departmentId,
        departmentName: deptName,
        amendsOrderId: amendsOrderId || undefined,
        remarks,
        manualNumber: parsedManual,
        manualReason: manualReason || undefined,
      });

      setSuccessNotice(`ออกเลขคำสั่งสถานศึกษาที่ ${res.formattedNumber} เรียบร้อยแล้ว`);
      setShowCreate(false);
      setTitle('');
      setRemarks('');
      setAmendsOrderId('');
      setUseManual(false);
      setManualNumber('');
      setManualReason('');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถขอเลขคำสั่งสถานศึกษาได้');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = items.filter((item) => {
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${item.orderNumber} ${item.title} ${item.requesterName} ${item.departmentName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleExportExcel = () => {
    exportRowsToXlsx(
      `ทะเบียนคำสั่งสถานศึกษา_${selectedFiscalYear}`,
      'ทะเบียนคำสั่ง',
      ['เลขที่คำสั่ง', 'วันที่คำสั่ง', 'เรื่อง', 'กลุ่มงาน', 'ผู้ขอเลข', 'สถานะ'],
      filtered.map((o) => [
        o.orderNumber,
        formatThaiDate(o.orderDate),
        o.title,
        o.departmentName || o.departmentId,
        o.requesterName,
        o.status,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ทะเบียนคำสั่งสถานศึกษา · ปีงบประมาณ {selectedFiscalYear}
          </h2>
          <p className="text-sm text-slate-500">
            ขอเลขคำสั่งล่วงหน้า แนบไฟล์คำสั่งฉบับลงนาม และจัดเก็บเข้าคลังคำสั่งแยกตามปี
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2.5 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => {
              setRequestId(createNewRequestId('ord'));
              setFormError(null);
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            ขอเลขคำสั่ง
          </button>
        </div>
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
            placeholder="ค้นหาเลขที่คำสั่ง, ชื่อเรื่อง หรือกลุ่มงาน..."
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
          <option value="ARCHIVED">จัดเก็บเข้าคลัง</option>
          <option value="CANCELLED">ยกเลิกแล้ว</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดทะเบียนคำสั่ง...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileCheck2 className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ไม่พบรายการคำสั่งสถานศึกษา</div>
            <p className="text-sm text-slate-500">กดปุ่ม "ขอเลขคำสั่ง" เพื่อออกเลขคำสั่งใหม่</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">เลขที่คำสั่ง</th>
                  <th className="py-3 px-4 whitespace-nowrap">วันที่คำสั่ง</th>
                  <th className="py-3 px-4">ชื่อเรื่องคำสั่ง / กลุ่มงาน</th>
                  <th className="py-3 px-4 whitespace-nowrap">ผู้ขอเลข</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setSelectedOrder(ord)}>
                    <td className="py-3 px-4 font-mono font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                      {ord.orderNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatThaiDate(ord.orderDate)}
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 line-clamp-1">{ord.title}</div>
                      <div className="text-xs text-slate-500 truncate">{ord.departmentName || ord.departmentId}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{ord.requesterName}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusChip status={ord.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(ord)}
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

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
              <h3 className="text-lg font-semibold text-slate-900">ขอเลขคำสั่งสถานศึกษา</h3>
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">วันที่คำสั่ง *</label>
                  <input
                    type="date"
                    required
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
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
                <label className="block text-xs font-medium text-slate-700 mb-1">เรื่องคำสั่ง *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="เช่น แต่งตั้งคณะกรรมการดำเนินงาน..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  แก้ไขเพิ่มเติมจากคำสั่งเดิม (ถ้ามี)
                </label>
                <select
                  value={amendsOrderId}
                  onChange={(e) => setAmendsOrderId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- เป็นคำสั่งใหม่ --</option>
                  {items.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} — {o.title.slice(0, 60)}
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
              {isSaraban && numberingPolicies.ORDER.allowManual && (
                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={useManual}
                      onChange={(e) => setUseManual(e.target.checked)}
                    />
                    ออกเลขคำสั่ง Manual (เจ้าหน้าที่สารบรรณ)
                  </label>
                  {useManual && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={1}
                        value={manualNumber}
                        onChange={(e) => setManualNumber(e.target.value)}
                        placeholder="เลขลำดับคำสั่ง"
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
                  className="px-5 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                >
                  {submitting ? 'กำลังออกเลขคำสั่ง...' : 'ยืนยันออกเลขคำสั่ง'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono text-lg font-bold text-[#1E3A8A] tabular-nums">
                    คำสั่งที่ {selectedOrder.orderNumber}
                  </span>
                  <StatusChip status={selectedOrder.status} />
                </div>
                <h3 className="text-base font-semibold text-slate-900">{selectedOrder.title}</h3>
              </div>
              <button type="button" onClick={() => setSelectedOrder(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-slate-500">วันที่คำสั่ง:</span>{' '}
                <span className="font-medium">{formatThaiDate(selectedOrder.orderDate, true)}</span>
              </div>
              <div>
                <span className="text-slate-500">ผู้ขอเลข:</span>{' '}
                <span className="font-medium">{selectedOrder.requesterName}</span>
              </div>
              <div>
                <span className="text-slate-500">กลุ่มงาน:</span>{' '}
                <span className="font-medium">{selectedOrder.departmentName || selectedOrder.departmentId}</span>
              </div>
              {selectedOrder.amendsOrderId && (
                <div>
                  <span className="text-slate-500">เชื่อมโยงคำสั่งเดิม:</span>{' '}
                  <span className="font-mono text-xs">{selectedOrder.amendsOrderId}</span>
                </div>
              )}
            </div>

            <FileUploadSection
              parentCollection="orders"
              parentDocumentId={selectedOrder.id}
              category="orders"
              fiscalYear={selectedOrder.fiscalYear}
              currentFileVersion={selectedOrder.fileVersion || 0}
              currentStatus={selectedOrder.status}
              currentAttachmentName={selectedOrder.attachmentName}
              currentAttachmentPath={selectedOrder.attachmentPath}
              authorizedUids={selectedOrder.authorizedUids || []}
              canUpload={isSaraban || selectedOrder.ownerUid === firebaseUser?.uid}
              onUploaded={loadData}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
              {(isSaraban || selectedOrder.ownerUid === firebaseUser?.uid) &&
                selectedOrder.status !== 'CANCELLED' && (
                  <button
                    type="button"
                    onClick={() => setCancelTarget(selectedOrder)}
                    className="px-3 py-2 text-xs font-medium text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    ยกเลิกคำสั่ง
                  </button>
                )}

              <div className="flex items-center gap-2 ml-auto">
                {isSaraban && selectedOrder.status === 'ATTACHED' && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!firebaseUser || !userProfile) return;
                      await updateOrderStatus({
                        order: selectedOrder,
                        nextStatus: 'VERIFIED',
                        actorUid: firebaseUser.uid,
                        actorName: userProfile.displayName,
                      });
                      setSuccessNotice(`ตรวจสอบคำสั่ง ${selectedOrder.orderNumber} แล้ว`);
                      loadData();
                    }}
                    className="px-3.5 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                  >
                    ยืนยันตรวจสอบไฟล์
                  </button>
                )}
                {isSaraban && (selectedOrder.status === 'ATTACHED' || selectedOrder.status === 'VERIFIED') && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!firebaseUser || !userProfile) return;
                      await updateOrderStatus({
                        order: selectedOrder,
                        nextStatus: 'ARCHIVED',
                        actorUid: firebaseUser.uid,
                        actorName: userProfile.displayName,
                      });
                      setSuccessNotice(`จัดเก็บคำสั่ง ${selectedOrder.orderNumber} เข้าคลังแล้ว`);
                      loadData();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    จัดเก็บเข้าคลังคำสั่ง
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="ยืนยันการยกเลิกคำสั่งสถานศึกษา"
        description={`คำสั่งเลขที่ ${cancelTarget?.orderNumber} จะถูกบันทึกสถานะยกเลิกในทะเบียนโดยยังคงเลขเดิมไว้`}
        confirmLabel="ยืนยันยกเลิกคำสั่ง"
        requireReason
        danger
        loading={submitting}
        onCancel={() => setCancelTarget(null)}
        onConfirm={async (reason) => {
          if (!cancelTarget || !firebaseUser || !userProfile || !reason) return;
          setSubmitting(true);
          try {
            await cancelRegisteredDocument({
              collectionName: 'orders',
              series: 'ORDER',
              documentId: cancelTarget.id,
              numberingPeriodId: cancelTarget.numberingPeriodId,
              sequenceNumber: cancelTarget.sequenceNumber,
              formattedNumber: cancelTarget.orderNumber,
              reason,
              version: cancelTarget.version,
              actorUid: firebaseUser.uid,
              actorName: userProfile.displayName,
            });
            setCancelTarget(null);
            setSelectedOrder(null);
            setSuccessNotice(`ยกเลิกคำสั่ง ${cancelTarget.orderNumber} แล้ว`);
            await loadData();
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </div>
  );
}
