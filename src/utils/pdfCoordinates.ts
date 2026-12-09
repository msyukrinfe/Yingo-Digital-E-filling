import type {
  FreehandAnnotation,
  NormalizedPoint,
  PdfAnnotation,
  ShapeAnnotation,
  TextBoxAnnotation,
} from '../types/endorsement';

export interface PdfBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPoint {
  x: number;
  y: number;
}

export function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.min(1, Math.max(0, val));
}

export function normalizeRotationDegrees(angle: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(angle) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

export function getRotatedPageDimensions(
  cropBox: PdfBox,
  rotationAngle: number
): { displayWidth: number; displayHeight: number } {
  const rot = normalizeRotationDegrees(rotationAngle);
  if (rot === 90 || rot === 270) {
    return { displayWidth: cropBox.height, displayHeight: cropBox.width };
  }
  return { displayWidth: cropBox.width, displayHeight: cropBox.height };
}

/**
 * Converts normalized viewport coordinates (top-left origin, [0..1])
 * into absolute PDF user-space coordinates (accounting for CropBox + page /Rotate).
 */
export function viewportNormalizedToPdfPoint(
  normX: number,
  normY: number,
  cropBox: PdfBox,
  rotationAngle: number
): PdfPoint {
  const nx = clamp01(normX);
  const ny = clamp01(normY);
  const rot = normalizeRotationDegrees(rotationAngle);
  const { x: x0, y: y0, width: w, height: h } = cropBox;

  switch (rot) {
    case 90:
      return {
        x: x0 + ny * w,
        y: y0 + nx * h,
      };
    case 180:
      return {
        x: x0 + (1 - nx) * w,
        y: y0 + ny * h,
      };
    case 270:
      return {
        x: x0 + (1 - ny) * w,
        y: y0 + (1 - nx) * h,
      };
    case 0:
    default:
      return {
        x: x0 + nx * w,
        y: y0 + (1 - ny) * h,
      };
  }
}

/**
 * Inverse transform: converts PDF user-space point back to normalized [0..1] viewport coordinates.
 */
export function pdfPointToViewportNormalized(
  pdfX: number,
  pdfY: number,
  cropBox: PdfBox,
  rotationAngle: number
): NormalizedPoint {
  const rot = normalizeRotationDegrees(rotationAngle);
  const { x: x0, y: y0, width: w, height: h } = cropBox;
  const rx = w > 0 ? (pdfX - x0) / w : 0;
  const ry = h > 0 ? (pdfY - y0) / h : 0;

  switch (rot) {
    case 90:
      return { x: clamp01(ry), y: clamp01(rx) };
    case 180:
      return { x: clamp01(1 - rx), y: clamp01(ry) };
    case 270:
      return { x: clamp01(1 - ry), y: clamp01(1 - rx) };
    case 0:
    default:
      return { x: clamp01(rx), y: clamp01(1 - ry) };
  }
}

/**
 * Computes two arrowhead wing endpoints in Euclidean space given start -> end.
 */
export function computeArrowHeadWings(
  start: { x: number; y: number },
  end: { x: number; y: number },
  headLength: number
): { left: { x: number; y: number }; right: { x: number; y: number } } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    return { left: { ...end }, right: { ...end } };
  }
  const angle = Math.atan2(dy, dx);
  const wingAngle = Math.PI / 6; // 30 degrees
  const effectiveLen = Math.min(headLength, len * 0.45);
  return {
    left: {
      x: end.x - effectiveLen * Math.cos(angle - wingAngle),
      y: end.y - effectiveLen * Math.sin(angle - wingAngle),
    },
    right: {
      x: end.x - effectiveLen * Math.cos(angle + wingAngle),
      y: end.y - effectiveLen * Math.sin(angle + wingAngle),
    },
  };
}

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-10) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const projX = ax + t * abx;
  const projY = ay + t * aby;
  return Math.hypot(px - projX, py - projY);
}

export function getAnnotationBounds(annotation: PdfAnnotation): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  if (annotation.type === 'text') {
    return {
      minX: annotation.x,
      minY: annotation.y,
      maxX: annotation.x + annotation.width,
      maxY: annotation.y + annotation.height,
    };
  }
  if (annotation.type === 'pen' || annotation.type === 'highlighter') {
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const pt of annotation.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    return { minX, minY, maxX, maxY };
  }
  const shape = annotation as ShapeAnnotation;
  return {
    minX: Math.min(shape.start.x, shape.end.x),
    minY: Math.min(shape.start.y, shape.end.y),
    maxX: Math.max(shape.start.x, shape.end.x),
    maxY: Math.max(shape.start.y, shape.end.y),
  };
}

