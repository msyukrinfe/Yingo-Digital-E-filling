import * as XLSX from 'xlsx';

/**
 * Prevent CSV/Spreadsheet Formula Injection (DDE / Excel injection)
 * Any cell beginning with =, +, -, @, tab, or CR is prefixed with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  const escapeCsv = (cell: string): string => {
    const safe = sanitizeSpreadsheetCell(cell);
    if (/[",\n\r]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const lines = [
    headers.map((h) => escapeCsv(h)).join(','),
    ...rows.map((row) => row.map((cell) => escapeCsv(cell === null || cell === undefined ? '' : String(cell))).join(',')),
  ];

  // UTF-8 BOM for proper Thai character rendering in Microsoft Excel
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportRowsToXlsx(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  const safeRows = rows.map((row) =>
    row.map((cell) => {
      if (typeof cell === 'number') return cell;
      return sanitizeSpreadsheetCell(cell);
    })
  );
  const aoa = [headers.map(sanitizeSpreadsheetCell), ...safeRows];
  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function parseRecipientImportFile(file: File): Promise<string[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(sheet, { header: 1 });

  const names: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const raw = String(row[0] ?? '').trim();
    if (!raw) continue;
    // Skip common Thai/English header row on row 0
    if (i === 0 && /^(ชื่อ|name|ลำดับ|no|recipient|ผู้รับ)/i.test(raw)) {
      // If column 0 is "ลำดับ" and column 1 is name, inspect column 1 on subsequent rows
      if (/^(ลำดับ|no\.?|#)$/i.test(raw) && row[1]) {
        continue;
      }
      continue;
    }
    const candidate = /^\d+$/.test(raw) && row[1] ? String(row[1]).trim() : raw;
    if (candidate) {
      names.push(candidate.slice(0, 200));
    }
  }
  return names;
}
