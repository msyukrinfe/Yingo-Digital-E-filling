import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, Loader2, Printer } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  fetchCertificateBatches,
  fetchCertificates,
  fetchInboundDocuments,
  fetchOrders,
  fetchOutboundDocuments,
} from '../../services/documents.service';
import { fetchTasks } from '../../services/tasks.service';
import { formatThaiDate, isDateOverdue } from '../../utils/thaiDate';
import { exportRowsToCsv, exportRowsToXlsx } from '../../utils/export';
import type {
  CertificateBatch,
  CertificateDocument,
  InboundDocument,
  OrderDocument,
  OutboundDocument,
  TaskItem,
} from '../../types/saraban';

type ReportType =
  | 'INBOUND_REGISTER'
  | 'OUTBOUND_REGISTER'
  | 'ORDER_REGISTER'
  | 'CERTIFICATE_REGISTER'
  | 'DIPLOMA_AWARD_REGISTER'
  | 'PENDING_FILES'
  | 'CANCELLED_NUMBERS'
  | 'TASKS_REPORT'
  | 'OVERDUE_TASKS'
  | 'DEPT_SUMMARY';

const REPORT_OPTIONS: Array<{ key: ReportType; label: string }> = [
  { key: 'INBOUND_REGISTER', label: '1. ทะเบียนหนังสือรับ' },
  { key: 'OUTBOUND_REGISTER', label: '2. ทะเบียนหนังสือส่ง' },
  { key: 'ORDER_REGISTER', label: '3. ทะเบียนคำสั่งสถานศึกษา' },
  { key: 'CERTIFICATE_REGISTER', label: '4. ทะเบียนหนังสือรับรอง' },
  { key: 'DIPLOMA_AWARD_REGISTER', label: '5. ทะเบียนวุฒิบัตรและเกียรติบัตร' },
  { key: 'PENDING_FILES', label: '6. รายงานเลขที่รอแนบไฟล์' },
  { key: 'CANCELLED_NUMBERS', label: '7. รายงานเลขทะเบียนที่ยกเลิก' },
  { key: 'TASKS_REPORT', label: '8. รายงานงานที่ได้รับมอบหมาย' },
  { key: 'OVERDUE_TASKS', label: '9. รายงานงานเกินกำหนด' },
  { key: 'DEPT_SUMMARY', label: '10. รายงานสถิติแยกตามกลุ่มงาน' },
];

