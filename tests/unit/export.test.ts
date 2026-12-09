import { describe, it, expect } from 'vitest';
import { sanitizeSpreadsheetCell } from '../../src/utils/export';

describe('Spreadsheet Formula Injection Protection', () => {
  it('neutralizes leading =, +, -, @, tab, and CR characters with single quote', () => {
    expect(sanitizeSpreadsheetCell('=CMD("calc")')).toBe("'=CMD(\"calc\")");
    expect(sanitizeSpreadsheetCell('+1+2')).toBe("'+1+2");
    expect(sanitizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('\t=1')).toBe("'\t=1");
    expect(sanitizeSpreadsheetCell('\r=1')).toBe("'\r=1");
  });

  it('preserves normal Thai and official document numbers safely', () => {
    expect(sanitizeSpreadsheetCell('ศธ 07024.08/ว 125')).toBe('ศธ 07024.08/ว 125');
    expect(sanitizeSpreadsheetCell('วบ.ยอ. 0001/2569')).toBe('วบ.ยอ. 0001/2569');
    expect(sanitizeSpreadsheetCell(null)).toBe('');
    expect(sanitizeSpreadsheetCell(undefined)).toBe('');
  });
});
