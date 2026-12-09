import { describe, it, expect } from 'vitest';
import {
  computeNumberingPeriod,
  computePayloadHash,
  formatNumberFromPolicy,
  makeRegistryDocId,
} from '../../src/services/numbering.service';
import type { NumberingPolicy } from '../../src/types/saraban';

const basePolicy = (overrides: Partial<NumberingPolicy>): NumberingPolicy => ({
  id: 'policy_TEST',
  series: 'INBOUND',
  prefix: 'รับ ',
  suffix: '',
  formatTemplate: '{prefix}{seq}/{year}',
  resetCycle: 'FISCAL_YEAR',
  startingNumber: 1,
  padding: 4,
  allowManual: true,
  isReadyForProduction: true,
  updatedAt: new Date(),
  ...overrides,
});

describe('Centralized Numbering Engine pure logic', () => {
  it('computes distinct numbering periods for FISCAL_YEAR vs CALENDAR_YEAR vs NEVER', () => {
    const fyPolicy = basePolicy({ series: 'INBOUND', resetCycle: 'FISCAL_YEAR' });
    const cyPolicy = basePolicy({ series: 'OUTBOUND', resetCycle: 'CALENDAR_YEAR' });
    const neverPolicy = basePolicy({ series: 'CERTIFICATE', resetCycle: 'NEVER' });

    // Oct 15, 2026 -> Fiscal Year 2570, Calendar Year 2569
    const fyPeriod = computeNumberingPeriod('INBOUND', fyPolicy, '2026-10-15');
    expect(fyPeriod.fiscalYear).toBe(2570);
    expect(fyPeriod.calendarYear).toBe(2569);
    expect(fyPeriod.numberingYear).toBe(2570);
    expect(fyPeriod.numberingPeriodId).toBe('INBOUND_FY_2570');

    const cyPeriod = computeNumberingPeriod('OUTBOUND', cyPolicy, '2026-10-15');
    expect(cyPeriod.numberingYear).toBe(2569);
    expect(cyPeriod.numberingPeriodId).toBe('OUTBOUND_CY_2569');

    const allPeriod = computeNumberingPeriod('CERTIFICATE', neverPolicy, '2026-10-15');
    expect(allPeriod.numberingPeriodId).toBe('CERTIFICATE_ALL');
  });

  it('formats numbers cleanly and separates DIPLOMA (วบ.ยอ.) and AWARD (กบ.ยอ.)', () => {
    const diplomaPolicy = basePolicy({
      series: 'DIPLOMA',
      prefix: 'วบ.ยอ. ',
      formatTemplate: '{prefix}{seq}/{year}',
      padding: 4,
    });
    const awardPolicy = basePolicy({
      series: 'AWARD',
      prefix: 'กบ.ยอ. ',
      formatTemplate: '{prefix}{seq}/{year}',
      padding: 4,
    });

    expect(formatNumberFromPolicy(diplomaPolicy, 12, 2569)).toBe('วบ.ยอ. 0012/2569');
    expect(formatNumberFromPolicy(awardPolicy, 12, 2569)).toBe('กบ.ยอ. 0012/2569');
  });

  it('generates deterministic idempotency payload hashes regardless of key order', () => {
    const h1 = computePayloadHash('ALLOC_INBOUND', { a: '1', b: '2' });
    const h2 = computePayloadHash('ALLOC_INBOUND', { b: '2', a: '1' });
    const h3 = computePayloadHash('ALLOC_INBOUND', { a: '1', b: '3' });

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('builds deterministic registry document IDs per series and period', () => {
    expect(makeRegistryDocId('DIPLOMA', 'DIPLOMA_CY_2569', 15)).toBe('reg_DIPLOMA_DIPLOMA_CY_2569_15');
    expect(makeRegistryDocId('AWARD', 'AWARD_CY_2569', 15)).toBe('reg_AWARD_AWARD_CY_2569_15');
  });
});