export function ReportsPage() {
  const { firebaseUser, selectedFiscalYear, systemSetting, departments, hasAnyRole } = useAuth();
  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);

  const [reportType, setReportType] = useState<ReportType>('INBOUND_REGISTER');
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');

  const [inbound, setInbound] = useState<InboundDocument[]>([]);
  const [outbound, setOutbound] = useState<OutboundDocument[]>([]);
  const [orders, setOrders] = useState<OrderDocument[]>([]);
  const [certs, setCerts] = useState<CertificateDocument[]>([]);
  const [batches, setBatches] = useState<CertificateBatch[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);

  const loadAll = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    try {
      const [inb, out, ord, crt, bat, tsk] = await Promise.all([
        fetchInboundDocuments({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchOutboundDocuments({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchOrders({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchCertificates({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchCertificateBatches({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        fetchTasks({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      ]);
      setInbound(inb);
      setOutbound(out);
      setOrders(ord);
      setCerts(crt);
      setBatches(bat);
      setTasks(tsk);
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const inDateRange = (dateStr?: string) => {
    if (!dateStr) return true;
    if (dateFrom && dateStr < dateFrom) return false;
    if (dateTo && dateStr > dateTo) return false;
    return true;
  };

  const inDept = (deptId?: string) => deptFilter === 'ALL' || deptId === deptFilter;

  const buildTableData = (): { headers: string[]; rows: (string | number)[][] } => {
    switch (reportType) {
      case 'INBOUND_REGISTER':
        return {
          headers: ['เลขทะเบียนรับ', 'วันที่รับ', 'เลขที่หนังสือต้นทาง', 'ลงวันที่', 'จาก', 'เรื่อง', 'กลุ่มงาน', 'สถานะ'],
          rows: inbound
            .filter((d) => inDateRange(d.receivedDate) && inDept(d.departmentId))
            .map((d) => [
              d.registerNumber,
              formatThaiDate(d.receivedDate),
              d.sourceDocNumber,
              formatThaiDate(d.documentDate),
              d.senderOrg,
              d.subject,
              d.departmentName || d.departmentId,
              d.status,
            ]),
        };

      case 'OUTBOUND_REGISTER':
        return {
          headers: ['เลขที่หนังสือส่ง', 'ลงวันที่', 'จาก', 'ถึง', 'เรื่อง', 'ผู้ขอเลข', 'กลุ่มงาน', 'สถานะ'],
          rows: outbound
            .filter((d) => inDateRange(d.documentDate) && inDept(d.departmentId))
            .map((d) => [
              d.officialDocNumber,
              formatThaiDate(d.documentDate),
              d.from,
              d.to,
              d.subject,
              d.requesterName,
              d.departmentName || d.departmentId,
              d.status,
            ]),
        };

      case 'ORDER_REGISTER':
        return {
          headers: ['เลขที่คำสั่ง', 'วันที่คำสั่ง', 'เรื่องคำสั่ง', 'ผู้ขอเลข', 'กลุ่มงาน', 'สถานะ'],
          rows: orders
            .filter((o) => inDateRange(o.orderDate) && inDept(o.departmentId))
            .map((o) => [
              o.orderNumber,
              formatThaiDate(o.orderDate),
              o.title,
              o.requesterName,
              o.departmentName || o.departmentId,
              o.status,
            ]),
        };

      case 'CERTIFICATE_REGISTER':
        return {
          headers: ['เลขที่หนังสือรับรอง', 'วันที่ออก', 'ประเภท', 'ผู้ได้รับการรับรอง', 'วัตถุประสงค์', 'ผู้ลงนาม', 'สถานะ'],
          rows: certs
            .filter((c) => inDateRange(c.documentDate) && inDept(c.departmentId))
            .map((c) => [
              c.certificateNumber,
              formatThaiDate(c.documentDate),
              c.certificateType,
              c.recipientName,
              c.purpose,
              c.signerName,
              c.status,
            ]),
        };

      case 'DIPLOMA_AWARD_REGISTER':
        return {
          headers: ['ประเภท', 'ช่วงเลขทะเบียน', 'จำนวน (ฉบับ)', 'โครงการ/กิจกรรม', 'วันที่ออก', 'ผู้ขอเลข', 'สถานะ'],
          rows: batches
            .filter((b) => inDateRange(b.issuedDate) && inDept(b.departmentId))
            .map((b) => [
              b.category === 'DIPLOMA' ? 'วุฒิบัตร' : 'เกียรติบัตร',
              b.quantity === 1 ? b.startFormatted : `${b.startFormatted} - ${b.endFormatted}`,
              b.quantity,
              b.projectName,
              formatThaiDate(b.issuedDate),
              b.requesterName || '-',
              b.status,
            ]),
        };

      case 'PENDING_FILES':
        return {
          headers: ['ประเภททะเบียน', 'เลขทะเบียน', 'เรื่อง', 'เจ้าของรายการ', 'วันที่'],
          rows: [
            ...outbound
              .filter((d) => !d.attachmentPath && d.status !== 'CANCELLED' && inDept(d.departmentId))
              .map((d) => ['หนังสือส่ง', d.officialDocNumber, d.subject, d.requesterName, formatThaiDate(d.documentDate)]),
            ...orders
              .filter((o) => !o.attachmentPath && o.status !== 'CANCELLED' && inDept(o.departmentId))
              .map((o) => ['คำสั่งสถานศึกษา', o.orderNumber, o.title, o.requesterName, formatThaiDate(o.orderDate)]),
            ...certs
              .filter((c) => !c.attachmentPath && c.status !== 'CANCELLED' && inDept(c.departmentId))
              .map((c) => ['หนังสือรับรอง', c.certificateNumber, c.recipientName, c.operatorName, formatThaiDate(c.documentDate)]),
          ],
        };

      case 'CANCELLED_NUMBERS':
        return {
          headers: ['ประเภททะเบียน', 'เลขทะเบียน', 'เรื่อง', 'เหตุผลการยกเลิก'],
          rows: [
            ...inbound
              .filter((d) => d.status === 'CANCELLED')
              .map((d) => ['หนังสือรับ', d.registerNumber, d.subject, d.cancelReason || '-']),
            ...outbound
              .filter((d) => d.status === 'CANCELLED')
              .map((d) => ['หนังสือส่ง', d.officialDocNumber, d.subject, d.cancelReason || '-']),
            ...orders
              .filter((o) => o.status === 'CANCELLED')
              .map((o) => ['คำสั่งสถานศึกษา', o.orderNumber, o.title, o.cancelReason || '-']),
            ...certs
              .filter((c) => c.status === 'CANCELLED')
              .map((c) => ['หนังสือรับรอง', c.certificateNumber, c.recipientName, c.cancelReason || '-']),
          ],
        };

      case 'TASKS_REPORT':
        return {
          headers: ['ชื่องาน', 'ผู้รับผิดชอบหลัก', 'กำหนดส่ง', 'ความคืบหน้า (%)', 'สถานะ'],
          rows: tasks
            .filter((t) => inDept(t.departmentId))
            .map((t) => [
              t.taskTitle,
              t.primaryAssigneeName || '-',
              formatThaiDate(t.dueDate),
              t.progressPercentage,
              t.taskStatus,
            ]),
        };

      case 'OVERDUE_TASKS':
        return {
          headers: ['ชื่องาน', 'ผู้รับผิดชอบหลัก', 'กำหนดส่ง', 'ความคืบหน้า (%)', 'สถานะ'],
          rows: tasks
            .filter((t) => isDateOverdue(t.dueDate, t.taskStatus) && inDept(t.departmentId))
            .map((t) => [
              t.taskTitle,
              t.primaryAssigneeName || '-',
              formatThaiDate(t.dueDate),
              t.progressPercentage,
              'เกินกำหนด',
            ]),
        };

      case 'DEPT_SUMMARY':
        return {
          headers: ['กลุ่มงาน', 'หนังสือรับ', 'หนังสือส่ง', 'คำสั่ง', 'หนังสือรับรอง', 'งานมอบหมาย'],
          rows: departments.map((dept) => [
            dept.name,
            inbound.filter((d) => d.departmentId === dept.id).length,
            outbound.filter((d) => d.departmentId === dept.id).length,
            orders.filter((o) => o.departmentId === dept.id).length,
            certs.filter((c) => c.departmentId === dept.id).length,
            tasks.filter((t) => t.departmentId === dept.id).length,
          ]),
        };
    }
  };

  const { headers, rows } = buildTableData();
  const activeOption = REPORT_OPTIONS.find((r) => r.key === reportType);

  return (
    <div className="space-y-5">
      {/* Control Toolbar (Hidden on Print) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              รายงานและพิมพ์ทะเบียนคุม · ปีงบประมาณ {selectedFiscalYear}
            </h2>
            <p className="text-sm text-slate-500">
              แสดงข้อมูลตามสิทธิ์ผู้ใช้งานจริง และป้องกัน Spreadsheet Formula Injection ในการส่งออก CSV/XLSX
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
            >
              <Printer className="w-4 h-4" />
              พิมพ์ / Save PDF (A4)
            </button>
            <button
              type="button"
              onClick={() =>
                exportRowsToXlsx(
                  `รายงาน_${reportType}_${selectedFiscalYear}`,
                  activeOption?.label.slice(0, 30) || 'Report',
                  headers,
                  rows
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              Export XLSX
            </button>
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(`รายงาน_${reportType}_${selectedFiscalYear}`, headers, rows)
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
            >
              <Download className="w-4 h-4 text-slate-600" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ประเภทรายงาน / ทะเบียนคุม</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as ReportType)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {REPORT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มงาน</label>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="ALL">ทุกกลุ่มงาน</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ตั้งแต่วันที่</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ถึงวันที่</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      {/* Printable Report Surface */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 overflow-x-auto">
        <div className="flex items-center gap-3 pb-4 mb-4 border-b border-slate-200">
          <img src="/logo.png" alt="Logo" className="w-12 h-12 object-contain" />
          <div>
            <div className="text-sm font-bold text-slate-900">
              {systemSetting?.organizationName || 'ศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งอ'}
            </div>
            <div className="text-base font-semibold text-[#172554]">
              {activeOption?.label} · ปีงบประมาณ พ.ศ. {selectedFiscalYear}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังจัดเตรียมรายงาน...</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <BarChart3 className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-sm font-medium text-slate-900">ไม่มีข้อมูลสำหรับรายงานนี้</div>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-300 font-semibold text-slate-700">
                {headers.map((h) => (
                  <th key={h} className="py-2.5 px-3 border border-slate-200 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 border border-slate-200 tabular-nums">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
