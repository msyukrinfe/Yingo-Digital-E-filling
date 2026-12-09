const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

const THAI_MONTHS_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

/**
 * Get current date components in Asia/Bangkok timezone without UTC shift.
 */
export function getBangkokNow(): { yearAD: number; yearBE: number; month: number; day: number; dateStr: string } {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dateStr = fmt.format(now); // YYYY-MM-DD
  const [y, m, d] = dateStr.split('-').map(Number);
  return {
    yearAD: y,
    yearBE: y + 543,
    month: m,
    day: d,
    dateStr,
  };
}

/**
 * Thai government fiscal year begins Oct 1 and ends Sep 30.
 */
export function getFiscalYearBEFromDate(dateStr?: string): number {
  let y: number;
  let m: number;
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const parts = dateStr.split('-').map(Number);
    y = parts[0];
    m = parts[1];
  } else {
    const bangkok = getBangkokNow();
    y = bangkok.yearAD;
    m = bangkok.month;
  }
  const fyAD = m >= 10 ? y + 1 : y;
  return fyAD + 543;
}

export function getCalendarYearBEFromDate(dateStr?: string): number {
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return Number(dateStr.slice(0, 4)) + 543;
  }
  return getBangkokNow().yearBE;
}

/**
 * Format YYYY-MM-DD into Thai Buddhist Era string e.g. "8 ธ.ค. 2569" or "8 ธันวาคม 2569".
 */
export function formatThaiDate(dateStr?: string | null, fullMonth = false): string {
  if (!dateStr) return '-';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!match) return dateStr;
  const yearBE = Number(match[1]) + 543;
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = fullMonth ? THAI_MONTHS_FULL[monthIdx] : THAI_MONTHS_SHORT[monthIdx];
  if (!monthName) return dateStr;
  return `${day} ${monthName} ${yearBE}`;
}

/**
 * Format Firestore Timestamp or Date into Thai Buddhist Era datetime string in Asia/Bangkok.
 */
export function formatThaiDateTime(ts: unknown): string {
  if (!ts) return '-';
  let date: Date | null = null;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date) return '-';

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = Number(get('day'));
  const month = Number(get('month')) - 1;
  const yearBE = Number(get('year')) + 543;
  const hour = get('hour');
  const minute = get('minute');
  return `${day} ${THAI_MONTHS_SHORT[month] || ''} ${yearBE} ${hour}:${minute} น.`;
}

export function isDateOverdue(dueDate: string, taskStatus: string): boolean {
  if (!dueDate || taskStatus === 'APPROVED' || taskStatus === 'CANCELLED') {
    return false;
  }
  const today = getBangkokNow().dateStr;
  return dueDate < today;
}

export function isDateNearDue(dueDate: string, taskStatus: string, withinDays = 3): boolean {
  if (!dueDate || taskStatus === 'APPROVED' || taskStatus === 'CANCELLED') {
    return false;
  }
  const today = getBangkokNow().dateStr;
  if (dueDate < today) return false;
  const todayMs = new Date(`${today}T00:00:00+07:00`).getTime();
  const dueMs = new Date(`${dueDate}T00:00:00+07:00`).getTime();
  const diffDays = Math.ceil((dueMs - todayMs) / (1000 * 60 * 60 * 24));
  return diffDays >= 0 && diffDays <= withinDays;
}
