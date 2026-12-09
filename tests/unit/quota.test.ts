import { describe, expect, it } from 'vitest';
import { evaluateQuotaThreshold, FREE_TIER_LIMITS } from '../../src/services/quota.service';

describe('Zero Cost Free Tier Quota Policy & Chunked Relay Guard', () => {
  it('classifies NORMAL below 70% and WATCH_70 at 70%-84%', () => {
    const normal = evaluateQuotaThreshold(6900, 10000);
    expect(normal.level).toBe('NORMAL');
    expect(normal.allowsNonCriticalWrites).toBe(true);
    expect(normal.allowsAnyWrites).toBe(true);

    const watch = evaluateQuotaThreshold(7000, 10000);
    expect(watch.level).toBe('WATCH_70');
    expect(watch.percentage).toBe(70);
    expect(watch.allowsNonCriticalWrites).toBe(true);
  });

  it('classifies WARN_85 at 85%-94% and engages RESTRICT_95 circuit breaker at 95%', () => {
    const warn = evaluateQuotaThreshold(8500, 10000);
    expect(warn.level).toBe('WARN_85');
    expect(warn.allowsNonCriticalWrites).toBe(true);

    const restrict = evaluateQuotaThreshold(9500, 10000);
    expect(restrict.level).toBe('RESTRICT_95');
    expect(restrict.allowsNonCriticalWrites).toBe(false);
    expect(restrict.allowsAnyWrites).toBe(true);
  });

  it('blocks writes cleanly at 100% (BLOCKED_100) and enforces 20 MiB upload / 2 MiB chunk limits', () => {
    const blocked = evaluateQuotaThreshold(15000, 15000);
    expect(blocked.level).toBe('BLOCKED_100');
    expect(blocked.allowsNonCriticalWrites).toBe(false);
    expect(blocked.allowsAnyWrites).toBe(false);

    expect(FREE_TIER_LIMITS.dailyApiRequestsCap).toBe(15_000);
    expect(FREE_TIER_LIMITS.maxUploadPdfBytes).toBe(20 * 1024 * 1024);
    expect(FREE_TIER_LIMITS.uploadChunkBytes).toBe(2 * 1024 * 1024);
    expect(FREE_TIER_LIMITS.maxDraftJsonBytes).toBe(5 * 1024 * 1024);
  });
});
