import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileBadge,
  FileCheck2,
  FileInput,
  FileOutput,
  Loader2,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import {
  fetchCertificateBatches,
  fetchCertificates,
  fetchInboundDocuments,
  fetchOrders,
  fetchOutboundDocuments,
} from '../../services/documents.service';
import { fetchTasks } from '../../services/tasks.service';
import { fetchUsersForAdmin } from '../../services/auth.service';
import { isDateOverdue } from '../../utils/thaiDate';
import { StatusChip } from '../../components/ui/StatusBadge';
import type {
  CertificateBatch,
  InboundDocument,
  OrderDocument,
  OutboundDocument,
  TaskItem,
  UserProfile,
} from '../../types/saraban';

const THAI_MONTH_LABELS = ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'];

export function DashboardPage() {
  const { firebaseUser, userProfile, selectedFiscalYear, hasAnyRole, hasRole, unreadCount } = useAuth();
  const navigate = useNavigate();

  const isDirector = hasRole('DIRECTOR');
  const isSaraban = hasRole('SARABAN_OFFICER');
  const isAdmin = hasRole('SYSTEM_ADMIN');
  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);

  const [loading, setLoading] = useState(true);
  const [inbound, setInbound] = useState<InboundDocument[]>([]);
  const [outbound, setOutbound] = useState<OutboundDocument[]>([]);
  const [orders, setOrders] = useState<OrderDocument[]>([]);
  const [certCount, setCertCount] = useState(0);
  const [batches, setBatches] = useState<CertificateBatch[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    setLoading(true);

    Promise.all([
      fetchInboundDocuments({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      fetchOutboundDocuments({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      fetchOrders({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      fetchCertificates({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      fetchCertificateBatches({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      fetchTasks({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
      isAdmin ? fetchUsersForAdmin() : Promise.resolve([]),
    ])
      .then(([inb, out, ord, certs, bat, tsk, usrs]) => {
        if (!active) return;
        setInbound(inb);
        setOutbound(out);
        setOrders(ord);
        setCertCount(certs.length);
        setBatches(bat);
        setTasks(tsk);
        setAdminUsers(usrs);
      })
      .catch((err) => console.error('Dashboard load error:', err))
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [firebaseUser, selectedFiscalYear, isPrivileged, isAdmin]);

  if (loading) {
    return (
      <div className="p-16 text-center text-slate-500 flex items-center justify-center gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
        <span>กำลังประมวลผลข้อมูลจริงจากฐานข้อมูล...</span>
      </div>
    );
  }

  const diplomaTotal = batches
    .filter((b) => b.category === 'DIPLOMA')
    .reduce((sum, b) => sum + b.quantity, 0);
  const awardTotal = batches
    .filter((b) => b.category === 'AWARD')
    .reduce((sum, b) => sum + b.quantity, 0);

  const pendingProposalCount = inbound.filter((d) => d.status === 'PROPOSED').length;
  const reservedOutboundCount = outbound.filter((d) => d.status === 'RESERVED').length;
  const pendingFilesCount =
    outbound.filter((d) => !d.attachmentPath && d.status !== 'CANCELLED').length +
    orders.filter((o) => !o.attachmentPath && o.status !== 'CANCELLED').length;

  const taskAssigned = tasks.filter((t) => t.taskStatus === 'ASSIGNED').length;
  const taskInProgress = tasks.filter((t) =>
    ['ACKNOWLEDGED', 'IN_PROGRESS', 'REVISION_REQUIRED'].includes(t.taskStatus)
  ).length;
  const taskSubmitted = tasks.filter((t) => t.taskStatus === 'SUBMITTED').length;
  const taskApproved = tasks.filter((t) => t.taskStatus === 'APPROVED').length;
  const taskOverdue = tasks.filter((t) => isDateOverdue(t.dueDate, t.taskStatus)).length;

  // Monthly statistics based on real fiscal year data (Oct -> Sep)
  const monthlyChartData = THAI_MONTH_LABELS.map((label, idx) => {
    const calendarMonth = ((idx + 9) % 12) + 1; // Oct=10, Nov=11, Dec=12, Jan=1...
    const inCount = inbound.filter((d) => Number(d.receivedDate?.slice(5, 7)) === calendarMonth).length;
    const outCount = outbound.filter((d) => Number(d.documentDate?.slice(5, 7)) === calendarMonth).length;
    return { month: label, หนังสือรับ: inCount, หนังสือส่ง: outCount };
  });

  const pendingUsersCount = adminUsers.filter((u) => u.accountStatus === 'PENDING_APPROVAL').length;
  const suspendedUsersCount = adminUsers.filter((u) => u.accountStatus === 'SUSPENDED').length;

  return (
    <div className="space-y-6">
      {/* Greeting Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">
            สวัสดีคุณ {userProfile?.displayName}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {userProfile?.position} · {userProfile?.departmentName || userProfile?.departmentId} · ปีงบประมาณ พ.ศ. {selectedFiscalYear}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/outbound')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] whitespace-nowrap"
          >
            <FileOutput className="w-4 h-4" />
            ขอเลขหนังสือส่ง
          </button>
          <button
            type="button"
            onClick={() => navigate('/orders')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <FileCheck2 className="w-4 h-4" />
            ขอเลขคำสั่ง
          </button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div
          onClick={() => navigate('/inbound')}
          className="bg-white border border-slate-200 rounded-xl p-4 cursor-pointer hover:border-[#1E3A8A] transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span>หนังสือรับ</span>
            <FileInput className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{inbound.length}</div>
        </div>

        <div
          onClick={() => navigate('/outbound')}
          className="bg-white border border-slate-200 rounded-xl p-4 cursor-pointer hover:border-[#1E3A8A] transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span>หนังสือส่ง</span>
            <FileOutput className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{outbound.length}</div>
        </div>

        <div
          onClick={() => navigate('/orders')}
          className="bg-white border border-slate-200 rounded-xl p-4 cursor-pointer hover:border-[#1E3A8A] transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span>คำสั่งสถานศึกษา</span>
            <FileCheck2 className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{orders.length}</div>
        </div>

        <div
          onClick={() => navigate('/certificates')}
          className="bg-white border border-slate-200 rounded-xl p-4 cursor-pointer hover:border-[#1E3A8A] transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span>หนังสือรับรอง</span>
            <FileBadge className="w-4 h-4 text-[#1E3A8A]" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{certCount}</div>
        </div>

        <div
          onClick={() => navigate('/diplomas')}
          className="bg-white border border-slate-200 rounded-xl p-4 cursor-pointer hover:border-[#1E3A8A] transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span>วุฒิบัตร / เกียรติบัตร</span>
            <Award className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {diplomaTotal} / {awardTotal}
          </div>
        </div>

        <div
          onClick={() => navigate('/tasks')}
          className="bg-white border border-slate-200 rounded-xl p-4 cursor-pointer hover:border-[#1E3A8A] transition-colors"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs mb-2">
            <span>งานติดตาม ผอ.</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{tasks.length}</div>
        </div>
      </div>

      {/* Role-Specific Operational Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Director / Task Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              {isDirector ? 'สถานะงานตามข้อสั่งการ (ผอ.)' : 'สถานะงานที่เกี่ยวข้อง'}
            </h3>
            <button
              type="button"
              onClick={() => navigate('/tasks')}
              className="text-xs font-medium text-[#1E3A8A] hover:underline inline-flex items-center gap-1"
            >
              <span>ดูทั้งหมด</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-600 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600" />
                รอรับทราบงาน
              </span>
              <span className="font-semibold tabular-nums">{taskAssigned}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-600 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-blue-600" />
                กำลังดำเนินการ
              </span>
              <span className="font-semibold tabular-nums">{taskInProgress}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-600 flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-amber-600" />
                รอ ผอ. ตรวจสอบ
              </span>
              <span className="font-semibold tabular-nums">{taskSubmitted}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-600" />
                เกินกำหนดส่ง
              </span>
              <span className="font-semibold text-red-600 tabular-nums">{taskOverdue}</span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="text-slate-600 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                อนุมัติปิดงานแล้ว
              </span>
              <span className="font-semibold text-emerald-700 tabular-nums">{taskApproved}</span>
            </div>
          </div>
        </div>

        {/* Monthly Chart */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                สถิติรับ–ส่งหนังสือรายเดือน (ปีงบประมาณ {selectedFiscalYear})
              </h3>
              <p className="text-xs text-slate-500">คำนวณจากข้อมูลทะเบียนจริงในระบบ</p>
            </div>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="หนังสือรับ" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="หนังสือส่ง" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Action Queue by Role */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {(isSaraban || isDirector) && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900">รายการรอตรวจสอบ / รอดำเนินการ</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div
                onClick={() => navigate('/inbound')}
                className="p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:border-[#1E3A8A]"
              >
                <div className="text-xs text-slate-500">หนังสือรับรอพิจารณา</div>
                <div className="text-xl font-bold text-[#1E3A8A] mt-1 tabular-nums">{pendingProposalCount}</div>
              </div>
              <div
                onClick={() => navigate('/outbound')}
                className="p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:border-[#1E3A8A]"
              >
                <div className="text-xs text-slate-500">หนังสือส่งจองเลขแล้ว</div>
                <div className="text-xl font-bold text-amber-700 mt-1 tabular-nums">{reservedOutboundCount}</div>
              </div>
              <div
                onClick={() => navigate('/archive')}
                className="p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:border-[#1E3A8A]"
              >
                <div className="text-xs text-slate-500">เอกสารรอแนบไฟล์</div>
                <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{pendingFilesCount}</div>
              </div>
            </div>
          </div>
        )}

        {isAdmin && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#1E3A8A]" />
                ภาพรวมผู้ดูแลระบบ (Admin)
              </h3>
              <button
                type="button"
                onClick={() => navigate('/staff')}
                className="text-xs font-medium text-[#1E3A8A] hover:underline"
              >
                จัดการบัญชี
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">บัญชีทั้งหมด</div>
                <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{adminUsers.length}</div>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                <div className="text-xs text-amber-800">รออนุมัติบัญชี</div>
                <div className="text-xl font-bold text-amber-900 mt-1 tabular-nums">{pendingUsersCount}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">ถูกระงับ</div>
                <div className="text-xl font-bold text-red-600 mt-1 tabular-nums">{suspendedUsersCount}</div>
              </div>
            </div>
          </div>
        )}

        {!isSaraban && !isDirector && !isAdmin && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900">สรุปงานและหนังสือของคุณ</h3>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">หนังสือส่งของฉัน</div>
                <div className="text-xl font-bold text-[#1E3A8A] mt-1 tabular-nums">{outbound.length}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">รอแนบไฟล์</div>
                <div className="text-xl font-bold text-amber-700 mt-1 tabular-nums">{pendingFilesCount}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">แจ้งเตือนยังไม่อ่าน</div>
                <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{unreadCount}</div>
              </div>
            </div>
          </div>
        )}

        {/* Recent Tasks */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900">รายการงานล่าสุด</h3>
          {tasks.length === 0 ? (
            <p className="text-sm text-slate-500">ยังไม่มีรายการงานในขณะนี้</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {tasks.slice(0, 4).map((t) => (
                <div
                  key={t.id}
                  onClick={() => navigate('/tasks')}
                  className="py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 px-2 rounded"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{t.taskTitle}</div>
                    <div className="text-xs text-slate-500 truncate">{t.primaryAssigneeName}</div>
                  </div>
                  <StatusChip status={t.taskStatus} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
