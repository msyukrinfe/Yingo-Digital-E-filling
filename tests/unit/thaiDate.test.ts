import { describe, it, expect } from 'vitest';
import {
  formatThaiDate,
  getCalendarYearBEFromDate,
  getFiscalYearBEFromDate,
  isDateOverdue,
} from '../../src/utils/thaiDate';

describe('thaiDate utilities (Asia/Bangkok & Buddhist Era)', () => {
  it('calculates Thai government fiscal year across Oct 1 boundary', () => {
    // Sep 30, 2026 (2569) -> FY 2569
    expect(getFiscalYearBEFromDate('2026-09-30')).toBe(2569);
    // Oct 1, 2026 (2569) -> FY 2570
    expect(getFiscalYearBEFromDate('2026-10-01')).toBe(2570);
    // Jan 15, 2027 (2570) -> FY 2570
    expect(getFiscalYearBEFromDate('2027-01-15')).toBe(2570);
  });

  it('calculates calendar year in Buddhist Era (BE = AD + 543)', () => {
    expect(getCalendarYearBEFromDate('2026-12-08')).toBe(2569);
    expect(getCalendarYearBEFromDate('2027-01-01')).toBe(2570);
  });

  it('formats YYYY-MM-DD dates in Thai short and full months with Buddhist Era', () => {
    expect(formatThaiDate('2026-10-01')).toBe('1 ต.ค. 2569');
    expect(formatThaiDate('2026-12-08', true)).toBe('8 ธันวาคม 2569');
    expect(formatThaiDate(null)).toBe('-');
  });

  it('ignores overdue check for APPROVED or CANCELLED tasks', () => {
    expect(isDateOverdue('2020-01-01', 'APPROVED')).toBe(false);
    expect(isDateOverdue('2020-01-01', 'CANCELLED')).toBe(false);
    expect(isDateOverdue('2020-01-01', 'IN_PROGRESS')).toBe(true);
  });
});
