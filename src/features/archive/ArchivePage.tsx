import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Download,
  Eye,
  FileWarning,
  FolderOpen,
  Loader2,
  Search,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  fetchCertificateBatches,
  fetchCertificates,
  fetchInboundDocuments,
  fetchOrders,
  fetchOutboundDocuments,
} from '../../services/documents.service';
import { fetchAuthorizedAttachmentBlobUrl } from '../../services/storage.service';
import { formatThaiDate } from '../../utils/thaiDate';
import { StatusChip } from '../../components/ui/StatusBadge';

type ArchiveCategoryKey =
  | 'ALL'
  | 'inbound'
  | 'outbound'
  | 'orders'
  | 'certificates'
  | 'diplomas'
  | 'awards'
  | 'pending_files';

interface ArchiveRow {
  id: string;
  category: Exclude<ArchiveCategoryKey, 'ALL' | 'pending_files'>;
  categoryLabel: string;
  docNumber: string;
  title: string;
  orgOrOwner: string;
  departmentName: string;
  documentDate: string;
  status: string;
  attachmentPath?: string;
  attachmentName?: string;
}

export function ArchivePage() {
  const { firebaseUser, selectedFiscalYear, hasAnyRole } = useAuth();
  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);

  const [rows, setRows] = useState<ArchiveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFolder, setSelectedFolder] = useState<ArchiveCategoryKey>('ALL');
  const [search, setSearch] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadArchive = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const [inb, out, ord, cert, batches] = await Promise.all([
        fetchInboundDocuments({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchOutboundDocuments({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchOrders({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchCertificates({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchCertificateBatches({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      ]);

      const combined: ArchiveRow[] = [
        ...inb.map((d) => ({
          id: d.id,
          category: 'inbound' as const,
          categoryLabel: 'หนังสือรับ',
          docNumber: d.registerNumber,
          title: d.subject,
          orgOrOwner: d.senderOrg,
          departmentName: d.departmentName || d.departmentId,
          documentDate: d.receivedDate,
          status: d.status,
          attachmentPath: d.attachmentPath,
          attachmentName: d.attachmentName,
        })),
        ...out.map((d) => ({
          id: d.id,
          category: 'outbound' as const,
          categoryLabel: 'หนังสือส่ง',
          docNumber: d.officialDocNumber,
          title: d.subject,
          orgOrOwner: `${d.to} (${d.requesterName})`,
          departmentName: d.departmentName || d.departmentId,
          documentDate: d.documentDate,
          status: d.status,
          attachmentPath: d.attachmentPath,
          attachmentName: d.attachmentName,
        })),
        ...ord.map((d) => ({
          id: d.id,
          category: 'orders' as const,
          categoryLabel: 'คำสั่งสถานศึกษา',
          docNumber: d.orderNumber,
          title: d.title,
          orgOrOwner: d.requesterName,
          departmentName: d.departmentName || d.departmentId,
          documentDate: d.orderDate,
          status: d.status,
          attachmentPath: d.attachmentPath,
          attachmentName: d.attachmentName,
        })),
        ...cert.map((d) => ({
          id: d.id,
          category: 'certificates' as const,
          categoryLabel: 'หนังสือรับรอง',
          docNumber: d.certificateNumber,
          title: `${d.certificateType} — ${d.recipientName}`,
          orgOrOwner: d.operatorName,
          departmentName: d.departmentName || d.departmentId,
          documentDate: d.documentDate,
          status: d.status,
          attachmentPath: d.attachmentPath,
          attachmentName: d.attachmentName,
        })),
        ...batches.map((b) => ({
          id: b.id,
          category: (b.category === 'DIPLOMA' ? 'diplomas' : 'awards') as 'diplomas' | 'awards',
          categoryLabel: b.category === 'DIPLOMA' ? 'วุฒิบัตร' : 'เกียรติบัตร',
          docNumber: b.quantity === 1 ? b.startFormatted : `${b.startFormatted} - ${b.endFormatted}`,
          title: b.projectName,
          orgOrOwner: b.requesterName || '-',
          departmentName: b.departmentName || b.departmentId,
          documentDate: b.issuedDate,
          status: b.status,
        })),
      ];

      setRows(combined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดคลังเอกสารได้');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged]);

  useEffect(() => {
    loadArchive();
  }, [firebaseUser?.uid, selectedFiscalYear, isPrivileged]);

  const counts = {
    inbound: rows.filter((r) => r.category === 'inbound').length,
    outbound: rows.filter((r) => r.category === 'outbound').length,
    orders: rows.filter((r) => r.category === 'orders').length,
    certificates: rows.filter((r) => r.category === 'certificates').length,
    diplomas: rows.filter((r) => r.category === 'diplomas').length,
    awards: rows.filter((r) => r.category === 'awards').length,
    pending: rows.filter(
      (r) =>
        ['inbound', 'outbound', 'orders', 'certificates'].includes(r.category) &&
        !r.attachmentPath &&
        r.status !== 'CANCELLED'
    ).length,
  };

  const folderCards: Array<{ key: ArchiveCategoryKey; title: string; count: number }> = [
    { key: 'inbound', title: 'คลังหนังสือรับ', count: counts.inbound },
    { key: 'outbound', title: 'คลังหนังสือส่ง', count: counts.outbound },
    { key: 'orders', title: 'คลังคำสั่งสถานศึกษา', count: counts.orders },
    { key: 'certificates', title: 'คลังหนังสือรับรอง', count: counts.certificates },
    { key: 'diplomas', title: 'คลังวุฒิบัตร', count: counts.diplomas },
    { key: 'awards', title: 'คลังเกียรติบัตร', count: counts.awards },
    { key: 'pending_files', title: 'รายการรอแนบไฟล์', count: counts.pending },
  ];

  const filtered = rows.filter((r) => {
    if (selectedFolder === 'pending_files') {
      if (
        !['inbound', 'outbound', 'orders', 'certificates'].includes(r.category) ||
        Boolean(r.attachmentPath) ||
        r.status === 'CANCELLED'
      ) {
        return false;
      }
    } else if (selectedFolder !== 'ALL' && r.category !== selectedFolder) {
      return false;
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${r.docNumber} ${r.title} ${r.orgOrOwner} ${r.departmentName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleOpenFile = async (row: ArchiveRow, downloadOnly = false) => {
    if (!row.attachmentPath) return;
    try {
      const url = await fetchAuthorizedAttachmentBlobUrl(row.attachmentPath);
      if (downloadOnly) {
        const a = document.createElement('a');
        a.href = url;
        a.download = row.attachmentName || `${row.docNumber}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } else {
        setPreviewTitle(`${row.docNumber} — ${row.title}`);
        setPreviewUrl(url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์ได้');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            คลังเอกสารดิจิทัล · ปีงบประมาณ {selectedFiscalYear}
          </h2>
          <p className="text-sm text-slate-500">
            แสดงเฉพาะเอกสารและไฟล์ที่คุณมีสิทธิ์เข้าถึง (ไม่เปิดเผยไฟล์ราชการผ่านลิงก์สาธารณะถาวร)
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedFolder('ALL')}
          className={`px-3.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap ${
            selectedFolder === 'ALL'
              ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
          }`}
        >
          แสดงทุกประเภท ({rows.length})
        </button>
      </div>

      {/* Folder Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        {folderCards.map((card) => {
          const active = selectedFolder === card.key;
          const isPending = card.key === 'pending_files';
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setSelectedFolder(card.key)}
              className={`text-left p-3.5 rounded-xl border transition-colors ${
                active
                  ? 'bg-[#172554] text-white border-[#172554]'
                  : 'bg-white text-slate-900 border-slate-200 hover:border-[#1E3A8A]'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                {isPending ? (
                  <FileWarning className={`w-5 h-5 ${active ? 'text-amber-300' : 'text-amber-600'}`} />
                ) : (
                  <FolderOpen className={`w-5 h-5 ${active ? 'text-amber-300' : 'text-[#1E3A8A]'}`} />
                )}
                <span className="text-lg font-bold tabular-nums">{card.count}</span>
              </div>
              <div className="text-xs font-medium truncate">{card.title}</div>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาเลขทะเบียน, ชื่อเรื่อง, หน่วยงาน หรือกลุ่มงาน..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {/* Table View */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดคลังเอกสาร...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Archive className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ไม่พบเอกสารในหมวดหมู่นี้</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">ประเภท</th>
                  <th className="py-3 px-4 whitespace-nowrap">เลขทะเบียน</th>
                  <th className="py-3 px-4">เรื่อง / หน่วยงาน</th>
                  <th className="py-3 px-4 whitespace-nowrap">วันที่เอกสาร</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">ไฟล์เอกสาร</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((row) => (
                  <tr key={`${row.category}_${row.id}`} className="hover:bg-slate-50">
                    <td className="py-3 px-4 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {row.categoryLabel}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#1E3A8A] tabular-nums whitespace-nowrap">
                      {row.docNumber}
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 line-clamp-1">{row.title}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {row.orgOrOwner} · {row.departmentName}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatThaiDate(row.documentDate)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusChip status={row.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {row.attachmentPath ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenFile(row, false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1E3A8A] text-white rounded hover:bg-[#172554]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            เปิดอ่าน
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenFile(row, true)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-300 rounded text-slate-700 hover:bg-slate-100"
                            title="ดาวน์โหลด"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">ยังไม่มีไฟล์</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {previewUrl && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <span className="text-sm font-semibold text-slate-900 truncate">{previewTitle}</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="px-3 py-1 text-xs font-medium bg-slate-100 text-slate-700 rounded-md"
              >
                ปิดหน้าต่าง
              </button>
            </div>
            <div className="flex-1 bg-slate-100">
              <iframe src={previewUrl} title="Archive Document Preview" className="w-full h-full border-0" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
