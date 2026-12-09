import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFPageProxy } from 'pdfjs-dist';
import { Trash2, Check, X } from 'lucide-react';
import type {
  AnnotationTool,
  FreehandAnnotation,
  NormalizedPoint,
  PdfAnnotation,
  ShapeAnnotation,
  TextBoxAnnotation,
} from '../../types/endorsement';
import {
  clamp01,
  computeArrowHeadWings,
  getAnnotationBounds,
  hitTestAnnotation,
  moveAnnotationByDelta,
} from '../../utils/pdfCoordinates';

interface PdfAnnotationCanvasProps {
  page: PDFPageProxy;
  pageNumber: number;
  scale: number;
  activeTool: AnnotationTool;
  penOnlyMode: boolean;
  strokeColor: string;
  strokeWidthPx: number;
  opacity: number;
  annotations: PdfAnnotation[];
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (annotation: PdfAnnotation) => void;
  onUpdateAnnotation: (annotation: PdfAnnotation) => void;
  onDeleteAnnotation: (id: string) => void;
  onPanDelta?: (dx: number, dy: number) => void;
  onPageMeasured?: (pageNumber: number, widthAtScale1: number, heightAtScale1: number) => void;
}

interface PendingTextDraft {
  normX: number;
  normY: number;
  editingId?: string;
  text: string;
  width: number;
  height: number;
}

function drawSingleAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: PdfAnnotation,
  width: number,
  height: number,
  isSelected: boolean
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, ann.opacity));
  ctx.strokeStyle = ann.color;
  ctx.fillStyle = ann.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const basePx = Math.max(1, ann.strokeWidthRatio * width);

  if (ann.type === 'pen' || ann.type === 'highlighter') {
    const pts = ann.points;
    if (pts.length === 0) {
      ctx.restore();
      return;
    }
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x * width, pts[0].y * height, basePx / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (ann.type === 'highlighter' || !pts.some((p) => typeof p.p === 'number')) {
      ctx.lineWidth = basePx;
      ctx.beginPath();
      ctx.moveTo(pts[0].x * width, pts[0].y * height);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = ((pts[i].x + pts[i + 1].x) / 2) * width;
        const midY = ((pts[i].y + pts[i + 1].y) / 2) * height;
        ctx.quadraticCurveTo(pts[i].x * width, pts[i].y * height, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * width, last.y * height);
      ctx.stroke();
    } else {
      // Pressure-sensitive variable width segments for Apple Pencil / S Pen / Stylus
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const pressure = typeof curr.p === 'number' ? 0.55 + 0.7 * Math.max(0.1, Math.min(1, curr.p)) : 1;
        ctx.lineWidth = Math.max(1, basePx * pressure);
        ctx.beginPath();
        ctx.moveTo(prev.x * width, prev.y * height);
        ctx.lineTo(curr.x * width, curr.y * height);
        ctx.stroke();
      }
    }
  } else if (ann.type === 'underline' || ann.type === 'line' || ann.type === 'arrow') {
    const sx = ann.start.x * width;
    const sy = ann.start.y * height;
    const ex = ann.end.x * width;
    const ey = (ann.type === 'underline' ? ann.start.y : ann.end.y) * height;
    ctx.lineWidth = basePx;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    if (ann.type === 'arrow') {
      const headLen = Math.max(10, basePx * 4.5);
      const wings = computeArrowHeadWings({ x: sx, y: sy }, { x: ex, y: ey }, headLen);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(wings.left.x, wings.left.y);
      ctx.moveTo(ex, ey);
      ctx.lineTo(wings.right.x, wings.right.y);
      ctx.stroke();
    }
  } else if (ann.type === 'rectangle') {
    const x = Math.min(ann.start.x, ann.end.x) * width;
    const y = Math.min(ann.start.y, ann.end.y) * height;
    const w = Math.abs(ann.end.x - ann.start.x) * width;
    const h = Math.abs(ann.end.y - ann.start.y) * height;
    ctx.lineWidth = basePx;
    ctx.strokeRect(x, y, w, h);
  } else if (ann.type === 'circle') {
    const minX = Math.min(ann.start.x, ann.end.x) * width;
    const maxX = Math.max(ann.start.x, ann.end.x) * width;
    const minY = Math.min(ann.start.y, ann.end.y) * height;
    const maxY = Math.max(ann.start.y, ann.end.y) * height;
    ctx.lineWidth = basePx;
    ctx.beginPath();
    ctx.ellipse(
      (minX + maxX) / 2,
      (minY + maxY) / 2,
      Math.max(1, (maxX - minX) / 2),
      Math.max(1, (maxY - minY) / 2),
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  } else if (ann.type === 'text') {
    const bx = ann.x * width;
    const by = ann.y * height;
    const bw = ann.width * width;
    const bh = ann.height * height;
    if (ann.backgroundColor) {
      ctx.fillStyle = ann.backgroundColor;
      ctx.fillRect(bx, by, bw, bh);
    }
    const fontPx = Math.max(11, Math.round(ann.fontSizeRatio * height));
    ctx.font = `600 ${fontPx}px "Sarabun", "Noto Sans Thai", sans-serif`;
    ctx.fillStyle = ann.color;
    ctx.textBaseline = 'top';
    const lineHeight = Math.round(fontPx * 1.38);
    const padX = 4;
    const padY = 3;
    const paragraphs = ann.text.split(/\r?\n/);
    let cursorY = by + padY;
    for (const para of paragraphs) {
      if (!para) {
        cursorY += lineHeight;
        continue;
      }
      const chars = Array.from(para);
      let line = '';
      for (const ch of chars) {
        const candidate = line + ch;
        if (ctx.measureText(candidate).width <= Math.max(20, bw - padX * 2) || !line) {
          line = candidate;
        } else {
          ctx.fillText(line, bx + padX, cursorY);
          cursorY += lineHeight;
          line = ch;
        }
      }
      if (line) {
        ctx.fillText(line, bx + padX, cursorY);
        cursorY += lineHeight;
      }
    }
  }

  if (isSelected) {
    const bounds = getAnnotationBounds(ann);
    const pad = 6;
    const rx = bounds.minX * width - pad;
    const ry = bounds.minY * height - pad;
    const rw = (bounds.maxX - bounds.minX) * width + pad * 2;
    const rh = (bounds.maxY - bounds.minY) * height + pad * 2;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(rx, ry, Math.max(16, rw), Math.max(16, rh));
  }

  ctx.restore();
}

