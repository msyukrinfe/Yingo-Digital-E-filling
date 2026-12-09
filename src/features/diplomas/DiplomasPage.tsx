import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Copy,
  Edit3,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';
import {
  allocateAndMaterializeBatch,
  createNewRequestId,
  fetchBatchItems,
  fetchCertificateBatches,
  materializeBatchItems,
  updateBatchItemRecipient,
} from '../../services/documents.service';
import { BatchAllocateSchema } from '../../schemas/saraban.schemas';
import { formatThaiDate, getBangkokNow } from '../../utils/thaiDate';
import { exportRowsToXlsx, parseRecipientImportFile } from '../../utils/export';
import { StatusChip } from '../../components/ui/StatusBadge';
import type { CertificateBatch, CertificateItem, DiplomaAwardCategory } from '../../types/saraban';

export function DiplomasPage() {
  const {
    firebaseUser,
    userProfile,
    selectedFiscalYear,
    departments,
    numberingPolicies,
    hasAnyRole,
  } = useAuth();

  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);

  const [activeTab, setActiveTab] = useState<DiplomaAwardCategory>('DIPLOMA');
  const [batches, setBatches] = useState<CertificateBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Allocate Batch Modal
  const [showCreate, setShowCreate] = useState(false);
  const [requestId, setRequestId] = useState(() => createNewRequestId('batch'));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [projectName, setProjectName] = useState('');
  const [courseName, setCourseName] = useState('');
  const [recipientGroup, setRecipientGroup] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [issuedDate, setIssuedDate] = useState(() => getBangkokNow().dateStr);
  const [departmentId, setDepartmentId] = useState(() => userProfile?.departmentId || departments[0]?.id || 'dept_admin');
  const [importedNames, setImportedNames] = useState<string[]>([]);

  // Batch Items Drawer
  const [selectedBatch, setSelectedBatch] = useState<CertificateBatch | null>(null);
  const [batchItems, setBatchItems] = useState<CertificateItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  useUnsavedWorkGuard(
    'diplomas-form',
    Boolean(
      (showCreate && (projectName || courseName || recipientGroup || importedNames.length > 0)) ||
        editingItemId
    )
  );

  const loadBatches = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCertificateBatches({
        fiscalYear: selectedFiscalYear,
        uid: firebaseUser.uid,
        isPrivileged,
      });
      setBatches(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดทะเบียนวุฒิบัตร/เกียรติบัตรได้');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged]);

  useEffect(() => {
    loadBatches();
  }, [firebaseUser?.uid, selectedFiscalYear, isPrivileged]);

  const handleImportRecipients = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const names = await parseRecipientImportFile(file);
      if (names.length === 0) {
        setFormError('ไม่พบรายชื่อผู้รับในไฟล์ที่นำเข้า');
        return;
      }
      setImportedNames(names);
      setQuantity(names.length);
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ Excel/CSV ได้');
    } finally {
      e.target.value = '';
    }
  };

  const handleAllocateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setFormError(null);

    const parsed = BatchAllocateSchema.safeParse({
      category: activeTab,
      projectName,
      courseName,
      recipientGroup,
      quantity: Number(quantity),
      issuedDate,
      departmentId,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง');
      return;
    }

    setSubmitting(true);
    try {
      const deptName = departments.find((d) => d.id === departmentId)?.name || 'งานบริหารทั่วไป';
      const policy = activeTab === 'DIPLOMA' ? numberingPolicies.DIPLOMA : numberingPolicies.AWARD;
      const res = await allocateAndMaterializeBatch({
        category: activeTab,
        policy,
        projectName,
        courseName,
        recipientGroup,
        quantity: Number(quantity),
        issuedDate,
        departmentId,
        departmentName: deptName,
        requestId,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
        recipientNames: importedNames.length > 0 ? importedNames : undefined,
      });

      setSuccessNotice(
        `จัดสรรเลข${activeTab === 'DIPLOMA' ? 'วุฒิบัตร' : 'เกียรติบัตร'} ช่วง ${res.startFormatted} ถึง ${res.endFormatted} (${quantity} ฉบับ) สำเร็จ`
      );
      setShowCreate(false);
      setProjectName('');
      setCourseName('');
      setRecipientGroup('');
      setQuantity(1);
      setImportedNames([]);
      await loadBatches();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถจัดสรรช่วงเลขได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenBatchItems = async (batch: CertificateBatch) => {
    setSelectedBatch(batch);
    setLoadingItems(true);
    try {
      const items = await fetchBatchItems(batch.id);
      setBatchItems(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายชื่อในชุดเลขได้');
    } finally {
      setLoadingItems(false);
    }
  };

  const handleAttachNamesToExistingBatch = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedBatch || !firebaseUser) return;
    try {
      const names = await parseRecipientImportFile(file);
      if (names.length === 0) return;
      const policy = selectedBatch.category === 'DIPLOMA' ? numberingPolicies.DIPLOMA : numberingPolicies.AWARD;
      await materializeBatchItems({
        batchId: selectedBatch.id,
        category: selectedBatch.category,
        policy,
        startNumber: selectedBatch.startNumber,
        quantity: selectedBatch.quantity,
        projectName: selectedBatch.projectName,
        courseName: selectedBatch.courseName || '',
        issuedDate: selectedBatch.issuedDate,
        departmentId: selectedBatch.departmentId,
        actorUid: firebaseUser.uid,
        recipientNames: names,
        existingCount: selectedBatch.materializedCount,
      });
      await handleOpenBatchItems(selectedBatch);
      await loadBatches();
      setSuccessNotice('ผูกเลขทะเบียนกับรายชื่อผู้รับสำเร็จ');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถผูกรายชื่อได้');
    } finally {
      e.target.value = '';
    }
  };

  const visibleBatches = batches.filter((b) => {
    if (b.category !== activeTab) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${b.startFormatted} ${b.endFormatted} ${b.projectName} ${b.courseName || ''}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="space-y-5">
      {/* Category Switcher (Strict Separate Counters) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('DIPLOMA')}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'DIPLOMA' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทะเบียนวุฒิบัตร (วบ.ยอ.)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('AWARD')}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'AWARD' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทะเบียนเกียรติบัตร (กบ.ยอ.)
            </button>
          </div>
          <p className="text-xs text-slate-500">
            ชุดเลขวุฒิบัตร (วบ.ยอ.) และเกียรติบัตร (กบ.ยอ.) ใช้ตัวนับแยกกันอย่างเด็ดขาดและจัดสรรช่วงเลขแบบ Atomic Transaction
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setRequestId(createNewRequestId('batch'));
            setFormError(null);
            setShowCreate(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          ขอเลข{activeTab === 'DIPLOMA' ? 'วุฒิบัตร' : 'เกียรติบัตร'} (รายฉบับ / เป็นชุด)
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
            placeholder="ค้นหาเลขที่ช่วง, ชื่อโครงการ, หลักสูตร..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดทะเบียน...</span>
          </div>
        ) : visibleBatches.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Award className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">
              ยังไม่มีรายการ{activeTab === 'DIPLOMA' ? 'วุฒิบัตร' : 'เกียรติบัตร'}
            </div>
            <p className="text-sm text-slate-500">สามารถออกเลขรายฉบับหรือจัดสรรเป็นชุดพร้อมนำเข้า Excel/CSV ได้ทันที</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">ช่วงเลขที่</th>
                  <th className="py-3 px-4 whitespace-nowrap">จำนวน</th>
                  <th className="py-3 px-4">โครงการ / กิจกรรม / หลักสูตร</th>
                  <th className="py-3 px-4 whitespace-nowrap">วันที่ออก</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {visibleBatches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => handleOpenBatchItems(b)}>
                    <td className="py-3 px-4 font-mono font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                      {b.quantity === 1 ? b.startFormatted : `${b.startFormatted} – ${b.endFormatted}`}
                    </td>
                    <td className="py-3 px-4 tabular-nums whitespace-nowrap font-medium">
                      {b.quantity} ฉบับ
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 line-clamp-1">{b.projectName}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {b.courseName ? `${b.courseName} · ` : ''}
                        {b.requesterName}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                      {formatThaiDate(b.issuedDate)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusChip status={b.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(`${b.startFormatted} ถึง ${b.endFormatted}`);
                            setSuccessNotice('คัดลอกช่วงเลขทะเบียนแล้ว');
                          }}
                          className="p-1.5 text-slate-500 hover:text-[#1E3A8A] border border-slate-200 rounded"
                          title="คัดลอกเลขเริ่มต้น-สิ้นสุด"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenBatchItems(b)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-100"
                        >
                          รายชื่อผู้รับ ({b.materializedCount}/{b.quantity})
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

      {/* Allocate Batch Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                ขอเลข{activeTab === 'DIPLOMA' ? 'วุฒิบัตร (วบ.ยอ.)' : 'เกียรติบัตร (กบ.ยอ.)'}
              </h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            {formError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">
                {formError}
              </div>
            )}
            <form onSubmit={handleAllocateSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ชื่อโครงการ / กิจกรรม *</label>
                <input
                  type="text"
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="ระบุชื่อโครงการหรือกิจกรรม"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">หลักสูตร (ถ้ามี)</label>
                  <input
                    type="text"
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มผู้รับ</label>
                  <input
                    type="text"
                    value={recipientGroup}
                    onChange={(e) => setRecipientGroup(e.target.value)}
                    placeholder="เช่น นักศึกษา กศน. / ประชาชน"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">จำนวนฉบับ *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={2000}
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">วันที่ออก *</label>
                  <input
                    type="date"
                    required
                    value={issuedDate}
                    onChange={(e) => setIssuedDate(e.target.value)}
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

              <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    นำเข้ารายชื่อผู้รับจาก CSV / XLSX (ไม่บังคับ)
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md cursor-pointer hover:bg-slate-100">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    เลือกไฟล์รายชื่อ
                    <input
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      onChange={handleImportRecipients}
                      className="hidden"
                    />
                  </label>
                </div>
                {importedNames.length > 0 && (
                  <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2">
                    ตรวจพบรายชื่อผู้รับ {importedNames.length} รายการ (ตัวอย่าง: {importedNames.slice(0, 3).join(', ')}
                    {importedNames.length > 3 ? '...' : ''})
                  </div>
                )}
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
                  {submitting ? 'กำลังจัดสรรช่วงเลข...' : 'จัดสรรเลขทะเบียน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Items Drawer Modal */}
      {selectedBatch && (
        <div className="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="text-sm font-mono font-bold text-[#1E3A8A] tabular-nums">
                  {selectedBatch.startFormatted} – {selectedBatch.endFormatted} ({selectedBatch.quantity} ฉบับ)
                </div>
                <h3 className="text-base font-semibold text-slate-900">{selectedBatch.projectName}</h3>
              </div>
              <button type="button" onClick={() => setSelectedBatch(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 py-3 border-b border-slate-100">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#1E3A8A]" />
                นำเข้า / ผูกรายชื่อจาก Excel/CSV
                <input type="file" accept=".csv,.xlsx,.xls" onChange={handleAttachNamesToExistingBatch} className="hidden" />
              </label>

              {batchItems.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToXlsx(
                      `ทะเบียน_${selectedBatch.category}_${selectedBatch.startNumber}-${selectedBatch.endNumber}`,
                      'รายชื่อผู้รับ',
                      ['เลขทะเบียน', 'ชื่อผู้รับ', 'โครงการ/กิจกรรม', 'วันที่ออก'],
                      batchItems.map((it) => [
                        it.formattedNumber,
                        it.recipientName,
                        it.projectName || '',
                        formatThaiDate(it.issuedDate),
                      ])
                    )
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                >
                  Export รายชื่อ Excel
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto mt-3">
              {loadingItems ? (
                <div className="p-8 text-center text-slate-500">กำลังโหลดรายการ...</div>
              ) : batchItems.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  ยังไม่มีรายชื่อผู้รับรายฉบับในชุดนี้ สามารถนำเข้าไฟล์ Excel/CSV เพื่อผูกเลขแต่ละฉบับกับผู้รับได้
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2 px-3">เลขทะเบียน</th>
                      <th className="py-2 px-3">ชื่อ - นามสกุลผู้รับ</th>
                      <th className="py-2 px-3 text-right">แก้ไขชื่อ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchItems.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 px-3 font-mono font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                          {item.formattedNumber}
                        </td>
                        <td className="py-2 px-3">
                          {editingItemId === item.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                className="flex-1 px-2 py-1 text-sm border border-slate-300 rounded"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!firebaseUser || !userProfile || !editingName.trim()) return;
                                  await updateBatchItemRecipient({
                                    itemId: item.id,
                                    recipientName: editingName,
                                    actorUid: firebaseUser.uid,
                                    actorName: userProfile.displayName,
                                  });
                                  setEditingItemId(null);
                                  await handleOpenBatchItems(selectedBatch);
                                }}
                                className="px-2.5 py-1 text-xs bg-[#1E3A8A] text-white rounded"
                              >
                                บันทึก
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingItemId(null)}
                                className="px-2 py-1 text-xs text-slate-600"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          ) : (
                            item.recipientName
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {editingItemId !== item.id && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingItemId(item.id);
                                setEditingName(item.recipientName);
                              }}
                              className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-[#1E3A8A]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              แก้ไข
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
