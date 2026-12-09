import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Clock,
  FileCheck,
  FileText,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { PriorityLevel, UserRole } from '../../types/saraban';

const STATUS_MAP: Record<string, { label: string; colorClass: string; Icon: typeof CheckCircle2 }> = {
  DRAFT: { label: 'ฉบับร่าง', colorClass: 'text-slate-600 bg-slate-100 border-slate-200', Icon: FileText },
  REGISTERED: { label: 'ลงทะเบียนแล้ว', colorClass: 'text-blue-700 bg-blue-50 border-blue-200', Icon: FileCheck },
  PROPOSED: { label: 'รอเสนอ ผอ.', colorClass: 'text-amber-700 bg-amber-50 border-amber-200', Icon: Clock },
  DIRECTED: { label: 'ผอ. สั่งการแล้ว', colorClass: 'text-indigo-700 bg-indigo-50 border-indigo-200', Icon: FileText },
  RESERVED: { label: 'จองเลขแล้ว (รอแนบไฟล์)', colorClass: 'text-amber-700 bg-amber-50 border-amber-200', Icon: Clock },
  ATTACHED: { label: 'แนบไฟล์แล้ว', colorClass: 'text-blue-700 bg-blue-50 border-blue-200', Icon: FileCheck },
  VERIFIED: { label: 'ตรวจสอบแล้ว', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: CheckCircle2 },
  DISPATCHED: { label: 'ส่งหนังสือแล้ว', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: Send },
  ARCHIVED: { label: 'จัดเก็บเข้าคลัง', colorClass: 'text-slate-700 bg-slate-100 border-slate-200', Icon: Archive },
  ASSIGNED: { label: 'มอบหมายแล้ว (รอรับทราบ)', colorClass: 'text-amber-700 bg-amber-50 border-amber-200', Icon: Clock },
  ACKNOWLEDGED: { label: 'รับทราบงานแล้ว', colorClass: 'text-blue-700 bg-blue-50 border-blue-200', Icon: CheckCircle2 },
  IN_PROGRESS: { label: 'กำลังดำเนินการ', colorClass: 'text-indigo-700 bg-indigo-50 border-indigo-200', Icon: Clock },
  SUBMITTED: { label: 'ส่งผลแล้ว (รอตรวจสอบ)', colorClass: 'text-amber-700 bg-amber-50 border-amber-200', Icon: FileCheck },
  REVISION_REQUIRED: { label: 'ส่งกลับแก้ไข', colorClass: 'text-red-700 bg-red-50 border-red-200', Icon: AlertCircle },
  APPROVED: { label: 'อนุมัติปิดงานแล้ว', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: CheckCircle2 },
  COMPLETED: { label: 'เสร็จสิ้น', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: CheckCircle2 },
  CANCELLED: { label: 'ยกเลิกแล้ว', colorClass: 'text-red-700 bg-red-50 border-red-200', Icon: XCircle },
  ALLOCATED: { label: 'จัดสรรช่วงเลขแล้ว', colorClass: 'text-blue-700 bg-blue-50 border-blue-200', Icon: FileCheck },
  PARTIAL_ITEMS: { label: 'ผูกผู้รับบางส่วน', colorClass: 'text-amber-700 bg-amber-50 border-amber-200', Icon: Clock },
  ISSUED: { label: 'ออกเลขแล้ว', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: CheckCircle2 },
  ACTIVE: { label: 'ใช้งานปกติ', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: CheckCircle2 },
  PENDING_APPROVAL: { label: 'รออนุมัติบัญชี', colorClass: 'text-amber-700 bg-amber-50 border-amber-200', Icon: Clock },
  REJECTED: { label: 'ไม่อนุมัติ', colorClass: 'text-red-700 bg-red-50 border-red-200', Icon: XCircle },
  SUSPENDED: { label: 'ระงับบัญชี', colorClass: 'text-red-700 bg-red-50 border-red-200', Icon: ShieldAlert },
  OPEN: { label: 'เปิดใช้งาน', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200', Icon: CheckCircle2 },
  CLOSED: { label: 'ปิดปีงบประมาณ', colorClass: 'text-slate-700 bg-slate-100 border-slate-200', Icon: Archive },
};

export function StatusChip({ status }: { status: string }) {
  const entry = STATUS_MAP[status] || {
    label: status,
    colorClass: 'text-slate-700 bg-slate-100 border-slate-200',
    Icon: FileText,
  };
  const Icon = entry.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded border whitespace-nowrap ${entry.colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{entry.label}</span>
    </span>
  );
}

const PRIORITY_MAP: Record<PriorityLevel, { label: string; colorClass: string }> = {
  NORMAL: { label: 'ปกติ', colorClass: 'text-slate-700 bg-slate-100 border-slate-200' },
  URGENT: { label: 'ด่วน', colorClass: 'text-amber-700 bg-amber-50 border-amber-200' },
  VERY_URGENT: { label: 'ด่วนมาก', colorClass: 'text-orange-700 bg-orange-50 border-orange-200' },
  MOST_URGENT: { label: 'ด่วนที่สุด', colorClass: 'text-red-700 bg-red-50 border-red-200' },
};

export function PriorityChip({ priority }: { priority: PriorityLevel }) {
  const entry = PRIORITY_MAP[priority] || PRIORITY_MAP.NORMAL;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded border whitespace-nowrap ${entry.colorClass}`}
    >
      {priority !== 'NORMAL' && <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span>{entry.label}</span>
    </span>
  );
}

export const ROLE_LABELS: Record<UserRole, string> = {
  SYSTEM_ADMIN: 'ผู้ดูแลระบบ (Admin)',
  DIRECTOR: 'ผู้อำนวยการ (ผอ.)',
  SARABAN_OFFICER: 'เจ้าหน้าที่สารบรรณ',
  STAFF: 'ครูและบุคลากร',
};