export function hitTestAnnotation(
  annotation: PdfAnnotation,
  normX: number,
  normY: number,
  tolerance = 0.018
): boolean {
  const hitTol = Math.max(tolerance, annotation.strokeWidthRatio * 1.5);

  if (annotation.type === 'text') {
    return (
      normX >= annotation.x - hitTol * 0.5 &&
      normX <= annotation.x + annotation.width + hitTol * 0.5 &&
      normY >= annotation.y - hitTol * 0.5 &&
      normY <= annotation.y + annotation.height + hitTol * 0.5
    );
  }

  if (annotation.type === 'pen' || annotation.type === 'highlighter') {
    const pts = annotation.points;
    if (pts.length === 0) return false;
    if (pts.length === 1) {
      return Math.hypot(normX - pts[0].x, normY - pts[0].y) <= hitTol;
    }
    for (let i = 1; i < pts.length; i++) {
      const dist = pointToSegmentDistance(
        normX,
        normY,
        pts[i - 1].x,
        pts[i - 1].y,
        pts[i].x,
        pts[i].y
      );
      if (dist <= hitTol) return true;
    }
    return false;
  }

  if (annotation.type === 'line' || annotation.type === 'arrow' || annotation.type === 'underline') {
    const endY = annotation.type === 'underline' ? annotation.start.y : annotation.end.y;
    const dist = pointToSegmentDistance(
      normX,
      normY,
      annotation.start.x,
      annotation.start.y,
      annotation.end.x,
      endY
    );
    return dist <= hitTol;
  }

  const bounds = getAnnotationBounds(annotation);
  if (annotation.type === 'rectangle') {
    const nearLeft = pointToSegmentDistance(normX, normY, bounds.minX, bounds.minY, bounds.minX, bounds.maxY) <= hitTol;
    const nearRight = pointToSegmentDistance(normX, normY, bounds.maxX, bounds.minY, bounds.maxX, bounds.maxY) <= hitTol;
    const nearTop = pointToSegmentDistance(normX, normY, bounds.minX, bounds.minY, bounds.maxX, bounds.minY) <= hitTol;
    const nearBottom = pointToSegmentDistance(normX, normY, bounds.minX, bounds.maxY, bounds.maxX, bounds.maxY) <= hitTol;
    return nearLeft || nearRight || nearTop || nearBottom;
  }

  // Circle / Ellipse perimeter check
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const rx = Math.max(0.005, (bounds.maxX - bounds.minX) / 2);
  const ry = Math.max(0.005, (bounds.maxY - bounds.minY) / 2);
  const normDist = Math.hypot((normX - cx) / rx, (normY - cy) / ry);
  return Math.abs(normDist - 1) <= Math.max(0.18, hitTol / Math.min(rx, ry));
}

export function moveAnnotationByDelta(
  annotation: PdfAnnotation,
  dx: number,
  dy: number
): PdfAnnotation {
  const bounds = getAnnotationBounds(annotation);
  const clampedDx = Math.max(-bounds.minX, Math.min(1 - bounds.maxX, dx));
  const clampedDy = Math.max(-bounds.minY, Math.min(1 - bounds.maxY, dy));

  if (annotation.type === 'text') {
    const next: TextBoxAnnotation = {
      ...annotation,
      x: clamp01(annotation.x + clampedDx),
      y: clamp01(annotation.y + clampedDy),
    };
    return next;
  }

  if (annotation.type === 'pen' || annotation.type === 'highlighter') {
    const next: FreehandAnnotation = {
      ...annotation,
      points: annotation.points.map((pt) => ({
        ...pt,
        x: clamp01(pt.x + clampedDx),
        y: clamp01(pt.y + clampedDy),
      })),
    };
    return next;
  }

  const shape = annotation as ShapeAnnotation;
  const next: ShapeAnnotation = {
    ...shape,
    start: {
      ...shape.start,
      x: clamp01(shape.start.x + clampedDx),
      y: clamp01(shape.start.y + clampedDy),
    },
    end: {
      ...shape.end,
      x: clamp01(shape.end.x + clampedDx),
      y: clamp01(shape.end.y + clampedDy),
    },
  };
  return next;
}
