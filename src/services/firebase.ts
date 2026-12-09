import { initializeApp, getApp, getApps, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from 'firebase/app-check';
import { getAuth, connectAuthEmulator, type Auth } from 'firebase/auth';
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import appletConfig from '../../firebase-applet-config.json';

export const DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID = 'yingo-e-filling';
export const DEFAULT_FIREBASE_DATABASE_ID = '(default)';

export interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
  appCheckSiteKey: string;
  configSource: 'env' | 'applet-preview' | 'unconfigured';
}

export interface FrontendFirebaseEnvInput {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_DATABASE_ID?: string;
  VITE_FIREBASE_APP_CHECK_SITE_KEY?: string;
  VITE_FIREBASE_VAPID_KEY?: string;
  VITE_USE_FIREBASE_EMULATOR?: string;
  PROD?: boolean;
}

export interface AppletConfigInput {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
  recaptchaSiteKey?: string;
}

/**
 * Resolves frontend Firebase Web configuration cleanly across environments:
 * 1) Explicit VITE_FIREBASE_* env vars take priority in Production builds (e.g. Vercel `yingo-e-filling`),
 *    except when running inside AI Studio Preview (*.run.app) with a stale non-production env project while
 *    `firebase-applet-config.json` holds the provisioned AI Studio Firestore database.
 * 2) In Development / AI Studio Preview, uses `firebase-applet-config.json` (`ai-studio-*` DB) unless
 *    explicitly targeting `yingo-e-filling`.
 * 3) Defaults `VITE_FIREBASE_DATABASE_ID` to `(default)`.
 */
export function resolveFrontendFirebaseConfig(
  env: FrontendFirebaseEnvInput,
  previewConfig: AppletConfigInput,
  hostname?: string
): ResolvedFirebaseConfig {
  const envApiKey = (env.VITE_FIREBASE_API_KEY || '').trim();
  const envProjectId = (env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const envAppId = (env.VITE_FIREBASE_APP_ID || '').trim();

  const hasExplicitEnvConfig = Boolean(
    envApiKey && envProjectId && envAppId && envProjectId !== 'remixed-project-id'
  );

  const hasValidPreviewConfig = Boolean(
    previewConfig.apiKey &&
      previewConfig.projectId &&
      previewConfig.appId &&
      previewConfig.projectId !== 'remixed-project-id'
  );

  const resolvedHost =
    hostname !== undefined
      ? hostname
      : typeof window !== 'undefined'
      ? window.location.hostname
      : '';
  const isAiStudioRuntime = /\.run\.app$/i.test(resolvedHost);

  const shouldPreferPreview =
    hasValidPreviewConfig &&
    envProjectId !== DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID &&
    (!env.PROD || isAiStudioRuntime || envProjectId === 'yingo-digital-filling');

  if (hasExplicitEnvConfig && !shouldPreferPreview) {
    const dbId = (env.VITE_FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DATABASE_ID;
    return {
      apiKey: envApiKey,
      authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`).trim(),
      projectId: envProjectId,
      storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
      messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
      appId: envAppId,
      firestoreDatabaseId: dbId,
      appCheckSiteKey: (env.VITE_FIREBASE_APP_CHECK_SITE_KEY || '').trim(),
      configSource: 'env',
    };
  }

  if (hasValidPreviewConfig) {
    return {
      apiKey: (previewConfig.apiKey || '').trim(),
      authDomain: (previewConfig.authDomain || '').trim(),
      projectId: (previewConfig.projectId || '').trim(),
      storageBucket: (previewConfig.storageBucket || '').trim(),
      messagingSenderId: (previewConfig.messagingSenderId || '').trim(),
      appId: (previewConfig.appId || '').trim(),
      firestoreDatabaseId:
        (previewConfig.firestoreDatabaseId || '').trim() || DEFAULT_FIREBASE_DATABASE_ID,
      appCheckSiteKey:
        (env.VITE_FIREBASE_APP_CHECK_SITE_KEY || previewConfig.recaptchaSiteKey || '').trim(),
      configSource: 'applet-preview',
    };
  }

  return {
    apiKey: '',
    authDomain: '',
    projectId: env.PROD ? DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID : '',
    storageBucket: '',
    messagingSenderId: '',
    appId: '',
    firestoreDatabaseId:
      (env.VITE_FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DATABASE_ID,
    appCheckSiteKey: (env.VITE_FIREBASE_APP_CHECK_SITE_KEY || '').trim(),
    configSource: 'unconfigured',
  };
}

export function shouldUseFirebaseEmulator(env: FrontendFirebaseEnvInput): boolean {
  // Always false in Production regardless of accidental env setting
  if (env.PROD) return false;
  return (env.VITE_USE_FIREBASE_EMULATOR || 'false').trim().toLowerCase() === 'true';
}

const rawConfig = resolveFrontendFirebaseConfig(import.meta.env, appletConfig as AppletConfigInput);

export const isFirebaseConfigured = Boolean(
  rawConfig.apiKey &&
    rawConfig.projectId &&
    rawConfig.appId &&
    rawConfig.projectId !== 'remixed-project-id'
);

export const isEmulatorEnabled = shouldUseFirebaseEmulator(import.meta.env);
export const isAppCheckConfigured = Boolean(rawConfig.appCheckSiteKey);
export const isVapidConfigured = Boolean((import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim());
export const firebaseConfigData = rawConfig;

let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let appCheck: AppCheck | null = null;

if (isFirebaseConfigured) {
  const firebaseOptions = {
    apiKey: rawConfig.apiKey,
    authDomain: rawConfig.authDomain,
    projectId: rawConfig.projectId,
    ...(rawConfig.storageBucket ? { storageBucket: rawConfig.storageBucket } : {}),
    messagingSenderId: rawConfig.messagingSenderId,
    appId: rawConfig.appId,
  };

  app = getApps().length ? getApp() : initializeApp(firebaseOptions);

  // App Check is optional in Development/Preview and active whenever VITE_FIREBASE_APP_CHECK_SITE_KEY is configured
  if (typeof window !== 'undefined' && rawConfig.appCheckSiteKey) {
    try {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(rawConfig.appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // Ignore duplicate initialization during hot reload
    }
  }

  auth = getAuth(app);
  db =
    rawConfig.firestoreDatabaseId && rawConfig.firestoreDatabaseId !== DEFAULT_FIREBASE_DATABASE_ID
      ? getFirestore(app, rawConfig.firestoreDatabaseId)
      : getFirestore(app);

  if (isEmulatorEnabled) {
    try {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
    } catch {
      // Emulator already connected during hot reload
    }
  }
}

export { app, auth, db, appCheck };

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  if (!isFirebaseConfigured || !db) {
    return { ok: false, error: 'Firebase configuration missing' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, error: msg };
    }
    // Permission denied on /test/connection still proves server connectivity
    return { ok: true };
  }
}