export const PdfAnnotationCanvas: React.FC<PdfAnnotationCanvasProps> = ({
  page,
  pageNumber,
  scale,
  activeTool,
  penOnlyMode,
  strokeColor,
  strokeWidthPx,
  opacity,
  annotations,
  selectedAnnotationId,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onPanDelta,
  onPageMeasured,
}) => {
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cssSize, setCssSize] = useState<{ width: number; height: number }>({
    width: 600,
    height: 848,
  });
  const [pendingText, setPendingText] = useState<PendingTextDraft | null>(null);

  const activeDraftRef = useRef<PdfAnnotation | null>(null);
  const pointerStateRef = useRef<{
    pointerId: number | null;
    mode: 'draw' | 'erase' | 'move' | 'pan' | null;
    lastNorm: NormalizedPoint | null;
    lastClient: { x: number; y: number } | null;
    movedAnn: PdfAnnotation | null;
    erasedIds: Set<string>;
  }>({
    pointerId: null,
    mode: null,
    lastNorm: null,
    lastClient: null,
    movedAnn: null,
    erasedIds: new Set(),
  });

  // Render PDF page onto Layer 1 (pdfCanvasRef)
  useEffect(() => {
    let cancelled = false;
    const baseViewport = page.getViewport({ scale: 1 });
    onPageMeasured?.(pageNumber, baseViewport.width, baseViewport.height);

    const viewport = page.getViewport({ scale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.round(viewport.width);
    const height = Math.round(viewport.height);
    setCssSize({ width, height });

    const canvas = pdfCanvasRef.current;
    if (!canvas) return;

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const renderTask = page.render({
      canvas,
      viewport,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
    });

    renderTask.promise.catch(() => {
      // Ignore canceled render tasks when zooming rapidly
    });

    return () => {
      cancelled = true;
      try {
        renderTask.cancel();
      } catch {
        // Ignore
      }
      void cancelled;
    };
  }, [page, pageNumber, scale, onPageMeasured]);

  // Redraw Layer 2 (annotations + active live stroke)
  const redrawOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(cssSize.width * dpr);
    const targetH = Math.round(cssSize.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize.width, cssSize.height);

    const moved = pointerStateRef.current.movedAnn;
    for (const ann of annotations) {
      const rendered = moved && moved.id === ann.id ? moved : ann;
      drawSingleAnnotation(
        ctx,
        rendered,
        cssSize.width,
        cssSize.height,
        rendered.id === selectedAnnotationId
      );
    }

    if (activeDraftRef.current) {
      drawSingleAnnotation(
        ctx,
        activeDraftRef.current,
        cssSize.width,
        cssSize.height,
        false
      );
    }
  }, [annotations, cssSize.height, cssSize.width, selectedAnnotationId]);

  useEffect(() => {
    redrawOverlay();
  }, [redrawOverlay]);

  const toNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): NormalizedPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
    const y = clamp01((e.clientY - rect.top) / Math.max(1, rect.height));
    const p =
      e.pointerType === 'pen' && e.pressure > 0
        ? Math.max(0.15, Math.min(1, e.pressure))
        : undefined;
    return p !== undefined ? { x, y, p } : { x, y };
  };

  const commitTextBox = () => {
    if (!pendingText) return;
    const trimmed = pendingText.text.trim();
    if (!trimmed) {
      setPendingText(null);
      return;
    }

    if (pendingText.editingId) {
      const existing = annotations.find((a) => a.id === pendingText.editingId);
      if (existing && existing.type === 'text') {
        onUpdateAnnotation({
          ...existing,
          text: trimmed,
        });
      }
    } else {
      const newBox: TextBoxAnnotation = {
        id: `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'text',
        pageNumber,
        color: strokeColor,
        strokeWidthRatio: strokeWidthPx / Math.max(1, cssSize.width),
        opacity,
        x: clamp01(Math.min(0.85, pendingText.normX)),
        y: clamp01(Math.min(0.9, pendingText.normY)),
        width: pendingText.width,
        height: pendingText.height,
        text: trimmed,
        fontSizeRatio: Math.max(0.015, Math.min(0.032, (16 + strokeWidthPx) / 900)),
        backgroundColor: 'rgba(255, 255, 255, 0.88)',
        createdAt: new Date().toISOString(),
      };
      onAddAnnotation(newBox);
      onSelectAnnotation(newBox.id);
    }
    setPendingText(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Pen-Only mode: ignore touch fingers so touch scrolls natively
    if (penOnlyMode && e.pointerType === 'touch') {
      return;
    }
    // Only primary mouse button for mouse pointers
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }

    if (activeTool === 'hand') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pointerStateRef.current = {
        pointerId: e.pointerId,
        mode: 'pan',
        lastNorm: null,
        lastClient: { x: e.clientX, y: e.clientY },
        movedAnn: null,
        erasedIds: new Set(),
      };
      return;
    }

    e.preventDefault();
    const pt = toNormalizedPoint(e);

    if (activeTool === 'text') {
      // Check if clicking an existing text annotation to edit
      const hitText = [...annotations]
        .reverse()
        .find((a) => a.type === 'text' && hitTestAnnotation(a, pt.x, pt.y));
      if (hitText && hitText.type === 'text') {
        setPendingText({
          normX: hitText.x,
          normY: hitText.y,
          editingId: hitText.id,
          text: hitText.text,
          width: hitText.width,
          height: hitText.height,
        });
      } else {
        setPendingText({
          normX: Math.min(0.68, pt.x),
          normY: Math.min(0.84, pt.y),
          text: '',
          width: 0.3,
          height: 0.1,
        });
      }
      return;
    }

    if (activeTool === 'select') {
      const hit = [...annotations].reverse().find((a) => hitTestAnnotation(a, pt.x, pt.y));
      if (hit) {
        onSelectAnnotation(hit.id);
        e.currentTarget.setPointerCapture(e.pointerId);
        pointerStateRef.current = {
          pointerId: e.pointerId,
          mode: 'move',
          lastNorm: pt,
          lastClient: null,
          movedAnn: hit,
          erasedIds: new Set(),
        };
      } else {
        onSelectAnnotation(null);
      }
      return;
    }

    if (activeTool === 'eraser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const erased = new Set<string>();
      for (const ann of annotations) {
        if (hitTestAnnotation(ann, pt.x, pt.y, 0.022)) {
          erased.add(ann.id);
          onDeleteAnnotation(ann.id);
        }
      }
      pointerStateRef.current = {
        pointerId: e.pointerId,
        mode: 'erase',
        lastNorm: pt,
        lastClient: null,
        movedAnn: null,
        erasedIds: erased,
      };
      return;
    }

    // Drawing tools: pen, highlighter, underline, line, arrow, rectangle, circle
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelectAnnotation(null);
    const id = `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const widthRatio =
      (activeTool === 'highlighter' ? Math.max(12, strokeWidthPx * 4.5) : strokeWidthPx) /
      Math.max(1, cssSize.width);
    const effectiveOpacity = activeTool === 'highlighter' ? Math.min(0.45, opacity) : opacity;

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      const draft: FreehandAnnotation = {
        id,
        type: activeTool,
        pageNumber,
        color: strokeColor,
        strokeWidthRatio: widthRatio,
        opacity: effectiveOpacity,
        points: [pt],
        createdAt: new Date().toISOString(),
      };
      activeDraftRef.current = draft;
    } else {
      const draft: ShapeAnnotation = {
        id,
        type: activeTool,
        pageNumber,
        color: strokeColor,
        strokeWidthRatio: widthRatio,
        opacity: effectiveOpacity,
        start: pt,
        end: pt,
        createdAt: new Date().toISOString(),
      };
      activeDraftRef.current = draft;
    }

    pointerStateRef.current = {
      pointerId: e.pointerId,
      mode: 'draw',
      lastNorm: pt,
      lastClient: null,
      movedAnn: null,
      erasedIds: new Set(),
    };
    redrawOverlay();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const state = pointerStateRef.current;
    if (state.pointerId !== e.pointerId || !state.mode) return;

    if (state.mode === 'pan' && state.lastClient) {
      e.preventDefault();
      const dx = e.clientX - state.lastClient.x;
      const dy = e.clientY - state.lastClient.y;
      state.lastClient = { x: e.clientX, y: e.clientY };
      onPanDelta?.(dx, dy);
      return;
    }

    e.preventDefault();
    const pt = toNormalizedPoint(e);

    if (state.mode === 'erase') {
      for (const ann of annotations) {
        if (!state.erasedIds.has(ann.id) && hitTestAnnotation(ann, pt.x, pt.y, 0.022)) {
          state.erasedIds.add(ann.id);
          onDeleteAnnotation(ann.id);
        }
      }
      return;
    }

    if (state.mode === 'move' && state.movedAnn && state.lastNorm) {
      const dx = pt.x - state.lastNorm.x;
      const dy = pt.y - state.lastNorm.y;
      state.lastNorm = pt;
      state.movedAnn = moveAnnotationByDelta(state.movedAnn, dx, dy);
      redrawOverlay();
      return;
    }

    if (state.mode === 'draw' && activeDraftRef.current) {
      const draft = activeDraftRef.current;
      if (draft.type === 'pen' || draft.type === 'highlighter') {
        const prev = draft.points[draft.points.length - 1];
        const dist = prev ? Math.hypot(pt.x - prev.x, pt.y - prev.y) : 1;
        // Downsample micro-jitter while keeping smooth stylus precision
        if (dist >= 0.0015) {
          draft.points.push(pt);
        }
      } else if (draft.type !== 'text') {
        (draft as ShapeAnnotation).end = pt;
      }
      redrawOverlay();
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const state = pointerStateRef.current;
    if (state.pointerId !== e.pointerId || !state.mode) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (state.mode === 'draw' && activeDraftRef.current) {
      const committed = activeDraftRef.current;
      activeDraftRef.current = null;
      if (
        committed.type === 'pen' ||
        committed.type === 'highlighter' ||
        committed.type === 'text'
      ) {
        onAddAnnotation(committed);
      } else {
        const shape = committed as ShapeAnnotation;
        if (Math.hypot(shape.end.x - shape.start.x, shape.end.y - shape.start.y) >= 0.004) {
          onAddAnnotation(shape);
        }
      }
    } else if (state.mode === 'move' && state.movedAnn) {
      const moved = state.movedAnn;
      state.movedAnn = null;
      onUpdateAnnotation(moved);
    }

    pointerStateRef.current = {
      pointerId: null,
      mode: null,
      lastNorm: null,
      lastClient: null,
      movedAnn: null,
      erasedIds: new Set(),
    };
    redrawOverlay();
  };

  const selectedAnnotation = annotations.find((a) => a.id === selectedAnnotationId) || null;
  const selectedBounds = selectedAnnotation ? getAnnotationBounds(selectedAnnotation) : null;

  const cursorClass =
    activeTool === 'hand'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'select'
        ? 'cursor-move'
        : activeTool === 'text'
          ? 'cursor-text'
          : activeTool === 'eraser'
            ? 'cursor-cell'
            : 'cursor-crosshair';

  return (
    <div
      className="relative mx-auto bg-white shadow-xl ring-1 ring-slate-900/10 select-none"
      style={{ width: `${cssSize.width}px`, height: `${cssSize.height}px` }}
    >
      {/* Layer 1: Original PDF Render Layer */}
      <canvas
        ref={pdfCanvasRef}
        className="block pointer-events-none"
        style={{ width: `${cssSize.width}px`, height: `${cssSize.height}px` }}
      />

      {/* Layer 2: Digital Handwritten Annotation Overlay Layer */}
      <canvas
        ref={overlayCanvasRef}
        onPointerDown={(e) => {
          if (penOnlyMode && e.pointerType === 'pen') {
            e.currentTarget.style.touchAction = 'none';
          }
          handlePointerDown(e);
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => {
          finishPointer(e);
          if (penOnlyMode) {
            e.currentTarget.style.touchAction = 'pan-x pan-y';
          }
        }}
        onPointerCancel={(e) => {
          finishPointer(e);
          if (penOnlyMode) {
            e.currentTarget.style.touchAction = 'pan-x pan-y';
          }
        }}
        className={`absolute inset-0 block ${cursorClass}`}
        style={{
          width: `${cssSize.width}px`,
          height: `${cssSize.height}px`,
          touchAction: activeTool === 'hand' || penOnlyMode ? 'pan-x pan-y' : 'none',
        }}
      />

      {/* Page Watermark Badge */}
      <div className="pointer-events-none absolute top-2 right-2 rounded bg-slate-900/65 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
        หน้า {pageNumber}
      </div>

      {/* Selected annotation quick action */}
      {selectedAnnotation && selectedBounds && (
        <div
          className="absolute z-20 flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-1 shadow-lg"
          style={{
            left: `${Math.max(8, Math.min(cssSize.width - 120, selectedBounds.minX * cssSize.width))}px`,
            top: `${Math.max(8, selectedBounds.minY * cssSize.height - 36)}px`,
          }}
        >
          <span className="text-[11px] font-medium text-slate-600">ลากเพื่อย้าย</span>
          <button
            type="button"
            onClick={() => onDeleteAnnotation(selectedAnnotation.id)}
            className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100"
            title="ลบรายการนี้"
          >
            <Trash2 className="h-3 w-3" />
            ลบ
          </button>
        </div>
      )}

      {/* Inline Thai Unicode Text Box Editor */}
      {pendingText && (
        <div
          className="absolute z-30 rounded-lg border-2 border-blue-600 bg-white/95 p-2 shadow-xl"
          style={{
            left: `${pendingText.normX * cssSize.width}px`,
            top: `${pendingText.normY * cssSize.height}px`,
            width: `${Math.max(220, pendingText.width * cssSize.width)}px`,
          }}
        >
          <textarea
            autoFocus
            rows={3}
            value={pendingText.text}
            onChange={(e) => setPendingText({ ...pendingText, text: e.target.value })}
            placeholder="พิมพ์ข้อความเกษียน / หมายเหตุ (รองรับภาษาไทยสมบูรณ์)..."
            className="w-full resize-y rounded border border-slate-200 bg-white px-2 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none"
            style={{ color: strokeColor }}
          />
          <div className="mt-1.5 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setPendingText(null)}
              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={commitTextBox}
              className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Check className="h-3.5 w-3.5" />
              วางข้อความ
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
