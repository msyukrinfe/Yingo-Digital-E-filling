import React, { useRef, useState } from 'react';
import { Eye, FileText, History, Loader2, Upload, Download, XCircle, RotateCcw } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';
import {
  cancelDriveUploadSession,
  fetchAttachmentVersions,
  fetchAuthorizedAttachmentBlobUrl,
  uploadManagedAttachment,
} from '../../services/storage.service';
import { formatThaiDateTime } from '../../utils/thaiDate';
import type { AttachmentCategory, AttachmentRecord } from '../../types/saraban';

interface FileUploadSectionProps {
  parentCollection: 'inbound_documents' | 'outbound_documents' | 'orders' | 'certificates' | 'tasks';
  parentDocumentId: string;
  category: AttachmentCategory;
  fiscalYear: number;
  currentFileVersion: number;
  currentStatus?: string;
  currentAttachmentName?: string;
  currentAttachmentPath?: string;
  authorizedUids: string[];
  canUpload: boolean;
  onUploaded?: () => void;
}

export function FileUploadSection({
  parentCollection,
  parentDocumentId,
  category,
  fiscalYear,
  currentFileVersion,
  currentStatus,
  currentAttachmentName,
  currentAttachmentPath,
  authorizedUids,
  canUpload,
  onUploaded,
}: FileUploadSectionProps) {
  const { firebaseUser, userProfile } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [versions, setVersions] = useState<AttachmentRecord[] | null>(null);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('application/pdf');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [resumableFile, setResumableFile] = useState<File | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useUnsavedWorkGuard(`upload-${parentDocumentId}`, uploading);

  const runUpload = async (file: File, resumeSessionId?: string) => {
    if (!firebaseUser || !userProfile) return;
    setError(null);
    setUploading(true);
    if (!resumeSessionId) setProgress(0);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await uploadManagedAttachment({
        file,
        parentCollection,
        parentDocumentId,
        category,
        fiscalYear,
        currentFileVersion,
        currentStatus,
        authorizedUids,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
        resumeSessionId,
        onSessionReady: setActiveSessionId,
        onProgress: setProgress,
        signal: controller.signal,
      });
      setResumableFile(null);
      setActiveSessionId(null);
      setVersions(null);
      onUploaded?.();
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setError('ยกเลิกการอัปโหลดเรียบร้อยแล้ว');
        setResumableFile(null);
        setActiveSessionId(null);
      } else {
        setResumableFile(file);
        setError(err instanceof Error ? err.message : 'ไม่สามารถอัปโหลดไฟล์ได้');
      }
    } finally {
      setUploading(false);
      abortControllerRef.current = null;
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setActiveSessionId(null);
    setResumableFile(null);
    await runUpload(file);
    e.target.value = '';
  };

  const handleCancelUpload = async () => {
    abortControllerRef.current?.abort();
    if (activeSessionId) {
      await cancelDriveUploadSession(activeSessionId);
      setActiveSessionId(null);
    }
    setResumableFile(null);
  };

  const handleLoadVersions = async () => {
    setLoadingVersions(true);
    try {
      const list = await fetchAttachmentVersions(parentDocumentId);
      setVersions(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดประวัติเวอร์ชันไฟล์ได้');
    } finally {
      setLoadingVersions(false);
    }
  };

  const handlePreview = async (path: string, mime = 'application/pdf') => {
    setLoadingPreview(true);
    setError(null);
    try {
      const url = await fetchAuthorizedAttachmentBlobUrl(path);
      setPreviewMime(mime);
      setPreviewUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเปิดอ่านไฟล์ได้ หรือคุณไม่มีสิทธิ์เข้าถึงไฟล์นี้');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleDownload = async (path: string, fileName: string) => {
    setError(null);
    try {
      const url = await fetchAuthorizedAttachmentBlobUrl(path);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถดาวน์โหลดไฟล์ได้');
    }
  };

  return (
    <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <FileText className="w-4 h-4 text-[#1E3A8A]" />
          <span>ไฟล์เอกสารแนบ Google Drive (PDF / JPEG / PNG สูงสุด 20 MiB · Chunked Resumable)</span>
        </div>
        <button
          type="button"
          onClick={handleLoadVersions}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E3A8A] hover:underline"
        >
          <History className="w-3.5 h-3.5" />
          <span>{loadingVersions ? 'กำลังโหลด...' : 'ประวัติเวอร์ชันไฟล์'}</span>
        </button>
      </div>

      {currentAttachmentPath && currentAttachmentName ? (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 truncate">{currentAttachmentName}</div>
            <div className="text-xs text-slate-500">
              เวอร์ชัน {currentFileVersion || 1} · จัดเก็บแบบส่วนตัวใน Google Drive API v3 (ตรวจ Magic Bytes + SHA-256)
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingPreview}
              onClick={() =>
                handlePreview(
                  currentAttachmentPath,
                  currentAttachmentName.toLowerCase().endsWith('.png')
                    ? 'image/png'
                    : currentAttachmentName.toLowerCase().endsWith('.jpg') ||
                      currentAttachmentName.toLowerCase().endsWith('.jpeg')
                    ? 'image/jpeg'
                    : 'application/pdf'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E3A8A] text-white rounded-md hover:bg-[#172554]"
            >
              {loadingPreview ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
              เปิดอ่าน
            </button>
            <button
              type="button"
              onClick={() => handleDownload(currentAttachmentPath, currentAttachmentName)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              ดาวน์โหลด
            </button>
          </div>
        </div>
      ) : (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          ยังไม่มีไฟล์เอกสารแนบ
        </div>
      )}

      {canUpload && currentStatus !== 'CANCELLED' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer">
              <Upload className="w-4 h-4 text-[#1E3A8A]" />
              <span>{currentAttachmentPath ? 'อัปโหลดเวอร์ชันใหม่ (ไม่ทับฉบับเดิม)' : 'เลือกไฟล์เพื่ออัปโหลด'}</span>
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                disabled={uploading}
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            {uploading && (
              <button
                type="button"
                onClick={handleCancelUpload}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-lg hover:bg-red-100"
              >
                <XCircle className="w-3.5 h-3.5" />
                ยกเลิกการอัปโหลด
              </button>
            )}
            {!uploading && resumableFile && activeSessionId && (
              <button
                type="button"
                onClick={() => runUpload(resumableFile, activeSessionId)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium rounded-lg hover:bg-amber-100"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                ดำเนินการอัปโหลดต่อ (Resume)
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            หมายเหตุ: ระบบนี้ไม่รองรับการจัดเก็บเอกสารที่มีชั้นความลับของทางราชการ · อัปโหลดแบบแบ่งส่วนละ 2 MiB รองรับ Resume
          </p>
          {uploading && (
            <div className="mt-2 space-y-1">
              <div className="flex justify-between text-xs text-slate-600 tabular-nums">
                <span>กำลังส่งชิ้นส่วนไฟล์ไปยัง Google Drive...</span>
                <span>{progress}%</span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1E3A8A] transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </div>
      )}

      {versions && versions.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
          <div className="text-xs font-semibold text-slate-700">ประวัติเวอร์ชันทั้งหมด</div>
          <div className="divide-y divide-slate-100">
            {versions.map((v) => (
              <div key={v.attachmentId} className="py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">v{v.version}</span> ·{' '}
                  <span className="text-slate-700 truncate">{v.originalFileName}</span>
                  <div className="text-slate-400">
                    {(v.sizeBytes / 1024).toFixed(1)} KB · {formatThaiDateTime(v.uploadedAt)}
                  </div>
                </div>
                {v.attachmentStatus === 'READY' && (
                  <button
                    type="button"
                    onClick={() => handlePreview(v.storagePath, v.contentType)}
                    className="text-[#1E3A8A] hover:underline font-medium shrink-0"
                  >
                    เปิดอ่าน
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {previewUrl && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <span className="text-sm font-semibold text-slate-900 truncate">
                ตัวอย่างเอกสาร: {currentAttachmentName}
              </span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="px-3 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md"
              >
                ปิดหน้าต่าง
              </button>
            </div>
            <div className="flex-1 bg-slate-100 overflow-auto flex items-center justify-center">
              {previewMime === 'application/pdf' ? (
                <iframe
                  src={previewUrl}
                  title="PDF Preview"
                  className="w-full h-full border-0"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt={currentAttachmentName || 'Attachment'}
                  className="max-w-full max-h-full object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
