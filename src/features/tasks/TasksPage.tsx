import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Loader2,
  Plus,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedWorkGuard } from '../../contexts/PWAContext';
import {
  createDirectorTask,
  fetchTasks,
  fetchTaskTimeline,
  transitionTaskState,
} from '../../services/tasks.service';
import { fetchActiveStaffDirectory } from '../../services/auth.service';
import { TaskCreateSchema } from '../../schemas/saraban.schemas';
import { formatThaiDate, formatThaiDateTime, getBangkokNow, isDateOverdue } from '../../utils/thaiDate';
import { PriorityChip, StatusChip } from '../../components/ui/StatusBadge';
import { FileUploadSection } from '../../components/ui/FileUploadSection';
import { AnnotatedPdfModal } from '../../components/endorsement/AnnotatedPdfModal';
import type { InboundDocument, PriorityLevel, StaffProfile, TaskItem, TaskUpdateEntry } from '../../types/saraban';

export function TasksPage() {
  const {
    firebaseUser,
    userProfile,
    selectedFiscalYear,
    departments,
    hasAnyRole,
    hasRole,
  } = useAuth();

  const isDirector = hasRole('DIRECTOR');
  const isPrivileged = hasAnyRole(['DIRECTOR', 'SARABAN_OFFICER']);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Create Task Modal (Director direct assignment)
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [directorInstruction, setDirectorInstruction] = useState('');
  const [primaryAssigneeUid, setPrimaryAssigneeUid] = useState('');
  const [coAssignees, setCoAssignees] = useState<string[]>([]);
  const [departmentId, setDepartmentId] = useState(() => departments[0]?.id || 'dept_admin');
  const [priority, setPriority] = useState<PriorityLevel>('NORMAL');
  const [dueDate, setDueDate] = useState(() => getBangkokNow().dateStr);

  // Selected Task Detail & Timeline
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [linkedInboundDoc, setLinkedInboundDoc] = useState<InboundDocument | null>(null);
  const [showAnnotatedPdfModal, setShowAnnotatedPdfModal] = useState(false);
  const [timeline, setTimeline] = useState<TaskUpdateEntry[]>([]);
  const [progressInput, setProgressInput] = useState(0);
  const [reportNote, setReportNote] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const [extendedDueDate, setExtendedDueDate] = useState('');

  useUnsavedWorkGuard(
    'tasks-form',
    Boolean(
      (showCreate && (taskTitle || directorInstruction)) ||
        (selectedTask && (reportNote || revisionNote))
    )
  );

  const loadTasks = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const [tList, sList] = await Promise.all([
        fetchTasks({ fiscalYear: selectedFiscalYear, uid: firebaseUser.uid, isPrivileged }),
        isDirector ? fetchActiveStaffDirectory() : Promise.resolve([]),
      ]);
      setTasks(tList);
      if (sList.length > 0) {
        const active = sList.filter((s) => s.accountStatus === 'ACTIVE');
        setStaffList(active);
        if (!primaryAssigneeUid && active[0]) setPrimaryAssigneeUid(active[0].uid);
      }
      if (selectedTask) {
        const refreshed = tList.find((t) => t.id === selectedTask.id);
        if (refreshed) {
          setSelectedTask(refreshed);
          const tl = await fetchTaskTimeline(refreshed.id);
          setTimeline(tl);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายการงานตามข้อสั่งการได้');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, selectedFiscalYear, isPrivileged, isDirector, primaryAssigneeUid, selectedTask]);

  useEffect(() => {
    loadTasks();
  }, [firebaseUser?.uid, selectedFiscalYear, isPrivileged]);

  const openTaskDetail = async (task: TaskItem) => {
    setSelectedTask(task);
    setLinkedInboundDoc(null);
    setProgressInput(task.progressPercentage);
    setReportNote('');
    setRevisionNote('');
    setExtendedDueDate(task.dueDate);
    try {
      const [tl, inboundSnap] = await Promise.all([
        fetchTaskTimeline(task.id),
        task.relatedInboundId
          ? getDoc(doc(db, 'inbound_documents', task.relatedInboundId)).catch(() => null)
          : Promise.resolve(null),
      ]);
      setTimeline(tl);
      if (inboundSnap && inboundSnap.exists()) {
        setLinkedInboundDoc(inboundSnap.data() as InboundDocument);
      }
    } catch {
      setTimeline([]);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile) return;
    setError(null);

    const allAssigned = Array.from(new Set([primaryAssigneeUid, ...coAssignees])).filter(Boolean);
    const parsed = TaskCreateSchema.safeParse({
      taskTitle,
      directorInstruction,
      primaryAssigneeUid,
      assignedToUids: allAssigned,
      departmentId,
      priority,
      dueDate,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง');
      return;
    }

    const primaryStaff = staffList.find((s) => s.uid === primaryAssigneeUid);
    const deptName = departments.find((d) => d.id === departmentId)?.name || 'งานบริหารทั่วไป';

    setSubmitting(true);
    try {
      await createDirectorTask({
        taskTitle,
        directorInstruction,
        primaryAssigneeUid,
        primaryAssigneeName: primaryStaff?.displayName || 'บุคลากร',
        assignedToUids: allAssigned,
        departmentId,
        departmentName: deptName,
        fiscalYear: selectedFiscalYear,
        priority,
        dueDate,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
      });
      setShowCreate(false);
      setTaskTitle('');
      setDirectorInstruction('');
      setCoAssignees([]);
      setSuccessNotice('สร้างข้อสั่งการและมอบหมายงานเรียบร้อยแล้ว');
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างงานมอบหมายได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (
    nextStatus: TaskItem['taskStatus'],
    opts?: { progress?: number; note?: string; revisionFeedback?: string; newDueDate?: string }
  ) => {
    if (!selectedTask || !firebaseUser || !userProfile) return;
    setSubmitting(true);
    setError(null);
    try {
      await transitionTaskState({
        task: selectedTask,
        nextStatus,
        progressPercentage: opts?.progress,
        note: opts?.note,
        revisionFeedback: opts?.revisionFeedback,
        newDueDate: opts?.newDueDate,
        actorUid: firebaseUser.uid,
        actorName: userProfile.displayName,
        isDirector,
      });
      setSuccessNotice('อัปเดตสถานะงานเรียบร้อยแล้ว');
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเปลี่ยนสถานะงานได้');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = tasks.filter((t) => {
    if (statusFilter === 'OVERDUE') {
      return isDateOverdue(t.dueDate, t.taskStatus);
    }
    if (statusFilter !== 'ALL' && t.taskStatus !== statusFilter) return false;
    return true;
  });

  const isAssignee = (task: TaskItem) =>
    Boolean(
      firebaseUser &&
        (task.primaryAssigneeUid === firebaseUser.uid ||
          task.assignedToUids.includes(firebaseUser.uid))
    );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ระบบติดตามงานตามข้อสั่งการ ผอ. · ปีงบประมาณ {selectedFiscalYear}
          </h2>
          <p className="text-sm text-slate-500">
            สถานะเกินกำหนดคำนวณอัตโนมัติจากวันครบกำหนด และงานจะปิดสมบูรณ์เมื่อผู้อำนวยการอนุมัติปิดงานเท่านั้น
          </p>
        </div>
        {isDirector && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            สั่งการและมอบหมายงานโดยตรง
          </button>
        )}
      </div>

      {successNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successNotice}</span>
          </div>
          <button type="button" onClick={() => setSuccessNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Segmented Status Filters */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-2">
        {[
          { key: 'ALL', label: 'ทั้งหมด' },
          { key: 'ASSIGNED', label: 'รอรับทราบ' },
          { key: 'IN_PROGRESS', label: 'กำลังดำเนินการ' },
          { key: 'SUBMITTED', label: 'รอ ผอ. ตรวจสอบ' },
          { key: 'REVISION_REQUIRED', label: 'ส่งกลับแก้ไข' },
          { key: 'OVERDUE', label: 'เกินกำหนด' },
          { key: 'APPROVED', label: 'อนุมัติปิดงาน' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              statusFilter === tab.key
                ? 'bg-[#1E3A8A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Task List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#1E3A8A]" />
            <span>กำลังโหลดรายการงาน...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <ClipboardCheck className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-medium text-slate-900">ไม่พบรายการงานตามข้อสั่งการ</div>
            <p className="text-sm text-slate-500">งานที่ผู้อำนวยการสั่งการหรือมอบหมายจะปรากฏในหน้านี้</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((task) => {
              const overdue = isDateOverdue(task.dueDate, task.taskStatus);
              return (
                <div
                  key={task.id}
                  onClick={() => openTaskDetail(task)}
                  className="p-4 sm:p-5 hover:bg-slate-50 cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip status={task.taskStatus} />
                      <PriorityChip priority={task.priority} />
                      {overdue && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold bg-red-50 text-red-700 border border-red-200 rounded">
                          <Clock className="w-3 h-3" />
                          เกินกำหนด
                        </span>
                      )}
                      {task.relatedInboundNumber && (
                        <span className="text-xs font-mono text-slate-500">
                          อ้างอิงรับที่ {task.relatedInboundNumber}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                      {task.taskTitle}
                    </h3>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span>ผู้รับผิดชอบ: {task.primaryAssigneeName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.departmentName || task.departmentId}</span>
                      <span aria-hidden="true">·</span>
                      <span className={overdue ? 'text-red-600 font-semibold' : ''}>
                        กำหนดส่ง: {formatThaiDate(task.dueDate)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="w-28">
                      <div className="flex justify-between text-xs text-slate-600 mb-1 tabular-nums">
                        <span>ความคืบหน้า</span>
                        <span className="font-semibold">{task.progressPercentage}%</span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${
                            task.taskStatus === 'APPROVED' ? 'bg-emerald-600' : 'bg-[#1E3A8A]'
                          }`}
                          style={{ width: `${task.progressPercentage}%` }}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openTaskDetail(task);
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      ติดตามงาน
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Director Create Task Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-lg font-semibold text-slate-900">สั่งการและมอบหมายงานโดยตรง</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ชื่องาน / เรื่องที่มอบหมาย *</label>
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ข้อสั่งการผู้อำนวยการ *</label>
                <textarea
                  rows={3}
                  required
                  value={directorInstruction}
                  onChange={(e) => setDirectorInstruction(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ผู้รับผิดชอบหลัก *</label>
                  <select
                    required
                    value={primaryAssigneeUid}
                    onChange={(e) => setPrimaryAssigneeUid(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {staffList.map((s) => (
                      <option key={s.uid} value={s.uid}>
                        {s.displayName} ({s.position})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กลุ่มงาน *</label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ชั้นความเร็ว *</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="NORMAL">ปกติ</option>
                    <option value="URGENT">ด่วน</option>
                    <option value="VERY_URGENT">ด่วนมาก</option>
                    <option value="MOST_URGENT">ด่วนที่สุด</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">กำหนดส่ง *</label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium bg-[#1E3A8A] text-white rounded-lg hover:bg-[#172554]"
                >
                  {submitting ? 'กำลังมอบหมาย...' : 'บันทึกข้อสั่งการ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Task Detail & Workflow Modal */}
      {selectedTask && (
        <div className="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <StatusChip status={selectedTask.taskStatus} />
                  <PriorityChip priority={selectedTask.priority} />
                  {isDateOverdue(selectedTask.dueDate, selectedTask.taskStatus) && (
                    <span className="text-xs font-semibold text-red-600">เกินกำหนดส่ง</span>
                  )}
                </div>
                <h3 className="text-lg font-semibold text-slate-900">{selectedTask.taskTitle}</h3>
              </div>
              <button type="button" onClick={() => setSelectedTask(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm space-y-2">
              <div className="font-semibold text-[#172554]">ข้อสั่งการของผู้อำนวยการ</div>
              <p className="text-slate-800">{selectedTask.directorInstruction}</p>
              <div className="text-xs text-slate-500 pt-1">
                ผู้รับผิดชอบหลัก: {selectedTask.primaryAssigneeName} · กำหนดส่ง: {formatThaiDate(selectedTask.dueDate, true)}
              </div>
              {linkedInboundDoc &&
                (linkedInboundDoc.annotatedAttachmentPath || linkedInboundDoc.attachmentPath) && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAnnotatedPdfModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-blue-300 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      {linkedInboundDoc.annotatedAttachmentPath
                        ? `เปิดอ่าน / ดาวน์โหลดหนังสือเกษียน PDF (v${linkedInboundDoc.endorsementVersion || 1})`
                        : 'เปิดอ่านไฟล์หนังสือรับต้นฉบับ'}
                    </button>
                  </div>
                )}
            </div>

            {selectedTask.revisionFeedback && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-sm text-red-800">
                <span className="font-semibold">ความเห็นส่งกลับแก้ไข:</span> {selectedTask.revisionFeedback}
              </div>
            )}

            {/* Assignee Controls */}
            {isAssignee(selectedTask) &&
              !['APPROVED', 'CANCELLED'].includes(selectedTask.taskStatus) && (
                <div className="border border-slate-200 rounded-lg p-4 space-y-4">
                  <div className="text-sm font-semibold text-slate-900">ดำเนินการและรายงานความคืบหน้า</div>

                  {selectedTask.taskStatus === 'ASSIGNED' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleAction('ACKNOWLEDGED', { note: 'รับทราบข้อสั่งการแล้ว' })}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554]"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      กดรับทราบข้อสั่งการ
                    </button>
                  )}

                  {selectedTask.taskStatus !== 'SUBMITTED' && (
                    <div className="space-y-3">
                      <div>
                        <label className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                          <span>ระดับความคืบหน้า (%)</span>
                          <span className="font-semibold tabular-nums">{progressInput}%</span>
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={progressInput}
                          onChange={(e) => setProgressInput(Number(e.target.value))}
                          className="w-full"
                        />
                        <p className="text-xs text-slate-500 mt-0.5">
                          ความคืบหน้า 100% จะยังไม่ถือว่าปิดงานจนกว่าผู้อำนวยการจะอนุมัติปิดงาน
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          บันทึกผลการดำเนินงาน / ความคืบหน้า
                        </label>
                        <textarea
                          rows={2}
                          value={reportNote}
                          onChange={(e) => setReportNote(e.target.value)}
                          placeholder="สรุปผลการดำเนินงานหรือปัญหาอุปสรรค..."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleAction('IN_PROGRESS', {
                              progress: progressInput,
                              note: reportNote || `อัปเดตความคืบหน้า ${progressInput}%`,
                            })
                          }
                          className="px-4 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                        >
                          บันทึกความคืบหน้า
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleAction('SUBMITTED', {
                              progress: 100,
                              note: reportNote || 'ส่งผลการดำเนินงานให้ผู้อำนวยการตรวจสอบ',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                        >
                          <Send className="w-3.5 h-3.5" />
                          ส่งรายงานผลให้ ผอ. ตรวจสอบ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            {/* Task Evidence File Upload */}
            <FileUploadSection
              parentCollection="tasks"
              parentDocumentId={selectedTask.id}
              category="task-evidence"
              fiscalYear={selectedTask.fiscalYear}
              currentFileVersion={0}
              authorizedUids={selectedTask.assignedToUids}
              canUpload={
                isAssignee(selectedTask) &&
                !['APPROVED', 'CANCELLED'].includes(selectedTask.taskStatus)
              }
              onUploaded={loadTasks}
            />

            {/* Director Review Controls */}
            {isDirector &&
              !['APPROVED', 'CANCELLED'].includes(selectedTask.taskStatus) && (
                <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
                  <div className="text-sm font-semibold text-[#172554]">ส่วนตรวจพิจารณาของผู้อำนวยการ</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">ขยายกำหนดส่ง (ถ้ามี)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="date"
                          value={extendedDueDate}
                          onChange={(e) => setExtendedDueDate(e.target.value)}
                          className="flex-1 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                        />
                        <CalendarClock className="w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        ความเห็นกรณีส่งกลับแก้ไข
                      </label>
                      <input
                        type="text"
                        value={revisionNote}
                        onChange={(e) => setRevisionNote(e.target.value)}
                        placeholder="ระบุสิ่งที่ต้องแก้ไขเพิ่มเติม"
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {selectedTask.taskStatus === 'SUBMITTED' && (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleAction('APPROVED', {
                              progress: 100,
                              note: 'ผู้อำนวยการตรวจสอบและอนุมัติปิดงานแล้ว',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          อนุมัติปิดงาน
                        </button>
                        <button
                          type="button"
                          disabled={submitting || !revisionNote.trim()}
                          onClick={() =>
                            handleAction('REVISION_REQUIRED', {
                              revisionFeedback: revisionNote,
                              newDueDate: extendedDueDate,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          ส่งกลับแก้ไข
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

            {/* Task Timeline */}
            <div className="space-y-2.5">
              <h4 className="text-sm font-semibold text-slate-900">ประวัติการดำเนินงาน (Task Timeline)</h4>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {timeline.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500">ไม่มีประวัติการอัปเดต</div>
                ) : (
                  timeline.map((entry) => (
                    <div key={entry.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{entry.actorName}</span>
                        <span className="text-slate-400 tabular-nums">{formatThaiDateTime(entry.createdAt)}</span>
                      </div>
                      <div className="text-slate-700">{entry.note}</div>
                      <div className="text-slate-500">
                        สถานะ: {entry.toStatus}
                        {entry.progressPercentage !== undefined ? ` · ความคืบหน้า ${entry.progressPercentage}%` : ''}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {linkedInboundDoc && showAnnotatedPdfModal && (
        <AnnotatedPdfModal
          open={showAnnotatedPdfModal}
          onClose={() => setShowAnnotatedPdfModal(false)}
          documentId={linkedInboundDoc.id}
          registerNumber={linkedInboundDoc.registerNumber}
          subject={linkedInboundDoc.subject}
          originalPath={linkedInboundDoc.attachmentPath}
          originalName={linkedInboundDoc.attachmentName}
          annotatedPath={linkedInboundDoc.annotatedAttachmentPath}
          annotatedName={linkedInboundDoc.annotatedAttachmentName}
          endorsementVersion={linkedInboundDoc.endorsementVersion}
        />
      )}
    </div>
  );
}
