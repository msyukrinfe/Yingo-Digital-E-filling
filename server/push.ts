import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb, getAdminMessaging } from './firebase-admin';
import { getBangkokDateKey, recordServerUsageMetric, serverId } from './authorization';

export async function dispatchPendingPushOutbox(maxItems = 50): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  const db = getAdminDb();
  const messaging = getAdminMessaging();

  const outboxSnap = await db
    .collection('notification_outbox')
    .where('status', '==', 'PENDING')
    .limit(maxItems)
    .get();

  if (outboxSnap.empty) {
    return { processed: 0, sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;

  for (const outDoc of outboxSnap.docs) {
    const item = outDoc.data() as {
      recipientUid: string;
      genericTitle?: string;
      genericBody?: string;
      targetRoute?: string;
    };

    try {
      const regSnap = await db
        .collection('device_registrations')
        .where('uid', '==', item.recipientUid)
        .limit(10)
        .get();

      const tokens = regSnap.docs
        .map((d) => String(d.data().fcmToken || ''))
        .filter((t) => t.length >= 10);

      if (tokens.length === 0) {
        await outDoc.ref.update({
          status: 'SENT',
          dispatchedAt: FieldValue.serverTimestamp(),
        });
        sent++;
        continue;
      }

      const multicast = await messaging.sendEachForMulticast({
        tokens,
        notification: {
          title: item.genericTitle || 'YINGO E-SARABAN DIGITAL',
          body: item.genericBody || 'คุณมีการแจ้งเตือนใหม่ กรุณาเข้าสู่ระบบเพื่อตรวจสอบ',
        },
        data: {
          targetRoute: item.targetRoute || '/notifications',
        },
        webpush: {
          fcmOptions: {
            link: item.targetRoute || '/notifications',
          },
        },
      });

      // Clean up invalid/unregistered device tokens automatically
      for (let i = 0; i < multicast.responses.length; i++) {
        const resp = multicast.responses[i];
        if (!resp.success) {
          const code = resp.error?.code || '';
          if (
            code.includes('registration-token-not-registered') ||
            code.includes('invalid-argument')
          ) {
            await regSnap.docs[i].ref.delete().catch(() => undefined);
          }
        }
      }

      if (multicast.successCount > 0) {
        await outDoc.ref.update({
          status: 'SENT',
          dispatchedAt: FieldValue.serverTimestamp(),
        });
        sent++;
      } else {
        await outDoc.ref.update({
          status: 'FAILED',
          errorMessage: multicast.responses[0]?.error?.message || 'FCM send failed',
        });
        failed++;
      }
    } catch (err) {
      await outDoc.ref.update({
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : 'Push dispatch error',
      });
      failed++;
    }
  }

  await recordServerUsageMetric('pushDispatches');
  return {
    processed: outboxSnap.size,
    sent,
    failed,
  };
}

export async function generateDailyTaskReminders(): Promise<{
  checkedTasks: number;
  createdReminders: number;
}> {
  const db = getAdminDb();
  const todayKey = getBangkokDateKey();

  const tasksSnap = await db
    .collection('tasks')
    .where('taskStatus', 'in', ['ASSIGNED', 'ACKNOWLEDGED', 'IN_PROGRESS', 'REVISION_REQUIRED'])
    .limit(200)
    .get();

  let createdReminders = 0;

  for (const tDoc of tasksSnap.docs) {
    const task = tDoc.data() as {
      id: string;
      dueDate?: string;
      primaryAssigneeUid?: string;
    };
    if (!task.dueDate || !task.primaryAssigneeUid) continue;
    if (task.dueDate > todayKey) continue;

    // Idempotent per day + task
    const remId = `rem_${task.id}_${todayKey}`;
    const existing = await db.collection('notifications').doc(remId).get();
    if (existing.exists) continue;

    const batch = db.batch();
    batch.set(db.collection('notifications').doc(remId), {
      id: remId,
      recipientUid: task.primaryAssigneeUid,
      eventType: 'TASK_DUE_REMINDER',
      title: 'แจ้งเตือนงานใกล้ครบกำหนดหรือเกินกำหนด',
      message: 'กรุณาเข้าสู่ระบบเพื่อตรวจสอบและรายงานความคืบหน้างานที่ได้รับมอบหมาย',
      targetRoute: '/tasks',
      isRead: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    const outboxId = serverId('outbox');
    batch.set(db.collection('notification_outbox').doc(outboxId), {
      id: outboxId,
      recipientUid: task.primaryAssigneeUid,
      eventType: 'TASK_DUE_REMINDER',
      genericTitle: 'แจ้งเตือนงานใกล้ครบกำหนดหรือเกินกำหนด',
      genericBody: 'กรุณาเข้าสู่ระบบเพื่อตรวจสอบความคืบหน้างานในระบบ',
      targetRoute: '/tasks',
      status: 'PENDING',
      createdBy: 'system_cron',
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    createdReminders++;
  }

  return {
    checkedTasks: tasksSnap.size,
    createdReminders,
  };
}
