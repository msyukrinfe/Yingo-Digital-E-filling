import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { apiJsonRequest } from './backend.service';
import type { InboundDocument, PriorityLevel, TaskItem, TaskStatus, TaskUpdateEntry } from '../types/saraban';

export async function fetchTasks(params: {
  fiscalYear: number;
  uid: string;
  isPrivileged: boolean;
}): Promise<TaskItem[]> {
  try {
    const q = params.isPrivileged
      ? query(
          collection(db, 'tasks'),
          where('fiscalYear', '==', params.fiscalYear),
          limit(200)
        )
      : query(
          collection(db, 'tasks'),
          where('assignedToUids', 'array-contains', params.uid),
          where('fiscalYear', '==', params.fiscalYear),
          limit(200)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as TaskItem)
      .sort((a, b) => (a.dueDate > b.dueDate ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tasks');
  }
}

export async function fetchTaskTimeline(taskId: string): Promise<TaskUpdateEntry[]> {
  try {
    const q = query(
      collection(db, 'task_updates'),
      where('taskId', '==', taskId),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TaskUpdateEntry);
  } catch {
    const qFallback = query(
      collection(db, 'task_updates'),
      where('taskId', '==', taskId),
      limit(100)
    );
    const snap = await getDocs(qFallback);
    return snap.docs.map((d) => d.data() as TaskUpdateEntry);
  }
}

export async function createDirectorTask(params: {
  inboundDoc?: InboundDocument;
  taskTitle: string;
  directorInstruction: string;
  primaryAssigneeUid: string;
  primaryAssigneeName: string;
  assignedToUids: string[];
  departmentId: string;
  departmentName: string;
  fiscalYear: number;
  priority: PriorityLevel;
  dueDate: string;
  actorUid: string;
  actorName: string;
}): Promise<string> {
  const res = await apiJsonRequest<{ taskId: string }>('/tasks', {
    method: 'POST',
    body: {
      action: 'create_task',
      ...(params.inboundDoc ? { inboundDocId: params.inboundDoc.id } : {}),
      taskTitle: params.taskTitle,
      directorInstruction: params.directorInstruction,
      primaryAssigneeUid: params.primaryAssigneeUid,
      primaryAssigneeName: params.primaryAssigneeName,
      assignedToUids: params.assignedToUids,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      fiscalYear: params.fiscalYear,
      priority: params.priority,
      dueDate: params.dueDate,
    },
  });
  return res.taskId;
}

export async function transitionTaskState(params: {
  task: TaskItem;
  nextStatus: TaskStatus;
  progressPercentage?: number;
  note?: string;
  revisionFeedback?: string;
  attachmentIds?: string[];
  newDueDate?: string;
  actorUid: string;
  actorName: string;
  isDirector: boolean;
}) {
  await apiJsonRequest('/tasks', {
    method: 'POST',
    body: {
      action: 'transition_task',
      taskId: params.task.id,
      nextStatus: params.nextStatus,
      ...(params.progressPercentage !== undefined
        ? { progressPercentage: params.progressPercentage }
        : {}),
      ...(params.note ? { note: params.note } : {}),
      ...(params.revisionFeedback ? { revisionFeedback: params.revisionFeedback } : {}),
      ...(params.attachmentIds ? { attachmentIds: params.attachmentIds } : {}),
      ...(params.newDueDate ? { newDueDate: params.newDueDate } : {}),
    },
  });
}
