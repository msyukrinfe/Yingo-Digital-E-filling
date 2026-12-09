import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Eraser,
  Eye,
  FileCheck2,
  Hand,
  Highlighter,
  History,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  ShieldAlert,
  Square,
  Trash2,
  Type,
  Underline,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { fetchAuthorizedAttachmentBlob } from '../../services/storage.service';
import { fetchActiveStaffDirectory } from '../../services/auth.service';
import { createNewRequestId } from '../../services/documents.service';
import {
  fetchDocumentEndorsements,
  finalizeDocumentEndorsement,
  loadAnnotationDraftPayload,
  saveEndorsementDraft,
} from '../../services/endorsement.service';
import { buildAnnotatedPdfBytes, inspectOriginalPdf } from '../../services/pdfExport.service';
import { getBangkokNow } from '../../utils/thaiDate';
import {
  OFFICIAL_ANNOTATION_COLORS,
  type AnnotationTool,
  type DocumentEndorsementRecord,
  type PdfAnnotation,
} from '../../types/endorsement';
import type { InboundDocument, PriorityLevel, StaffProfile } from '../../types/saraban';
import { PdfAnnotationCanvas } from './PdfAnnotationCanvas';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfEndorsementWorkspaceProps {
  docItem: InboundDocument;
  actorUid: string;
  actorName: string;
  isDirector: boolean;
  onClose: () => void;
  onFinalized: (message: string) => void;
}

const TOOL_BUTTONS: Array<{
  id: AnnotationTool;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'pen', label: 'ปากกา', icon: PenTool },
  { id: 'highlighter', label: 'ไฮไลต์', icon: Highlighter },
  { id: 'eraser', label: 'ยางลบ', icon: Eraser },
  { id: 'text', label: 'ข้อความ', icon: Type },
  { id: 'underline', label: 'ขีดเส้นใต้', icon: Underline },
  { id: 'line', label: 'เส้นตรง', icon: Minus },
  { id: 'arrow', label: 'ลูกศร', icon: ArrowUpRight },
  { id: 'rectangle', label: 'สี่เหลี่ยม', icon: Square },
  { id: 'circle', label: 'วงกลม', icon: Circle },
  { id: 'select', label: 'เลือก/ย้าย', icon: MousePointer2 },
  { id: 'hand', label: 'เลื่อนดู', icon: Hand },
];

