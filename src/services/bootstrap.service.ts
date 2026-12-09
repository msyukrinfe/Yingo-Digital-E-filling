import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { DEFAULT_DEPARTMENTS } from './auth.service';
import { getFiscalYearBEFromDate } from '../utils/thaiDate';
import type { NumberingPolicy, NumberingSeries } from '../types/saraban';

const DEFAULT_POLICIES: Array<Omit<NumberingPolicy, 'updatedAt'>> = [
  {
    id: 'INBOUND',
    series: 'INBOUND',
    prefix: '',
    suffix: '',
    formatTemplate: '{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: true,
    isReadyForProduction: true,
  },
  {
    id: 'OUTBOUND',
    series: 'OUTBOUND',
    prefix: 'ศธ 07119/',
    suffix: '',
    formatTemplate: '{prefix}{seq}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: true,
    isReadyForProduction: true,
  },
  {
    id: 'ORDER',
    series: 'ORDER',
    prefix: '',
    suffix: '',
    formatTemplate: '{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: true,
    isReadyForProduction: true,
  },
  {
    id: 'CERTIFICATE',
    series: 'CERTIFICATE',
    prefix: 'ศธ 07119/รบ. ',
    suffix: '',
    formatTemplate: '{prefix}{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: true,
    isReadyForProduction: true,
  },
  {
    id: 'DIPLOMA',
    series: 'DIPLOMA',
    prefix: 'วบ.ยอ. ',
    suffix: '',
    formatTemplate: '{prefix}{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: false,
    isReadyForProduction: true,
  },
  {
    id: 'AWARD',
    series: 'AWARD',
    prefix: 'กบ.ยอ. ',
    suffix: '',
    formatTemplate: '{prefix}{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: false,
    isReadyForProduction: true,
  },
];

let bootstrapAttempted = false;

/**
 * Ensures baseline system settings, departments, current fiscal year, and numbering policies exist.
 * Contains zero mock documents or fake staff records. Safe & idempotent; only executed by SYSTEM_ADMIN.
 */
export async function ensureBaselineSystemConfig(): Promise<void> {
  if (bootstrapAttempted) return;
  bootstrapAttempted = true;

  try {
    const orgRef = doc(db, 'system_settings', 'organization');
    const orgSnap = await getDoc(orgRef);
    if (!orgSnap.exists()) {
      await setDoc(orgRef, {
        id: 'organization',
        organizationName: 'ศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งอ',
        shortName: 'สกร.ระดับอำเภอยี่งอ',
        officialCode: 'ศธ 07119/',
        address: 'อำเภอยี่งอ จังหวัดนราธิวาส',
        contactInfo: '',
        certificateTypes: [
          'หนังสือรับรองการเป็นบุคลากร',
          'หนังสือรับรองการปฏิบัติงาน',
          'หนังสือรับรองการเป็นนักศึกษา',
          'หนังสือรับรองอื่น ๆ',
        ],
        updatedAt: serverTimestamp(),
      });
    }

    for (const dept of DEFAULT_DEPARTMENTS) {
      const ref = doc(db, 'departments', dept.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ...dept,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const currentFY = getFiscalYearBEFromDate();
    const fyId = `FY_${currentFY}`;
    const fyRef = doc(db, 'fiscal_years', fyId);
    const fySnap = await getDoc(fyRef);
    if (!fySnap.exists()) {
      const yearAD = currentFY - 543;
      await setDoc(fyRef, {
        id: fyId,
        yearBE: currentFY,
        yearAD,
        startDate: `${yearAD - 1}-10-01`,
        endDate: `${yearAD}-09-30`,
        status: 'OPEN',
        isDefault: true,
        allowBackdatedEdit: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const policy of DEFAULT_POLICIES) {
      const pRef = doc(db, 'numbering_policies', policy.id);
      const pSnap = await getDoc(pRef);
      if (!pSnap.exists()) {
        await setDoc(pRef, {
          ...policy,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    console.warn('Baseline system config check skipped or deferred:', err);
  }
}

export function getFallbackPolicies(): Record<NumberingSeries, NumberingPolicy> {
  const map = {} as Record<NumberingSeries, NumberingPolicy>;
  for (const p of DEFAULT_POLICIES) {
    map[p.series] = { ...p, updatedAt: null };
  }
  return map;
}
