import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { ConfigRequiredError, getConfigurationStatus, getServerConfig } from './config';

function ensureAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  const status = getConfigurationStatus();
  if (!status.adminConfigured) {
    throw new ConfigRequiredError(
      `ยังไม่ได้ตั้งค่า Environment Variables สำหรับ Firebase Admin SDK (${status.missingAdminEnvVars.join(', ')})`,
      status.missingAdminEnvVars
    );
  }

  const cfg = getServerConfig();
  return initializeApp({
    credential: cert({
      projectId: cfg.firebaseProjectId,
      clientEmail: cfg.firebaseClientEmail,
      privateKey: cfg.firebasePrivateKey,
    }),
    projectId: cfg.firebaseProjectId,
  });
}

export function getAdminAuth(): Auth {
  return getAuth(ensureAdminApp());
}

export function getAdminDb(): Firestore {
  const app = ensureAdminApp();
  const cfg = getServerConfig();
  if (cfg.firebaseDatabaseId && cfg.firebaseDatabaseId !== '(default)') {
    return getFirestore(app, cfg.firebaseDatabaseId);
  }
  return getFirestore(app);
}

export function getAdminMessaging(): Messaging {
  return getMessaging(ensureAdminApp());
}
