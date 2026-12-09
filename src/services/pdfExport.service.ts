import { PDFDocument, LineCapStyle, degrees, rgb } from 'pdf-lib';
import type {
  FreehandAnnotation,
  PdfAnnotation,
  ShapeAnnotation,
  TextBoxAnnotation,
} from '../types/endorsement';
import {
  computeArrowHeadWings,
  getRotatedPageDimensions,
  normalizeRotationDegrees,
  viewportNormalizedToPdfPoint,
} from '../utils/pdfCoordinates';

export interface PdfInspectionResult {
  pageCount: number;
  hasDigitalSignature: boolean;
  signatureFieldNames: string[];
}

export function hexToPdfRgb(hex: string) {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned.padEnd(6, '1');
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return rgb(r / 255, g / 255, b / 255);
}

/**
 * Inspects a PDF buffer to count pages and detect existing cryptographic/AcroForm signatures (/Sig or /ByteRange).
 */
export async function inspectOriginalPdf(pdfBytes: Uint8Array): Promise<PdfInspectionResult> {
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const pageCount = pdfDoc.getPageCount();
  const signatureFieldNames: string[] = [];

  try {
    const form = pdfDoc.getForm();
    const fields = form.getFields();
    for (const field of fields) {
      const dictStr = field.acroField.dict.toString();
      if (dictStr.includes('/Sig') || dictStr.includes('/Signature')) {
        signatureFieldNames.push(field.getName());
      }
    }
  } catch {
    // Some PDFs lack an AcroForm dictionary or have non-standard structures
  }

  let hasRawSignatureMarker = false;
  try {
    const asciiDecoder = new TextDecoder('latin1');
    const text = asciiDecoder.decode(pdfBytes);
    if (
      /\/FT\s*\/Sig\b/.test(text) ||
      (/\/ByteRange\s*\[/.test(text) && /\/Contents\s*</.test(text))
    ) {
      hasRawSignatureMarker = true;
    }
  } catch {
    // Ignore decode issues
  }

  return {
    pageCount,
    hasDigitalSignature: signatureFieldNames.length > 0 || hasRawSignatureMarker,
    signatureFieldNames,
  };
}

function wrapThaiAndLatinText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  const segmenter =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? new Intl.Segmenter('th', { granularity: 'word' })
      : null;

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const tokens: string[] = segmenter
      ? Array.from(segmenter.segment(para), (s) => s.segment)
      : Array.from(para);

    let current = '';
    for (const token of tokens) {
      const candidate = current + token;
      if (ctx.measureText(candidate).width <= maxWidth || current.length === 0) {
        current = candidate;
      } else {
        lines.push(current);
        current = token.trimStart() || token;
      }
    }
    if (current) {
      lines.push(current);
    }
  }
  return lines;
}

/**
 * Renders a Thai/Unicode TextBox annotation onto a 4x HiDPI transparent PNG buffer
 * using browser text shaping (HarfBuzz) so Thai vowels/tone marks never drift.
 */
