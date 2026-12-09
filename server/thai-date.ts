import type { NumberingPolicy, NumberingSeries } from '../src/types/saraban';

export function getFiscalYearBEFromDateStr(isoDate: string): number {
  const clean = isoDate.slice(0, 10);
  const [yStr, mStr] = clean.split('-');
  const yearAD = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 1;
  const yearBE = yearAD + 543;
  return month >= 10 ? yearBE + 1 : yearBE;
}

export function getCalendarYearBEFromDateStr(isoDate: string): number {
  const yearAD = Number(isoDate.slice(0, 4)) || new Date().getFullYear();
  return yearAD + 543;
}

export function computeServerNumberingPeriod(
  series: NumberingSeries,
  policy: NumberingPolicy,
  documentDate: string
): { fiscalYear: number; calendarYear: number; numberingYear: number; numberingPeriodId: string } {
  const fiscalYear = getFiscalYearBEFromDateStr(documentDate);
  const calendarYear = getCalendarYearBEFromDateStr(documentDate);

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

export function formatServerNumberFromPolicy(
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

export function computeServerPayloadHash(operation: string, payload: Record<string, unknown>): string {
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
