import React, { useEffect, useState } from 'react';
import { Download, FileCheck2, FileText, Loader2, ShieldAlert, X } from 'lucide-react';
import { fetchAuthorizedAttachmentBlobUrl } from '../../services/storage.service';
import { fetchDocumentEndorsements } from '../../services/endorsement.service';
import { formatThaiDateTime } from '../../utils/thaiDate';
import type { DocumentEndorsementRecord } from '../../types/endorsement';

interface AnnotatedPdfModalProps {
  open: boolean;
  onClose: () => void;
  documentId: string;
  registerNumber: string;
  subject: string;
  originalPath?: string;
  originalName?: string;
  annotatedPath?: string;
  annotatedName?: string;
  endorsementVersion?: number;
}

export const AnnotatedPdfModal: React.FC<AnnotatedPdfModalProps> = ({
  open,
  onClose,
  documentId,
  registerNumber,
  subject,
  originalPath,
  originalName,
  annotatedPath,
  annotatedName,
  endorsementVersion,
}) => {
  const [activeTab, setActiveTab] = useState<'annotated' | 'original'>(
    annotatedPath ? 'annotated' : 'original'
  );
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [endorsements, setEndorsements] = useState<DocumentEndorsementRecord[]>([]);

  useEffect(() => {
    if (!open) return;
    setActiveTab(annotatedPath ? 'annotated' : 'original');
    fetchDocumentEndorsements(documentId)
      .then(setEndorsements)
      .catch(() => setEndorsements([]));
  }, [open, documentId, annotatedPath]);

  useEffect(() => {
    if (!open) return;
    const targetPath = activeTab === 'annotated' ? annotatedPath : originalPath;
    if (!targetPath) {
      setBlobUrl(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);

    fetchAuthorizedAttachmentBlobUrl(targetPath)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'ไม่สามารถดึงไฟล์เอกสารได้ กรุณาตรวจสอบสิทธิ์การเข้าถึง'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [open, activeTab, annotatedPath, originalPath]);

  if (!open) return null;

  const activeFileName =
    activeTab === 'annotated'
      ? annotatedName || `${registerNumber}_เกษียน.pdf`
      : originalName || `${registerNumber}_ต้นฉบับ.pdf`;

  const handleDownload = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = activeFileName;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-3 sm:p-5">
      <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 border border-blue-200">
                {registerNumber}
              </span>
              <h3 className="truncate text-sm font-bold text-slate-900">{subject}</h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {annotatedPath
                ? `แสดงไฟล์หนังสือเกษียนแล้ว (เวอร์ชัน v${endorsementVersion || 1}) แยกจากไฟล์ต้นฉบับอย่างปลอดภัย`
                : 'แสดงไฟล์หนังสือราชการต้นฉบับ (แบบอ่านอย่างเดียว)'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {annotatedPath && originalPath && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('annotated')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                    activeTab === 'annotated'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                  ฉบับเกษียนแล้ว
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('original')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                    activeTab === 'original'
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  ต้นฉบับเดิม
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleDownload}
              disabled={!blobUrl || loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              ดาวน์โหลด
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="relative flex-1 bg-slate-100 overflow-hidden">
          {loading ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-600">
              <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
              <span className="text-xs font-medium">กำลังโหลดไฟล์เอกสารอย่างปลอดภัย...</span>
            </div>
          ) : error ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center">
              <ShieldAlert className="mb-2 h-8 w-8 text-red-500" />
              <p className="text-sm font-semibold text-red-700">{error}</p>
            </div>
          ) : blobUrl ? (
            <iframe
              title={activeFileName}
              src={blobUrl}
              className="h-full w-full border-0"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              ไม่พบไฟล์เอกสารในระบบ
            </div>
          )}
        </div>

        {/* Endorsement Version Trail Footer */}
        {endorsements.length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-700">ประวัติการเกษียน:</span>
            {endorsements.slice(0, 3).map((e) => (
              <span key={e.id}>
                v{e.version} ({e.status === 'FINALIZED' ? 'ฉบับล่าสุด' : e.status}) · {e.createdByName}
                {e.finalizedAt ? ` · ${formatThaiDateTime(e.finalizedAt)}` : ''}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