async function renderTextBoxToPngBytes(
  annotation: TextBoxAnnotation,
  boxWidthPt: number,
  boxHeightPt: number
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') {
    return null;
  }

  const scale = 4;
  const pxW = Math.max(40, Math.round(boxWidthPt * scale));
  const pxH = Math.max(24, Math.round(boxHeightPt * scale));
  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, pxW, pxH);
  ctx.globalAlpha = Math.max(0.1, Math.min(1, annotation.opacity));

  if (annotation.backgroundColor) {
    ctx.fillStyle = annotation.backgroundColor;
    ctx.fillRect(0, 0, pxW, pxH);
  }

  const fontSizePx = Math.max(20, Math.round((annotation.fontSizeRatio * boxHeightPt) / Math.max(annotation.height, 0.01) * scale));
  ctx.font = `600 ${fontSizePx}px "Sarabun", "Noto Sans Thai", sans-serif`;
  ctx.fillStyle = annotation.color;
  ctx.textBaseline = 'top';

  const padX = Math.round(8 * (scale / 2));
  const padY = Math.round(6 * (scale / 2));
  const maxTextWidth = Math.max(20, pxW - padX * 2);
  const lineHeight = Math.round(fontSizePx * 1.38);
  const lines = wrapThaiAndLatinText(ctx, annotation.text, maxTextWidth);

  let yCursor = padY;
  for (const line of lines) {
    if (yCursor + lineHeight > pxH + lineHeight * 0.5) break;
    ctx.fillText(line, padX, yCursor);
    yCursor += lineHeight;
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Generates a new Annotated PDF binary while preserving 100% of original PDF text/vector layers.
 */
export async function buildAnnotatedPdfBytes(
  originalPdfBytes: Uint8Array,
  annotations: PdfAnnotation[]
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalPdfBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  const pages = pdfDoc.getPages();
  const byPage = new Map<number, PdfAnnotation[]>();
  for (const ann of annotations) {
    const list = byPage.get(ann.pageNumber) ?? [];
    list.push(ann);
    byPage.set(ann.pageNumber, list);
  }

  for (const [pageNum, pageAnnotations] of byPage.entries()) {
    const page = pages[pageNum - 1];
    if (!page) continue;

    const cropBox = page.getCropBox() || page.getMediaBox();
    const rotation = normalizeRotationDegrees(page.getRotation().angle);
    const { displayWidth, displayHeight } = getRotatedPageDimensions(cropBox, rotation);

    for (const ann of pageAnnotations) {
      const color = hexToPdfRgb(ann.color);
      const opacity = Math.max(0.05, Math.min(1, ann.opacity));
      const baseThicknessPt = Math.max(0.75, ann.strokeWidthRatio * displayWidth);

      if (ann.type === 'pen' || ann.type === 'highlighter') {
        const free = ann as FreehandAnnotation;
        if (free.points.length === 0) continue;

        if (free.points.length === 1) {
          const pt = viewportNormalizedToPdfPoint(
            free.points[0].x,
            free.points[0].y,
            cropBox,
            rotation
          );
          page.drawCircle({
            x: pt.x,
            y: pt.y,
            size: baseThicknessPt / 2,
            color,
            opacity,
          });
          continue;
        }

        for (let i = 1; i < free.points.length; i++) {
          const prev = free.points[i - 1];
          const curr = free.points[i];
          const p0 = viewportNormalizedToPdfPoint(prev.x, prev.y, cropBox, rotation);
          const p1 = viewportNormalizedToPdfPoint(curr.x, curr.y, cropBox, rotation);
          const pressure =
            free.type === 'pen' && typeof curr.p === 'number'
              ? 0.55 + 0.7 * Math.max(0.1, Math.min(1, curr.p))
              : 1;
          page.drawLine({
            start: p0,
            end: p1,
            thickness: baseThicknessPt * pressure,
            color,
            opacity,
            lineCap: LineCapStyle.Round,
          });
        }
        continue;
      }

      if (ann.type === 'text') {
        const txt = ann as TextBoxAnnotation;
        if (!txt.text.trim()) continue;
        const boxWidthPt = Math.max(12, txt.width * displayWidth);
        const boxHeightPt = Math.max(10, txt.height * displayHeight);
        const anchor = viewportNormalizedToPdfPoint(
          txt.x,
          txt.y + txt.height,
          cropBox,
          rotation
        );

        const pngBytes = await renderTextBoxToPngBytes(txt, boxWidthPt, boxHeightPt);
        if (pngBytes) {
          const embedded = await pdfDoc.embedPng(pngBytes);
          page.drawImage(embedded, {
            x: anchor.x,
            y: anchor.y,
            width: boxWidthPt,
            height: boxHeightPt,
            rotate: degrees(rotation),
            opacity,
          });
        } else {
          // Non-DOM fallback (e.g. headless Node unit tests)
          const topLeft = viewportNormalizedToPdfPoint(txt.x, txt.y, cropBox, rotation);
          const bottomRight = viewportNormalizedToPdfPoint(
            txt.x + txt.width,
            txt.y + txt.height,
            cropBox,
            rotation
          );
          page.drawRectangle({
            x: Math.min(topLeft.x, bottomRight.x),
            y: Math.min(topLeft.y, bottomRight.y),
            width: Math.max(8, Math.abs(bottomRight.x - topLeft.x)),
            height: Math.max(8, Math.abs(bottomRight.y - topLeft.y)),
            borderColor: color,
            borderWidth: 1,
            opacity,
          });
        }
        continue;
      }

      const shape = ann as ShapeAnnotation;
      if (shape.type === 'underline' || shape.type === 'line' || shape.type === 'arrow') {
        const endNormY = shape.type === 'underline' ? shape.start.y : shape.end.y;
        const pStart = viewportNormalizedToPdfPoint(
          shape.start.x,
          shape.start.y,
          cropBox,
          rotation
        );
        const pEnd = viewportNormalizedToPdfPoint(
          shape.end.x,
          endNormY,
          cropBox,
          rotation
        );
        page.drawLine({
          start: pStart,
          end: pEnd,
          thickness: baseThicknessPt,
          color,
          opacity,
          lineCap: LineCapStyle.Round,
        });

        if (shape.type === 'arrow') {
          const headLenPt = Math.max(8, baseThicknessPt * 4.5);
          const wingsDisp = computeArrowHeadWings(
            { x: shape.start.x * displayWidth, y: shape.start.y * displayHeight },
            { x: shape.end.x * displayWidth, y: endNormY * displayHeight },
            headLenPt
          );
          const pLeft = viewportNormalizedToPdfPoint(
            wingsDisp.left.x / displayWidth,
            wingsDisp.left.y / displayHeight,
            cropBox,
            rotation
          );
          const pRight = viewportNormalizedToPdfPoint(
            wingsDisp.right.x / displayWidth,
            wingsDisp.right.y / displayHeight,
            cropBox,
            rotation
          );
          page.drawLine({
            start: pEnd,
            end: pLeft,
            thickness: baseThicknessPt,
            color,
            opacity,
            lineCap: LineCapStyle.Round,
          });
          page.drawLine({
            start: pEnd,
            end: pRight,
            thickness: baseThicknessPt,
            color,
            opacity,
            lineCap: LineCapStyle.Round,
          });
        }
        continue;
      }

      const minX = Math.min(shape.start.x, shape.end.x);
      const maxX = Math.max(shape.start.x, shape.end.x);
      const minY = Math.min(shape.start.y, shape.end.y);
      const maxY = Math.max(shape.start.y, shape.end.y);

      if (shape.type === 'rectangle') {
        const tl = viewportNormalizedToPdfPoint(minX, minY, cropBox, rotation);
        const tr = viewportNormalizedToPdfPoint(maxX, minY, cropBox, rotation);
        const br = viewportNormalizedToPdfPoint(maxX, maxY, cropBox, rotation);
        const bl = viewportNormalizedToPdfPoint(minX, maxY, cropBox, rotation);
        const segs = [
          [tl, tr],
          [tr, br],
          [br, bl],
          [bl, tl],
        ];
        for (const [s, e] of segs) {
          page.drawLine({
            start: s,
            end: e,
            thickness: baseThicknessPt,
            color,
            opacity,
            lineCap: LineCapStyle.Round,
          });
        }
        continue;
      }

      // Circle / Ellipse via polyline segments mapped through rotated viewport coordinates
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const rx = (maxX - minX) / 2;
      const ry = (maxY - minY) / 2;
      const steps = 48;
      let prevPt = viewportNormalizedToPdfPoint(cx + rx, cy, cropBox, rotation);
      for (let step = 1; step <= steps; step++) {
        const theta = (step / steps) * Math.PI * 2;
        const nextPt = viewportNormalizedToPdfPoint(
          cx + rx * Math.cos(theta),
          cy + ry * Math.sin(theta),
          cropBox,
          rotation
        );
        page.drawLine({
          start: prevPt,
          end: nextPt,
          thickness: baseThicknessPt,
          color,
          opacity,
          lineCap: LineCapStyle.Round,
        });
        prevPt = nextPt;
      }
    }
  }

  return pdfDoc.save();
}
