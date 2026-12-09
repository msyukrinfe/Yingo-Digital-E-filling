import { describe, expect, it } from 'vitest';
import {
  computeArrowHeadWings,
  getRotatedPageDimensions,
  hitTestAnnotation,
  moveAnnotationByDelta,
  pdfPointToViewportNormalized,
  viewportNormalizedToPdfPoint,
} from '../../src/utils/pdfCoordinates';
import type { PdfAnnotation } from '../../src/types/endorsement';

describe('PDF Normalized Coordinate Engine', () => {
  const cropBox = { x: 20, y: 30, width: 600, height: 800 };

  it.each([0, 90, 180, 270] as const)(
    'round-trips viewport normalized <-> PDF points accurately at %i° rotation',
    (rotation) => {
      const sample = { x: 0.25, y: 0.72 };
      const pdfPt = viewportNormalizedToPdfPoint(sample.x, sample.y, cropBox, rotation);
      const back = pdfPointToViewportNormalized(pdfPt.x, pdfPt.y, cropBox, rotation);
      expect(back.x).toBeCloseTo(sample.x, 5);
      expect(back.y).toBeCloseTo(sample.y, 5);
    }
  );

  it('swaps display dimensions on 90° and 270° rotated pages', () => {
    expect(getRotatedPageDimensions(cropBox, 0)).toEqual({ displayWidth: 600, displayHeight: 800 });
    expect(getRotatedPageDimensions(cropBox, 90)).toEqual({ displayWidth: 800, displayHeight: 600 });
    expect(getRotatedPageDimensions(cropBox, 180)).toEqual({ displayWidth: 600, displayHeight: 800 });
    expect(getRotatedPageDimensions(cropBox, 270)).toEqual({ displayWidth: 800, displayHeight: 600 });
  });

  it('computes symmetric arrowhead wings pointing back from tip', () => {
    const wings = computeArrowHeadWings({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
    expect(wings.left.x).toBeLessThan(100);
    expect(wings.right.x).toBeLessThan(100);
    expect(wings.left.y).toBeCloseTo(-wings.right.y, 5);
  });

  it('hit-tests freehand, shape, and text annotations accurately', () => {
    const pen: PdfAnnotation = {
      id: 'p1',
      type: 'pen',
      pageNumber: 1,
      color: '#1D4ED8',
      strokeWidthRatio: 0.003,
      opacity: 1,
      points: [
        { x: 0.1, y: 0.2, p: 0.5 },
        { x: 0.3, y: 0.2, p: 0.8 },
      ],
      createdAt: '2026-12-08T00:00:00Z',
    };
    expect(hitTestAnnotation(pen, 0.2, 0.205)).toBe(true);
    expect(hitTestAnnotation(pen, 0.2, 0.6)).toBe(false);

    const rect: PdfAnnotation = {
      id: 'r1',
      type: 'rectangle',
      pageNumber: 1,
      color: '#DC2626',
      strokeWidthRatio: 0.003,
      opacity: 1,
      start: { x: 0.4, y: 0.4 },
      end: { x: 0.7, y: 0.6 },
      createdAt: '2026-12-08T00:00:00Z',
    };
    expect(hitTestAnnotation(rect, 0.4, 0.5)).toBe(true);
    expect(hitTestAnnotation(rect, 0.55, 0.5)).toBe(false);

    const txt: PdfAnnotation = {
      id: 't1',
      type: 'text',
      pageNumber: 1,
      color: '#111827',
      strokeWidthRatio: 0.003,
      opacity: 1,
      x: 0.2,
      y: 0.3,
      width: 0.25,
      height: 0.1,
      text: 'อนุมัติตามเสนอ',
      fontSizeRatio: 0.02,
      createdAt: '2026-12-08T00:00:00Z',
    };
    expect(hitTestAnnotation(txt, 0.3, 0.35)).toBe(true);
    expect(hitTestAnnotation(txt, 0.8, 0.8)).toBe(false);
  });

  it('clamps moved annotations inside [0, 1] page bounds', () => {
    const box: PdfAnnotation = {
      id: 't2',
      type: 'text',
      pageNumber: 1,
      color: '#1D4ED8',
      strokeWidthRatio: 0.003,
      opacity: 1,
      x: 0.7,
      y: 0.8,
      width: 0.2,
      height: 0.1,
      text: 'ทราบ',
      fontSizeRatio: 0.02,
      createdAt: '2026-12-08T00:00:00Z',
    };
    const moved = moveAnnotationByDelta(box, 0.5, 0.5);
    expect(moved.type).toBe('text');
    if (moved.type === 'text') {
      expect(moved.x + moved.width).toBeCloseTo(1, 5);
      expect(moved.y + moved.height).toBeCloseTo(1, 5);
    }
  });
});
