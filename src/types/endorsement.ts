export type AnnotationTool =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'text'
  | 'underline'
  | 'line'
  | 'arrow'
  | 'rectangle'
  | 'circle'
  | 'select'
  | 'hand';

export type EndorsementStatus = 'DRAFT' | 'FINALIZED' | 'SUPERSEDED';

export interface NormalizedPoint {
  /** Normalized X coordinate in [0, 1] relative to rendered (rotated) PDF page width */
  x: number;
  /** Normalized Y coordinate in [0, 1] relative to rendered (rotated) PDF page height (top-down) */
  y: number;
  /** Optional pen pressure in [0.1, 1.0] when provided by Stylus/Apple Pencil/S Pen */
  p?: number;
}

export interface BaseAnnotation {
  id: string;
  /** 1-based PDF page number */
  pageNumber: number;
  color: string;
  /** Base width in normalized page-width ratio (approx px at 1000px page width = widthRatio * 1000) */
  strokeWidthRatio: number;
  opacity: number;
  createdAt: string;
}

export interface FreehandAnnotation extends BaseAnnotation {
  type: 'pen' | 'highlighter';
  points: NormalizedPoint[];
}

export interface ShapeAnnotation extends BaseAnnotation {
  type: 'underline' | 'line' | 'arrow' | 'rectangle' | 'circle';
  start: NormalizedPoint;
  end: NormalizedPoint;
}

export interface TextBoxAnnotation extends BaseAnnotation {
  type: 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  /** Font size as ratio of page height (e.g. 0.018 ~ 15pt on A4) */
  fontSizeRatio: number;
  backgroundColor?: string;
}

export type PdfAnnotation =
  | FreehandAnnotation
  | ShapeAnnotation
  | TextBoxAnnotation;

export interface EndorsementDraftPayload {
  schemaVersion: 1;
  documentId: string;
  originalAttachmentId: string;
  originalDocumentVersion: number;
  pageCount: number;
  annotations: PdfAnnotation[];
  updatedAt: string;
}

export interface DocumentEndorsementRecord {
  id: string;
  documentId: string;
  documentType: 'inbound';
  originalAttachmentId: string;
  originalAttachmentPath: string;
  originalDocumentVersion: number;
  draftStoragePath: string;
  annotatedAttachmentId?: string;
  annotatedAttachmentPath?: string;
  annotatedFileName?: string;
  version: number;
  status: EndorsementStatus;
  actionType?: 'ACTION_REQUIRED' | 'FOR_INFORMATION';
  instructionText?: string;
  assignedUids: string[];
  authorizedUids: string[];
  taskId?: string;
  revisionReason?: string;
  supersededByEndorsementId?: string;
  annotationCount: number;
  pageCount: number;
  originalHasDigitalSignature?: boolean;
  digitalSignatureAcknowledged?: boolean;
  requestId?: string;
  createdByUid: string;
  createdByName: string;
  createdAt: unknown;
  updatedAt: unknown;
  finalizedAt?: unknown;
}

export const OFFICIAL_ANNOTATION_COLORS = [
  { id: 'blue', label: 'น้ำเงินราชการ', hex: '#1D4ED8' },
  { id: 'red', label: 'แดงตรวจแก้', hex: '#DC2626' },
  { id: 'black', label: 'ดำมาตรฐาน', hex: '#111827' },
  { id: 'green', label: 'เขียวอนุมัติ', hex: '#15803D' },
  { id: 'amber', label: 'เหลืองไฮไลต์', hex: '#FACC15' },
] as const;
