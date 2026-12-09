import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { deleteToken, getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { app, db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { clearAppBadgeCount, detectIOSDevice, detectStandaloneMode } from '../contexts/PWAContext';
import type { NotificationRecord } from '../types/saraban';

const ACTIVE_FCM_DEVICE_KEY = 'yingo_active_fcm_device';

export interface WebPushCapability {
  supported: boolean;
  requiresHomeScreenInstall: boolean;
  reason?: string;
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      isRead: true,
      readAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsAsRead(items: NotificationRecord[]): Promise<void> {
  const unread = items.filter((n) => !n.isRead);
  if (unread.length === 0) return;

  const batch = writeBatch(db);
  for (const item of unread.slice(0, 100)) {
    batch.update(doc(db, 'notifications', item.id), {
      isRead: true,
      readAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function getWebPushCapability(): Promise<WebPushCapability> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return {
      supported: false,
      requiresHomeScreenInstall: false,
      reason: 'เบราว์เซอร์นี้ไม่รองรับ Web Push Notification (ยังรับแจ้งเตือนในแอปได้ปกติ)',
    };
  }

  const { isIOS } = detectIOSDevice();
  const isStandalone = detectStandaloneMode();
  if (isIOS && !isStandalone) {
    return {
      supported: false,
      requiresHomeScreenInstall: true,
      reason: 'บน iPhone / iPad กรุณาเพิ่มแอปไปยังหน้าจอโฮมและเปิดจากไอคอนแอปก่อนจึงจะขออนุญาต Web Push ได้',
    };
  }

  try {
    const supported = await isSupported();
    if (!supported) {
      return {
        supported: false,
        requiresHomeScreenInstall: false,
        reason: 'เบราว์เซอร์นี้ไม่รองรับ Firebase Cloud Messaging (ระบบแจ้งเตือนในแอปยังทำงานปกติ)',
      };
    }
    return { supported: true, requiresHomeScreenInstall: false };
  } catch {
    return {
      supported: false,
      requiresHomeScreenInstall: false,
      reason: 'ไม่สามารถตรวจสอบการรองรับ Web Push ได้',
    };
  }
}

export async function checkWebPushSupport(): Promise<boolean> {
  const cap = await getWebPushCapability();
  return cap.supported;
}

async function getUnifiedServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) {
    return existing;
  }
  return navigator.serviceWorker.ready;
}

export async function enableWebPushForUser(uid: string): Promise<{ ok: boolean; message: string }> {
  const capability = await getWebPushCapability();
  if (!capability.supported) {
    return {
      ok: false,
      message:
        capability.reason ||
        'เบราว์เซอร์หรืออุปกรณ์นี้ไม่รองรับ Web Push Notification (ยังใช้งานแจ้งเตือนในระบบได้ปกติ)',
    };
  }

  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
  if (!vapidKey) {
    return {
      ok: false,
      message: 'ยังไม่ได้กำหนดค่า VITE_FIREBASE_VAPID_KEY ในระบบ กรุณาติดต่อผู้ดูแลระบบ (แจ้งเตือนในระบบยังทำงานปกติ)',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      message: 'ไม่ได้รับอนุญาตการแจ้งเตือนจากเบราว์เซอร์ ระบบแจ้งเตือนภายในแอปยังคงทำงานปกติ',
    };
  }

  const registration = await getUnifiedServiceWorkerRegistration();
  const messaging = getMessaging(app);
  const fcmToken = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration,
  });

  if (!fcmToken) {
    return { ok: false, message: 'ไม่สามารถรับ FCM Device Token ได้' };
  }

  const deviceId = `dev_${uid}_${fcmToken.slice(-12).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  await setDoc(doc(db, 'device_registrations', deviceId), {
    id: deviceId,
    uid,
    fcmToken,
    platform: navigator.userAgent.slice(0, 60),
    updatedAt: serverTimestamp(),
  });

  try {
    sessionStorage.setItem(ACTIVE_FCM_DEVICE_KEY, deviceId);
  } catch {
    // Ignore storage restriction
  }

  await updateDoc(doc(db, 'users', uid), {
    notificationPrefs: { inApp: true, webPush: true },
    updatedAt: serverTimestamp(),
  });

  return { ok: true, message: 'เปิดใช้งาน Web Push Notification บนอุปกรณ์นี้เรียบร้อยแล้ว' };
}

export async function disableWebPushDevice(uid: string, deviceId: string): Promise<void> {
  await deleteDoc(doc(db, 'device_registrations', deviceId));
  await updateDoc(doc(db, 'users', uid), {
    notificationPrefs: { inApp: true, webPush: false },
    updatedAt: serverTimestamp(),
  });
}

export async function cleanupWebPushOnLogout(): Promise<void> {
  await clearAppBadgeCount();

  if (typeof window === 'undefined') return;
  try {
    const deviceId = sessionStorage.getItem(ACTIVE_FCM_DEVICE_KEY);
    if (deviceId) {
      sessionStorage.removeItem(ACTIVE_FCM_DEVICE_KEY);
      await deleteDoc(doc(db, 'device_registrations', deviceId)).catch(() => undefined);
    }
    const supported = await isSupported().catch(() => false);
    if (supported) {
      const messaging = getMessaging(app);
      await deleteToken(messaging).catch(() => undefined);
    }
  } catch {
    // Best-effort cleanup; never block user logout
  }
}

export async function subscribeForegroundPush(
  onPayload: (payload: MessagePayload) => void
): Promise<(() => void) | null> {
  const supported = await checkWebPushSupport();
  if (!supported || Notification.permission !== 'granted') return null;
  const messaging = getMessaging(app);
  return onMessage(messaging, onPayload);
}

/**
 * Best-effort trigger to dispatch pending FCM HTTP v1 Web Push notifications
 * via Trusted Backend (/api/notifications) without failing the primary action.
 */
export async function flushPushOutboxBestEffort(): Promise<void> {
  try {
    const { isBackendConfigured, triggerOutboxPushDispatch } = await import('./backend.service');
    if (isBackendConfigured()) {
      await triggerOutboxPushDispatch();
    }
  } catch {
    // Scheduled Cron Job will dispatch any remaining PENDING outbox items.
  }
}
