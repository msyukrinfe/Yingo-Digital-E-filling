import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { buildAnnotatedPdfBytes, inspectOriginalPdf } from '../../src/services/pdfExport.service';
import type { PdfAnnotation } from '../../src/types/endorsement';

async function createSampleTwoPagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  const page1 = doc.addPage([595, 842]);
  page1.drawText('Official Document Page 1', { x: 50, y: 760, size: 14, font });

  const page2 = doc.addPage([595, 842]);
  page2.setRotation(degrees(90));
  page2.drawText('Official Rotated Page 2', { x: 50, y: 400, size: 14, font });

  return doc.save();
}

describe('PDF Endorsement Export & Signature Detection', () => {
  it('inspects unsigned PDF cleanly and detects /Sig markers when present', async () => {
    const unsignedBytes = await createSampleTwoPagePdf();
    const res = await inspectOriginalPdf(unsignedBytes);
    expect(res.pageCount).toBe(2);
    expect(res.hasDigitalSignature).toBe(false);

    const sigMarker = new TextEncoder().encode('\n% /FT /Sig /ByteRange [0 10 20 30] /Contents <00>\n');
    const combined = new Uint8Array(unsignedBytes.length + sigMarker.length);
    combined.set(unsignedBytes, 0);
    combined.set(sigMarker, unsignedBytes.length);
    const sigRes = await inspectOriginalPdf(combined);
    expect(sigRes.hasDigitalSignature).toBe(true);
  });

  it('builds a valid multi-page annotated PDF without mutating the original bytes', async () => {
    const originalBytes = await createSampleTwoPagePdf();
    const originalCopy = originalBytes.slice();

    const annotations: PdfAnnotation[] = [
      {
        id: 'pen1',
        type: 'pen',
        pageNumber: 1,
        color: '#1D4ED8',
        strokeWidthRatio: 0.003,
        opacity: 1,
        points: [
          { x: 0.15, y: 0.25, p: 0.4 },
          { x: 0.25, y: 0.27, p: 0.9 },
          { x: 0.35, y: 0.26, p: 0.6 },
        ],
        createdAt: '2026-12-08T00:00:00Z',
      },
      {
        id: 'hi1',
        type: 'highlighter',
        pageNumber: 1,
        color: '#FACC15',
        strokeWidthRatio: 0.02,
        opacity: 0.35,
        points: [
          { x: 0.1, y: 0.15 },
          { x: 0.5, y: 0.15 },
        ],
        createdAt: '2026-12-08T00:00:00Z',
      },
      {
        id: 'arr1',
        type: 'arrow',
        pageNumber: 2,
        color: '#DC2626',
        strokeWidthRatio: 0.004,
        opacity: 1,
        start: { x: 0.2, y: 0.3 },
        end: { x: 0.6, y: 0.5 },
        createdAt: '2026-12-08T00:00:00Z',
      },
      {
        id: 'rect1',
        type: 'rectangle',
        pageNumber: 2,
        color: '#15803D',
        strokeWidthRatio: 0.003,
        opacity: 1,
        start: { x: 0.1, y: 0.1 },
        end: { x: 0.3, y: 0.25 },
        createdAt: '2026-12-08T00:00:00Z',
      },
      {
        id: 'cir1',
        type: 'circle',
        pageNumber: 1,
        color: '#111827',
        strokeWidthRatio: 0.003,
        opacity: 1,
        start: { x: 0.6, y: 0.6 },
        end: { x: 0.8, y: 0.75 },
        createdAt: '2026-12-08T00:00:00Z',
      },
    ];

    const annotatedBytes = await buildAnnotatedPdfBytes(originalBytes, annotations);
    expect(annotatedBytes.byteLength).toBeGreaterThan(originalBytes.byteLength);
    expect(new TextDecoder('ascii').decode(annotatedBytes.subarray(0, 5))).toBe('%PDF-');
    expect(originalBytes).toEqual(originalCopy);

    const reloaded = await PDFDocument.load(annotatedBytes);
    expect(reloaded.getPageCount()).toBe(2);
    expect(reloaded.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
    expect(reloaded.getPage(1).getRotation().angle).toBe(90);
  });
});
