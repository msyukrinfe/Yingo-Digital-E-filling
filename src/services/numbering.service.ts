import { apiJsonRequest } from './backend.service';
import { getCalendarYearBEFromDate, getFiscalYearBEFromDate } from '../utils/thaiDate';
import type { NumberingPolicy, NumberingSeries } from '../types/saraban';

export function computeNumberingPeriod(
  series: NumberingSeries,
  policy: NumberingPolicy,
  documentDate: string
): { fiscalYear: number; calendarYear: number; numberingYear: number; numberingPeriodId: string } {
  const fiscalYear = getFiscalYearBEFromDate(documentDate);
  const calendarYear = getCalendarYearBEFromDate(documentDate);

  let numberingYear = calendarYear;
  let numberingPeriodId = `${series}_CY_${calendarYear}`;

  if (policy.resetCycle === 'FISCAL_YEAR') {
    numberingYear = fiscalYear;
    numberingPeriodId = `${series}_FY_${fiscalYear}`;
  } else if (policy.resetCycle === 'NEVER') {
    numberingYear = calendarYear;
    numberingPeriodId = `${series}_ALL`;
  }

  return { fiscalYear, calendarYear, numberingYear, numberingPeriodId };
}

export function formatNumberFromPolicy(
  policy: NumberingPolicy,
  sequenceNumber: number,
  numberingYear: number
): string {
  const seqStr =
    policy.padding > 0
      ? String(sequenceNumber).padStart(policy.padding, '0')
      : String(sequenceNumber);
  return policy.formatTemplate
    .replace('{prefix}', policy.prefix || '')
    .replace('{seq}', seqStr)
    .replace('{year}', String(numberingYear))
    .replace('{suffix}', policy.suffix || '');
}

export function computePayloadHash(operation: string, payload: Record<string, unknown>): string {
  const keys = Object.keys(payload).sort();
  const normalized = JSON.stringify(payload, keys);
  let hash = 2166136261;
  const input = `${operation}:${normalized}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16)}`;
}

export function makeRegistryDocId(
  series: NumberingSeries,
  numberingPeriodId: string,
  sequenceNumber: number
): string {
  return `reg_${series}_${numberingPeriodId}_${sequenceNumber}`;
}

export interface AllocateSingleResult {
  documentId: string;
  sequenceNumber: number;
  formattedNumber: string;
  deduplicated: boolean;
}

export interface AllocateBatchResult {
  batchId: string;
  startNumber: number;
  endNumber: number;
  startFormatted: string;
  endFormatted: string;
  deduplicated: boolean;
}

export async function allocateNumberedDocumentViaApi(params: {
  series: 'INBOUND' | 'OUTBOUND' | 'ORDER' | 'CERTIFICATE';
  collectionName: 'inbound_documents' | 'outbound_documents' | 'orders' | 'certificates';
  documentDate: string;
  requestId: string;
  manualNumber?: number;
  manualReason?: string;
  fields: Record<string, unknown>;
}): Promise<AllocateSingleResult> {
  return apiJsonRequest<AllocateSingleResult>('/numbering', {
    method: 'POST',
    body: {
      action: 'allocate_single',
      series: params.series,
      collectionName: params.collectionName,
      documentDate: params.documentDate,
      requestId: params.requestId,
      ...(params.manualNumber !== undefined ? { manualNumber: params.manualNumber } : {}),
      ...(params.manualReason ? { manualReason: params.manualReason } : {}),
      fields: params.fields,
    },
  });
}

export async function allocateBatchRangeViaApi(params: {
  category: 'DIPLOMA' | 'AWARD';
  projectName: string;
  courseName?: string;
  recipientGroup?: string;
  quantity: number;
  issuedDate: string;
  departmentId: string;
  departmentName: string;
  requestId: string;
  recipientNames?: string[];
}): Promise<AllocateBatchResult> {
  return apiJsonRequest<AllocateBatchResult>('/numbering', {
    method: 'POST',
    body: {
      action: 'allocate_batch',
      category: params.category,
      projectName: params.projectName,
      ...(params.courseName ? { courseName: params.courseName } : {}),
      ...(params.recipientGroup ? { recipientGroup: params.recipientGroup } : {}),
      quantity: params.quantity,
      issuedDate: params.issuedDate,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      requestId: params.requestId,
      ...(params.recipientNames && params.recipientNames.length > 0
        ? { recipientNames: params.recipientNames }
        : {}),
    },
  });
}