export const PdfEndorsementWorkspace: React.FC<PdfEndorsementWorkspaceProps> = ({
  docItem,
  actorUid,
  actorName,
  isDirector,
  onClose,
  onFinalized,
}) => {
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const pageElementRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const originalBytesRef = useRef<Uint8Array | null>(null);

  // PDF Document state
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pages, setPages] = useState<PDFPageProxy[]>([]);
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [pageBaseSizes, setPageBaseSizes] = useState<
    Record<number, { width: number; height: number }>
  >({});
  const [loadingPdf, setLoadingPdf] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  // Viewport & Zoom
  const [scale, setScale] = useState(1.1);
  const [zoomMode, setZoomMode] = useState<'custom' | 'fit-width' | 'fit-page'>('fit-width');
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 700,
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMobilePanel, setShowMobilePanel] = useState(false);

  // Annotation Tool State
  const [activeTool, setActiveTool] = useState<AnnotationTool>('pen');
  const [penOnlyMode, setPenOnlyMode] = useState(false);
  const [strokeColor, setStrokeColor] = useState<string>(OFFICIAL_ANNOTATION_COLORS[0].hex);
  const [strokeWidthPx, setStrokeWidthPx] = useState(2.5);
  const [opacity, setOpacity] = useState(1);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  // Annotation History (Undo / Redo)
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [history, setHistory] = useState<PdfAnnotation[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);

  // Signature & Endorsement History
  const [hasDigitalSignature, setHasDigitalSignature] = useState(false);
  const [signatureFieldNames, setSignatureFieldNames] = useState<string[]>([]);
  const [digitalSignatureAck, setDigitalSignatureAck] = useState(false);
  const [endorsements, setEndorsements] = useState<DocumentEndorsementRecord[]>([]);
  const [draftRecord, setDraftRecord] = useState<DocumentEndorsementRecord | null>(null);
  const [priorFinalizedRecord, setPriorFinalizedRecord] =
    useState<DocumentEndorsementRecord | null>(null);

  // Director Instruction Panel State
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [actionType, setActionType] = useState<'ACTION_REQUIRED' | 'FOR_INFORMATION'>(
    docItem.actionType || 'ACTION_REQUIRED'
  );
  const [taskTitle, setTaskTitle] = useState(`ดำเนินการ: ${docItem.subject}`.slice(0, 280));
  const [instructionText, setInstructionText] = useState(docItem.directorInstruction || '');
  const [primaryAssigneeUid, setPrimaryAssigneeUid] = useState(docItem.assignedUids?.[0] || '');
  const [coAssigneeUids, setCoAssigneeUids] = useState<string[]>(
    docItem.assignedUids?.slice(1) || []
  );
  const [dueDate, setDueDate] = useState(docItem.dueDate || getBangkokNow().dateStr);
  const [priority, setPriority] = useState<PriorityLevel>(docItem.priority || 'NORMAL');
  const [revisionReason, setRevisionReason] = useState('');

  // Action Status & Preview Modal
  const [savingDraft, setSavingDraft] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string>(() =>
    createNewRequestId('endreq')
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [generatingPreview, setGeneratingPreview] = useState(false);

  const originalAttachmentVersion =
    docItem.fileVersion || (docItem.attachmentId ? 1 : 0) || 1;

  useUnsavedWorkGuard(
    `pdf-endorsement-${docItem.id}`,
    hasUnsavedChanges || savingDraft || finalizing
  );

  // Measure scroll viewport for Fit to Width / Fit to Page
  useEffect(() => {
    const el = scrollViewportRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Recalculate scale when in fit-width or fit-page mode
  useEffect(() => {
    const base = pageBaseSizes[currentPage] || pageBaseSizes[1];
    if (!base) return;
    if (zoomMode === 'fit-width') {
      const target = Math.max(0.45, Math.min(2.5, (viewportSize.width - 40) / base.width));
      setScale(Number(target.toFixed(3)));
    } else if (zoomMode === 'fit-page') {
      const sW = (viewportSize.width - 40) / base.width;
      const sH = (viewportSize.height - 40) / base.height;
      const target = Math.max(0.4, Math.min(2.5, Math.min(sW, sH)));
      setScale(Number(target.toFixed(3)));
    }
  }, [zoomMode, viewportSize, pageBaseSizes, currentPage]);

  // Load PDF bytes, inspect signature, load thumbnails, staff & endorsement history
  useEffect(() => {
    let active = true;
    let loadedDoc: PDFDocumentProxy | null = null;

    const init = async () => {
      if (!docItem.attachmentPath || !docItem.attachmentId) {
        setLoadError('ไม่พบไฟล์ PDF ต้นฉบับในเอกสารนี้');
        setLoadingPdf(false);
        return;
      }
      setLoadingPdf(true);
      setLoadError(null);

      try {
        const [blob, staff, existingEndorsements] = await Promise.all([
          fetchAuthorizedAttachmentBlob(docItem.attachmentPath),
          fetchActiveStaffDirectory().catch(() => [] as StaffProfile[]),
          fetchDocumentEndorsements(docItem.id).catch(() => [] as DocumentEndorsementRecord[]),
        ]);
        if (!active) return;

        setStaffList(staff);
        if (!primaryAssigneeUid && staff.length > 0) {
          setPrimaryAssigneeUid(staff[0].uid);
        }

        const rawBytes = new Uint8Array(await blob.arrayBuffer());
        originalBytesRef.current = rawBytes;

        const inspection = await inspectOriginalPdf(rawBytes);
        if (!active) return;
        setHasDigitalSignature(inspection.hasDigitalSignature);
        setSignatureFieldNames(inspection.signatureFieldNames);

        const task = getDocument({ data: rawBytes.slice() });
        loadedDoc = await task.promise;
        if (!active) {
          await loadedDoc.cleanup();
          return;
        }
        setPdfDoc(loadedDoc);

        const pageList: PDFPageProxy[] = [];
        for (let p = 1; p <= loadedDoc.numPages; p++) {
          const pageProxy = await loadedDoc.getPage(p);
          pageList.push(pageProxy);
        }
        if (!active) return;
        setPages(pageList);

        // Hydrate draft or latest finalized endorsement annotations
        setEndorsements(existingEndorsements);
        const activeDraft = existingEndorsements.find(
          (e) =>
            e.status === 'DRAFT' &&
            e.originalAttachmentId === docItem.attachmentId &&
            e.originalDocumentVersion === originalAttachmentVersion
        );
        const latestFinalized = existingEndorsements.find((e) => e.status === 'FINALIZED') || null;
        setPriorFinalizedRecord(latestFinalized);

        const recordToHydrate = activeDraft || latestFinalized;
        if (activeDraft) {
          setDraftRecord(activeDraft);
        }

        if (recordToHydrate?.draftStoragePath) {
          try {
            const payload = await loadAnnotationDraftPayload(recordToHydrate.draftStoragePath);
            if (active) {
              setAnnotations(payload.annotations);
              setHistory([payload.annotations]);
              setHistoryIndex(0);
              if (recordToHydrate.instructionText) {
                setInstructionText(recordToHydrate.instructionText);
              }
              if (recordToHydrate.actionType) {
                setActionType(recordToHydrate.actionType);
              }
              if (recordToHydrate.assignedUids?.length) {
                setPrimaryAssigneeUid(recordToHydrate.assignedUids[0]);
                setCoAssigneeUids(recordToHydrate.assignedUids.slice(1));
              }
            }
          } catch {
            // Draft JSON missing or inaccessible; start fresh cleanly
          }
        }

        setLoadingPdf(false);

        // Render thumbnails progressively in background
        for (let i = 0; i < pageList.length; i++) {
          if (!active) break;
          const pg = pageList[i];
          const vp = pg.getViewport({ scale: 0.22 });
          const c = document.createElement('canvas');
          c.width = Math.max(40, Math.round(vp.width));
          c.height = Math.max(50, Math.round(vp.height));
          await pg.render({ canvas: c, viewport: vp }).promise;
          if (!active) break;
          const url = c.toDataURL('image/png');
          setThumbnails((prev) => ({ ...prev, [i + 1]: url }));
        }
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์ PDF ได้ กรุณาลองใหม่อีกครั้ง'
          );
          setLoadingPdf(false);
        }
      }
    };

    init();

    return () => {
      active = false;
      if (loadedDoc) {
        loadedDoc.cleanup().catch(() => {});
      }
    };
  }, [docItem.id, docItem.attachmentId, docItem.attachmentPath, originalAttachmentVersion]);

  // Revoke preview URL when closed/unmounted
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Fullscreen state listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const pushHistory = useCallback(
    (nextAnnotations: PdfAnnotation[]) => {
      setAnnotations(nextAnnotations);
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const updated = [...sliced, nextAnnotations].slice(-40);
        setHistoryIndex(updated.length - 1);
        return updated;
      });
      setHasUnsavedChanges(true);
      setPendingRequestId(createNewRequestId('endreq'));
    },
    [historyIndex]
  );

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    setAnnotations(history[nextIdx]);
    setSelectedAnnotationId(null);
    setHasUnsavedChanges(true);
  }, [canUndo, history, historyIndex]);

  const handleRedo = useCallback(() => {
    if (!canRedo) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    setAnnotations(history[nextIdx]);
    setSelectedAnnotationId(null);
    setHasUnsavedChanges(true);
  }, [canRedo, history, historyIndex]);

  // Keyboard shortcuts for Undo / Redo / Delete
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
        e.preventDefault();
        pushHistory(annotations.filter((a) => a.id !== selectedAnnotationId));
        setSelectedAnnotationId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [annotations, handleRedo, handleUndo, pushHistory, selectedAnnotationId]);

  const handleAddAnnotation = useCallback(
    (ann: PdfAnnotation) => {
      pushHistory([...annotations, ann]);
    },
    [annotations, pushHistory]
  );

  const handleUpdateAnnotation = useCallback(
    (updated: PdfAnnotation) => {
      pushHistory(annotations.map((a) => (a.id === updated.id ? updated : a)));
    },
    [annotations, pushHistory]
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      pushHistory(annotations.filter((a) => a.id !== id));
      if (selectedAnnotationId === id) {
        setSelectedAnnotationId(null);
      }
    },
    [annotations, pushHistory, selectedAnnotationId]
  );

  const handleClearAll = () => {
    pushHistory([]);
    setSelectedAnnotationId(null);
    setConfirmClearOpen(false);
  };

  const handlePageMeasured = useCallback(
    (pageNumber: number, width: number, height: number) => {
      setPageBaseSizes((prev) => {
        const existing = prev[pageNumber];
        if (existing && existing.width === width && existing.height === height) {
          return prev;
        }
        return { ...prev, [pageNumber]: { width, height } };
      });
    },
    []
  );

  const jumpToPage = (pageNum: number) => {
    const clamped = Math.max(1, Math.min(pages.length || 1, pageNum));
    setCurrentPage(clamped);
    pageElementRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePanDelta = useCallback((dx: number, dy: number) => {
    const el = scrollViewportRef.current;
    if (!el) return;
    el.scrollLeft -= dx;
    el.scrollTop -= dy;
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && workspaceRef.current?.requestFullscreen) {
        await workspaceRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted in embedded iframes; ignore cleanly
    }
  };

  const nextVersion = useMemo(() => {
    if (draftRecord) return draftRecord.version;
    const maxExisting = endorsements.reduce((max, item) => Math.max(max, item.version || 0), 0);
    return maxExisting + 1;
  }, [draftRecord, endorsements]);

  const annotationCountByPage = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const a of annotations) {
      counts[a.pageNumber] = (counts[a.pageNumber] || 0) + 1;
    }
    return counts;
  }, [annotations]);

  const handleSaveDraft = async () => {
    if (!docItem.attachmentId || !docItem.attachmentPath) return;
    setSavingDraft(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const assigned =
        actionType === 'ACTION_REQUIRED'
          ? Array.from(new Set([primaryAssigneeUid, ...coAssigneeUids].filter(Boolean)))
          : [];
      const saved = await saveEndorsementDraft({
        docItem,
        originalAttachmentId: docItem.attachmentId,
        originalAttachmentPath: docItem.attachmentPath,
        originalDocumentVersion: originalAttachmentVersion,
        annotations,
        pageCount: pages.length || pdfDoc?.numPages || 1,
        actionType,
        instructionText,
        assignedUids: assigned,
        existingDraftRecord: draftRecord,
        nextVersion,
        originalHasDigitalSignature: hasDigitalSignature,
        digitalSignatureAcknowledged: digitalSignatureAck,
        actorUid,
        actorName,
      });
      setDraftRecord(saved);
      setEndorsements((prev) => [saved, ...prev.filter((e) => e.id !== saved.id)]);
      setHasUnsavedChanges(false);
      setActionMessage(`บันทึกฉบับร่าง (v${saved.version}) เรียบร้อยแล้ว`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกฉบับร่างได้');
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePreviewFinalPdf = async () => {
    if (!originalBytesRef.current) return;
    setGeneratingPreview(true);
    setActionError(null);
    try {
      const bytes = await buildAnnotatedPdfBytes(originalBytesRef.current, annotations);
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ไม่สามารถสร้างตัวอย่าง PDF ได้');
    } finally {
      setGeneratingPreview(false);
    }
  };

  const handleFinalize = async () => {
    if (!originalBytesRef.current || !docItem.attachmentId || !docItem.attachmentPath) return;
    setActionError(null);
    setActionMessage(null);

    if (!isDirector) {
      setActionError('เฉพาะผู้อำนวยการเท่านั้นที่สามารถยืนยันการเกษียนหนังสือได้');
      return;
    }
    if (hasDigitalSignature && !digitalSignatureAck) {
      setActionError(
        'กรุณายืนยันรับทราบคำเตือนเรื่องลายมือชื่ออิเล็กทรอนิกส์ในไฟล์ต้นฉบับก่อนบันทึก'
      );
      return;
    }
    if (annotations.length === 0 && !instructionText.trim()) {
      setActionError('กรุณาเขียนลายมือเกษียนบน PDF หรือพิมพ์ข้อความข้อสั่งการอย่างน้อย 1 รายการ');
      return;
    }
    if (actionType === 'ACTION_REQUIRED') {
      if (!primaryAssigneeUid) {
        setActionError('กรุณาเลือกผู้รับผิดชอบหลักสำหรับการมอบหมายงาน');
        return;
      }
      if (!taskTitle.trim()) {
        setActionError('กรุณาระบุหัวข้องาน');
        return;
      }
      if (!dueDate) {
        setActionError('กรุณาระบุกำหนดส่งงาน');
        return;
      }
    }
    if (priorFinalizedRecord && !revisionReason.trim()) {
      setActionError('กรุณาระบุเหตุผลการเกษียนแก้ไขเวอร์ชันใหม่');
      return;
    }

    setFinalizing(true);
    try {
      const annotatedPdfBytes = await buildAnnotatedPdfBytes(
        originalBytesRef.current,
        annotations
      );
      const primaryStaff = staffList.find((s) => s.uid === primaryAssigneeUid);
      const assignedAll = Array.from(
        new Set([primaryAssigneeUid, ...coAssigneeUids].filter(Boolean))
      );

      const res = await finalizeDocumentEndorsement({
        docItem,
        originalAttachmentId: docItem.attachmentId,
        originalAttachmentPath: docItem.attachmentPath,
        originalDocumentVersion: originalAttachmentVersion,
        annotations,
        annotatedPdfBytes,
        pageCount: pages.length || pdfDoc?.numPages || 1,
        actionType,
        instructionText,
        taskTitle,
        primaryAssigneeUid,
        primaryAssigneeName: primaryStaff?.displayName || 'เจ้าหน้าที่',
        assignedUids: assignedAll,
        dueDate,
        priority,
        existingDraftRecord: draftRecord,
        priorFinalizedRecord,
        nextVersion,
        revisionReason: priorFinalizedRecord ? revisionReason : undefined,
        originalHasDigitalSignature: hasDigitalSignature,
        digitalSignatureAcknowledged: digitalSignatureAck,
        requestId: pendingRequestId,
        actorUid,
        actorName,
        isDirector,
      });

      setHasUnsavedChanges(false);
      onFinalized(
        res.deduplicated
          ? 'ระบบได้บันทึกการเกษียน PDF ของคำขอนี้ไว้เรียบร้อยแล้ว'
          : actionType === 'ACTION_REQUIRED'
            ? `ยืนยันเกษียนหนังสือ PDF (${res.annotatedFileName}) และมอบหมายงานเรียบร้อยแล้ว`
            : `ยืนยันเกษียน "เพื่อทราบ" บน PDF (${res.annotatedFileName}) เรียบร้อยแล้ว`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? `${err.message} (ลายมือบนหน้าจอยังคงอยู่ คุณสามารถบันทึกฉบับร่างหรือลองยืนยันใหม่ได้)`
          : 'เกิดข้อผิดพลาดในการบันทึกการเกษียน กรุณากดลองใหม่อีกครั้ง'
      );
    } finally {
      setFinalizing(false);
    }
  };

  const requestClose = () => {
    if (hasUnsavedChanges) {
      setConfirmExitOpen(true);
    } else {
      onClose();
    }
  };

  const toggleCoAssignee = (uid: string) => {
    if (uid === primaryAssigneeUid) return;
    setCoAssigneeUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const renderDirectorPanelContent = () => (
    <div className="flex h-full flex-col overflow-y-auto bg-white text-slate-900">
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">แผงข้อสั่งการผู้อำนวยการ</h3>
            <p className="text-xs text-slate-500">
              เลขรับ {docItem.registerNumber} · เกษียนเวอร์ชัน v{nextVersion}
            </p>
          </div>
          {priorFinalizedRecord && (
            <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-200">
              แก้ไขจาก v{priorFinalizedRecord.version}
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 p-4">
        {/* Legal / Non-PKI Notice */}
        <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-[11px] leading-relaxed text-blue-900">
          การเกษียนลายมือดิจิทัลใช้บันทึกข้อสั่งการภายในระบบสารบรรณ มิใช่การลงลายมือชื่อดิจิทัลเชิงการเข้ารหัส
          (PKI) ระบบจะเก็บรักษาไฟล์ต้นฉบับเดิมไว้แยกต่างหากเสมอ
        </div>

        {/* Original PDF Digital Signature Detection Warning */}
        {hasDigitalSignature && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">ตรวจพบลายเซ็นอิเล็กทรอนิกส์ (/Sig) ในไฟล์ PDF ต้นฉบับ</p>
                <p className="mt-1 text-[11px] text-amber-800">
                  {signatureFieldNames.length > 0
                    ? `ฟิลด์: ${signatureFieldNames.join(', ')} — `
                    : ''}
                  การบันทึกฉบับเกษียนจะสร้างไฟล์ PDF ใหม่แยกต่างหากเพื่อไม่ให้กระทบต้นฉบับเดิม
                </p>
                <label className="mt-2 flex items-start gap-2 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={digitalSignatureAck}
                    onChange={(e) => setDigitalSignatureAck(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-amber-700"
                  />
                  <span>รับทราบและต้องการสร้างสำเนาฉบับเกษียนแยกจากต้นฉบับ</span>
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Revision Reason if revising a finalized endorsement */}
        {priorFinalizedRecord && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              เหตุผลการเกษียนแก้ไขเวอร์ชันใหม่ (v{nextVersion}) *
            </label>
            <input
              type="text"
              value={revisionReason}
              onChange={(e) => setRevisionReason(e.target.value)}
              placeholder="เช่น เพิ่มผู้รับผิดชอบ หรือแก้ไขข้อสั่งการ"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
        )}

        {/* Action Type Selector */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            รูปแบบการพิจารณา
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActionType('ACTION_REQUIRED')}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                actionType === 'ACTION_REQUIRED'
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              สั่งการ / มอบหมายงาน
            </button>
            <button
              type="button"
              onClick={() => setActionType('FOR_INFORMATION')}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                actionType === 'FOR_INFORMATION'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              เพื่อทราบ (ปิดเรื่อง)
            </button>
          </div>
        </div>

        {/* Instruction Text */}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            ข้อความข้อสั่งการ / หมายเหตุ ผอ.
          </label>
          <textarea
            rows={3}
            value={instructionText}
            onChange={(e) => setInstructionText(e.target.value)}
            placeholder={
              actionType === 'FOR_INFORMATION'
                ? 'เช่น ทราบ มอบกลุ่มงานเก็บเป็นหลักฐาน'
                : 'เช่น มอบหมายดำเนินการและรายงานผลภายในกำหนด'
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
          />
        </div>

        {actionType === 'ACTION_REQUIRED' && (
          <>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                หัวข้องานที่จะมอบหมาย *
              </label>
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  กำหนดส่ง *
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  ชั้นความเร็ว
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                >
                  <option value="NORMAL">ปกติ</option>
                  <option value="URGENT">ด่วน</option>
                  <option value="VERY_URGENT">ด่วนมาก</option>
                  <option value="MOST_URGENT">ด่วนที่สุด</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ผู้รับผิดชอบหลัก *
              </label>
              <select
                value={primaryAssigneeUid}
                onChange={(e) => {
                  const uid = e.target.value;
                  setPrimaryAssigneeUid(uid);
                  setCoAssigneeUids((prev) => prev.filter((id) => id !== uid));
                }}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
              >
                <option value="">-- เลือกบุคลากร --</option>
                {staffList.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.displayName} ({s.position})
                  </option>
                ))}
              </select>
            </div>

            {staffList.length > 1 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  ผู้ร่วมดำเนินการเพิ่มเติม (ถ้ามี)
                </label>
                <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {staffList
                    .filter((s) => s.uid !== primaryAssigneeUid)
                    .map((s) => (
                      <label
                        key={s.uid}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={coAssigneeUids.includes(s.uid)}
                          onChange={() => toggleCoAssignee(s.uid)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span className="truncate">{s.displayName}</span>
                      </label>
                    ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* Endorsement Summary & History */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="flex items-center justify-between text-slate-700 font-semibold">
            <span>สรุปการเกษียนปัจจุบัน</span>
            <span>{annotations.length} รายการ</span>
          </div>
          {endorsements.length > 0 && (
            <div className="mt-2 border-t border-slate-200 pt-2 space-y-1">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                <History className="h-3.5 w-3.5" />
                <span>ประวัติเวอร์ชัน ({endorsements.length})</span>
              </div>
              {endorsements.slice(0, 4).map((end) => (
                <div
                  key={end.id}
                  className="flex items-center justify-between text-[11px] text-slate-600"
                >
                  <span>
                    v{end.version} · {end.status}
                  </span>
                  <span>{end.annotationCount} รายการ</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Status Feedback */}
        {actionError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="space-y-1.5">
                <p>{actionError}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={savingDraft}
                    className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50"
                  >
                    <Save className="h-3 w-3" />
                    บันทึกฉบับร่างสำรอง
                  </button>
                  <button
                    type="button"
                    onClick={handleFinalize}
                    disabled={finalizing}
                    className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                  >
                    <RefreshCw className="h-3 w-3" />
                    ลองยืนยันอีกครั้ง
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {actionMessage && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{actionMessage}</span>
          </div>
        )}
      </div>

      {/* Footer Action Buttons */}
      <div className="border-t border-slate-200 bg-slate-50 p-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={savingDraft || finalizing || loadingPdf}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            {savingDraft ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            บันทึกร่าง
          </button>
          <button
            type="button"
            onClick={handlePreviewFinalPdf}
            disabled={generatingPreview || loadingPdf || !originalBytesRef.current}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
          >
            {generatingPreview ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
            ดูตัวอย่าง PDF
          </button>
        </div>

        <button
          type="button"
          onClick={handleFinalize}
          disabled={finalizing || loadingPdf || !isDirector || !originalBytesRef.current}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-800 disabled:opacity-50"
        >
          {finalizing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileCheck2 className="h-4 w-4" />
          )}
          {actionType === 'ACTION_REQUIRED'
            ? 'ยืนยันการเกษียน PDF และมอบหมายงาน'
            : 'ยืนยันการเกษียน PDF (เพื่อทราบ)'}
        </button>
      </div>
    </div>
  );

  return (
    <div
      ref={workspaceRef}
      className="fixed inset-0 z-50 flex flex-col bg-slate-900 text-slate-100 h-[100dvh] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 bg-slate-950 px-3 py-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={requestClose}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">ปิด</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded bg-blue-600/20 px-1.5 py-0.5 text-[11px] font-semibold text-blue-300 border border-blue-500/30">
                {docItem.registerNumber}
              </span>
              <span className="truncate text-xs sm:text-sm font-semibold text-white max-w-[240px] sm:max-w-md">
                {docItem.subject}
              </span>
              {hasUnsavedChanges && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                  ยังไม่บันทึก
                </span>
              )}
            </div>
            <p className="hidden sm:block truncate text-[11px] text-slate-400">
              ต้นฉบับ: {docItem.attachmentName} (เวอร์ชันไฟล์ {originalAttachmentVersion})
            </p>
          </div>
        </div>

        {/* Center Navigation & Zoom */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center rounded-lg border border-slate-700 bg-slate-900 px-1 py-0.5 text-xs">
            <button
              type="button"
              onClick={() => jumpToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              className="p-1 text-slate-300 hover:text-white disabled:opacity-40"
              title="หน้าก่อนหน้า"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-medium tabular-nums">
              {currentPage} / {pages.length || 1}
            </span>
            <button
              type="button"
              onClick={() => jumpToPage(currentPage + 1)}
              disabled={currentPage >= (pages.length || 1)}
              className="p-1 text-slate-300 hover:text-white disabled:opacity-40"
              title="หน้าถัดไป"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center rounded-lg border border-slate-700 bg-slate-900 px-1 py-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setZoomMode('custom');
                setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))));
              }}
              className="p-1 text-slate-300 hover:text-white"
              title="ย่อ (Zoom Out)"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="px-1.5 min-w-[44px] text-center tabular-nums">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                setZoomMode('custom');
                setScale((s) => Math.min(3, Number((s + 0.15).toFixed(2))));
              }}
              className="p-1 text-slate-300 hover:text-white"
              title="ขยาย (Zoom In)"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoomMode('fit-width')}
              className={`ml-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                zoomMode === 'fit-width'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              พอดีกว้าง
            </button>
            <button
              type="button"
              onClick={() => setZoomMode('fit-page')}
              className={`ml-0.5 rounded px-2 py-0.5 text-[11px] font-medium ${
                zoomMode === 'fit-page'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              พอดีหน้า
            </button>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPenOnlyMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              penOnlyMode
                ? 'border-emerald-500 bg-emerald-600/20 text-emerald-300'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
            title="เมื่อเปิด: นิ้วมือใช้เลื่อนหน้าเอกสาร ส่วนปากกาสไตลัส (Apple Pencil / S Pen / Stylus) ใช้เขียน"
          >
            <PenTool className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {penOnlyMode ? 'เฉพาะปากกา: เปิด' : 'เฉพาะปากกา: ปิด'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            title="โหมดเต็มจอ"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowMobilePanel((v) => !v)}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            {showMobilePanel ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
            <span>สั่งการ/ยืนยัน</span>
          </button>
        </div>
      </header>

      {/* Annotation Toolbar */}
      <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-700 bg-slate-800/95 px-3 py-2">
        {/* 11 Drawing & Navigation Tools */}
        <div className="flex items-center gap-1 shrink-0">
          {TOOL_BUTTONS.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id)}
                title={tool.label}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">{tool.label}</span>
              </button>
            );
          })}
        </div>

        <div className="h-5 w-px bg-slate-700 shrink-0" />

        {/* Undo / Redo / Clear Draft (Tools 12, 13, 14) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            title="เลิกทำ (Undo)"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            title="ทำซ้ำ (Redo)"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            disabled={annotations.length === 0}
            title="ล้างลายมือฉบับร่างทั้งหมด"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-red-300 hover:bg-red-900/40 disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">ล้างร่าง</span>
          </button>
        </div>

        <div className="h-5 w-px bg-slate-700 shrink-0" />

        {/* Official Color Picker */}
        <div className="flex items-center gap-1.5 shrink-0">
          {OFFICIAL_ANNOTATION_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setStrokeColor(c.hex);
                if (c.id === 'amber' && activeTool !== 'highlighter') {
                  setActiveTool('highlighter');
                  setOpacity(0.35);
                } else if (c.id !== 'amber' && activeTool === 'highlighter') {
                  setOpacity(0.35);
                } else if (c.id !== 'amber' && opacity < 0.5) {
                  setOpacity(1);
                }
              }}
              title={c.label}
              className={`h-6 w-6 rounded-full border-2 transition ${
                strokeColor.toLowerCase() === c.hex.toLowerCase()
                  ? 'border-white scale-110 ring-2 ring-blue-400'
                  : 'border-slate-600'
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
          <label className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-slate-500 bg-slate-700 text-[10px] text-white" title="เลือกสีเพิ่มเติม">
            <Plus className="h-3 w-3" />
            <input
              type="color"
              value={strokeColor}
              onChange={(e) => setStrokeColor(e.target.value)}
              className="sr-only"
            />
          </label>
        </div>

        <div className="h-5 w-px bg-slate-700 shrink-0" />

        {/* Stroke Width & Opacity */}
        <div className="flex items-center gap-3 text-xs text-slate-300 shrink-0">
          <label className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400">ขนาดเส้น</span>
            <input
              type="range"
              min={1}
              max={10}
              step={0.5}
              value={strokeWidthPx}
              onChange={(e) => setStrokeWidthPx(Number(e.target.value))}
              className="w-16 accent-blue-500"
            />
            <span className="w-6 text-[11px] tabular-nums">{strokeWidthPx}</span>
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400">ความทึบ</span>
            <input
              type="range"
              min={15}
              max={100}
              step={5}
              value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)}
              className="w-16 accent-blue-500"
            />
            <span className="w-8 text-[11px] tabular-nums">{Math.round(opacity * 100)}%</span>
          </label>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Left Page Thumbnails Rail */}
        <aside className="hidden lg:flex w-36 shrink-0 flex-col overflow-y-auto border-r border-slate-700 bg-slate-900 p-2 space-y-2.5">
          <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            สารบัญหน้า ({pages.length})
          </div>
          {pages.map((_, idx) => {
            const pNum = idx + 1;
            const count = annotationCountByPage[pNum] || 0;
            return (
              <button
                key={pNum}
                type="button"
                onClick={() => jumpToPage(pNum)}
                className={`group relative flex flex-col items-center rounded-lg border p-1.5 transition ${
                  currentPage === pNum
                    ? 'border-blue-500 bg-blue-600/15'
                    : 'border-slate-700 bg-slate-800/70 hover:border-slate-500'
                }`}
              >
                {thumbnails[pNum] ? (
                  <img
                    src={thumbnails[pNum]}
                    alt={`Page ${pNum}`}
                    className="w-full rounded bg-white object-contain"
                  />
                ) : (
                  <div className="flex h-28 w-full items-center justify-center rounded bg-slate-800 text-xs text-slate-500">
                    {pNum}
                  </div>
                )}
                <div className="mt-1 flex w-full items-center justify-between px-0.5 text-[11px]">
                  <span className="font-medium text-slate-300">หน้า {pNum}</span>
                  {count > 0 && (
                    <span className="rounded bg-blue-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                      {count}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </aside>

        {/* Center PDF Viewer + Pointer Events Canvas */}
        <main
          ref={scrollViewportRef}
          className="flex-1 overflow-auto bg-slate-800/90 p-3 sm:p-6"
          onScroll={(e) => {
            const containerTop = e.currentTarget.scrollTop;
            let closest = 1;
            let bestDist = Infinity;
            for (const [key, el] of Object.entries(pageElementRefs.current)) {
              if (!el) continue;
              const dist = Math.abs(el.offsetTop - containerTop - 40);
              if (dist < bestDist) {
                bestDist = dist;
                closest = Number(key);
              }
            }
            if (closest !== currentPage) {
              setCurrentPage(closest);
            }
          }}
        >
          {loadingPdf ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-300">
              <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
              <p className="text-sm font-medium">กำลังเปิดไฟล์ PDF ต้นฉบับสำหรับเกษียนหนังสือ...</p>
            </div>
          ) : loadError ? (
            <div className="mx-auto max-w-md rounded-xl border border-red-500/40 bg-red-950/50 p-6 text-center text-red-100">
              <AlertTriangle className="mx-auto mb-2 h-8 w-8 text-red-400" />
              <p className="text-sm font-semibold">{loadError}</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 rounded-lg bg-slate-800 px-4 py-2 text-xs font-medium text-white hover:bg-slate-700"
              >
                กลับหน้ารายการหนังสือรับ
              </button>
            </div>
          ) : (
            <div className="space-y-6 pb-16">
              {pages.map((page, idx) => {
                const pNum = idx + 1;
                const pageAnnotations = annotations.filter((a) => a.pageNumber === pNum);
                return (
                  <div
                    key={pNum}
                    ref={(el) => {
                      pageElementRefs.current[pNum] = el;
                    }}
                  >
                    <PdfAnnotationCanvas
                      page={page}
                      pageNumber={pNum}
                      scale={scale}
                      activeTool={activeTool}
                      penOnlyMode={penOnlyMode}
                      strokeColor={strokeColor}
                      strokeWidthPx={strokeWidthPx}
                      opacity={opacity}
                      annotations={pageAnnotations}
                      selectedAnnotationId={selectedAnnotationId}
                      onSelectAnnotation={setSelectedAnnotationId}
                      onAddAnnotation={handleAddAnnotation}
                      onUpdateAnnotation={handleUpdateAnnotation}
                      onDeleteAnnotation={handleDeleteAnnotation}
                      onPanDelta={handlePanDelta}
                      onPageMeasured={handlePageMeasured}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </main>

        {/* Desktop / Landscape Tablet Right Panel */}
        <aside className="hidden lg:block w-96 shrink-0 border-l border-slate-700">
          {renderDirectorPanelContent()}
        </aside>

        {/* Portrait Tablet / Mobile Slide-over Drawer */}
        {showMobilePanel && (
          <div className="lg:hidden fixed inset-0 z-40 flex justify-end bg-slate-950/60 backdrop-blur-xs">
            <div className="relative h-full w-full max-w-sm shadow-2xl">
              <button
                type="button"
                onClick={() => setShowMobilePanel(false)}
                className="absolute top-3 right-3 z-10 rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
              {renderDirectorPanelContent()}
            </div>
          </div>
        )}
      </div>

      {/* Preview Final Annotated PDF Modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-6">
          <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white text-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  ตัวอย่างไฟล์ PDF ฉบับเกษียนแล้ว (ก่อนบันทึกจริง)
                </h4>
                <p className="text-xs text-slate-500">
                  ตรวจสอบตำแหน่งลายมือ ข้อสั่งการ และความคมชัดก่อนกดยืนยันการเกษียน
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                ปิดตัวอย่าง
              </button>
            </div>
            <iframe
              title="Preview Final Annotated PDF"
              src={previewUrl}
              className="flex-1 w-full bg-slate-100"
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="ล้างลายมือฉบับร่างทั้งหมด?"
        description="การดำเนินการนี้จะลบลายเส้น ข้อความ และเครื่องหมายทั้งหมดในฉบับร่างปัจจุบัน (ไม่กระทบไฟล์ PDF ต้นฉบับ)"
        confirmLabel="ล้างทั้งหมด"
        danger
        onConfirm={handleClearAll}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <ConfirmDialog
        open={confirmExitOpen}
        title="มีลายมือที่ยังไม่ได้บันทึก"
        description="คุณมีลายมือเกษียนที่ยังไม่ได้บันทึกฉบับร่างหรือยืนยัน หากปิดหน้าต่างนี้การแก้ไขล่าสุดจะหายไป"
        confirmLabel="ปิดโดยไม่บันทึก"
        danger
        onConfirm={() => {
          setConfirmExitOpen(false);
          onClose();
        }}
        onCancel={() => setConfirmExitOpen(false)}
      />
    </div>
  );
};
