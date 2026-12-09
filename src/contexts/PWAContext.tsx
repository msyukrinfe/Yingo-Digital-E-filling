import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export type InstallOutcomeStatus = 'idle' | 'prompting' | 'accepted' | 'dismissed' | 'installed';

interface PWAContextValue {
  isOnline: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isIPad: boolean;
  isInstallable: boolean;
  installStatus: InstallOutcomeStatus;
  needRefresh: boolean;
  hasUnsavedWork: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  applyUpdate: () => Promise<void>;
  dismissUpdateBanner: () => void;
  setUnsavedWork: (sourceKey: string, dirty: boolean) => void;
}

const PWAContext = createContext<PWAContextValue | null>(null);

export function detectIOSDevice(): { isIOS: boolean; isIPad: boolean } {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isIOS: false, isIPad: false };
  }
  const ua = navigator.userAgent.toLowerCase();
  const isIPhoneOrIPod = /iphone|ipod/.test(ua);
  const isIPadUA = /ipad/.test(ua);
  const isIPadOSDesktopUA =
    navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
  const isIPad = isIPadUA || isIPadOSDesktopUA;
  return {
    isIOS: isIPhoneOrIPod || isIPad,
    isIPad,
  };
}

export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return matchStandalone || iosStandalone;
}

export async function updateAppBadgeCount(unreadCount: number): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (unreadCount > 0 && typeof nav.setAppBadge === 'function') {
      await nav.setAppBadge(unreadCount);
    } else if (unreadCount <= 0 && typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge();
    }
  } catch {
    // Ignore unsupported platform/permission errors silently
  }
}

export async function clearAppBadgeCount(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge();
    }
  } catch {
    // Ignore unsupported platform/permission errors silently
  }
}

export function PWAProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneMode());
  const [{ isIOS, isIPad }] = useState(() => detectIOSDevice());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installStatus, setInstallStatus] = useState<InstallOutcomeStatus>(() =>
    detectStandaloneMode() ? 'installed' : 'idle'
  );
  const [needRefresh, setNeedRefresh] = useState(false);
  const [dirtySources, setDirtySources] = useState<Record<string, boolean>>({});

  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  // Track online / offline connectivity
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Track standalone display mode & Chromium beforeinstallprompt / appinstalled
  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const syncStandalone = () => {
      const standalone = detectStandaloneMode();
      setIsInstalled(standalone);
      if (standalone) {
        setInstallStatus('installed');
        setDeferredPrompt(null);
      }
    };

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setInstallStatus((prev) => (prev === 'installed' ? 'installed' : 'idle'));
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setInstallStatus('installed');
      setDeferredPrompt(null);
    };

    mediaQuery?.addEventListener?.('change', syncStandalone);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mediaQuery?.removeEventListener?.('change', syncStandalone);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  // Register unified Service Worker with controlled prompt updates
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          registrationRef.current = registration;
        }
      },
    });
    updateSWRef.current = updateSW;

    const checkForUpdates = () => {
      if (navigator.onLine && registrationRef.current) {
        registrationRef.current.update().catch(() => {
          // Ignore transient update check failures
        });
      }
    };

    const intervalId = window.setInterval(checkForUpdates, 60 * 60 * 1000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const hasUnsavedWork = Object.values(dirtySources).some(Boolean);

  // Guard browser tab close / reload when unsaved form or annotation work exists
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedWork]);

  const setUnsavedWork = useCallback((sourceKey: string, dirty: boolean) => {
    setDirtySources((prev) => {
      const current = Boolean(prev[sourceKey]);
      if (current === dirty) return prev;
      if (!dirty) {
        const next = { ...prev };
        delete next[sourceKey];
        return next;
      }
      return { ...prev, [sourceKey]: true };
    });
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    setInstallStatus('prompting');
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setInstallStatus('accepted');
        setDeferredPrompt(null);
      } else {
        setInstallStatus('dismissed');
      }
      return outcome;
    } catch {
      setInstallStatus('idle');
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const applyUpdate = useCallback(async () => {
    if (updateSWRef.current) {
      await updateSWRef.current(true);
    } else {
      window.location.reload();
    }
  }, []);

  const dismissUpdateBanner = useCallback(() => {
    setNeedRefresh(false);
  }, []);

  return (
    <PWAContext.Provider
      value={{
        isOnline,
        isInstalled,
        isIOS,
        isIPad,
        isInstallable: Boolean(deferredPrompt),
        installStatus,
        needRefresh,
        hasUnsavedWork,
        promptInstall,
        applyUpdate,
        dismissUpdateBanner,
        setUnsavedWork,
      }}
    >
      {children}
    </PWAContext.Provider>
  );
}

export function usePWA(): PWAContextValue {
  const ctx = useContext(PWAContext);
  if (!ctx) throw new Error('usePWA must be used inside PWAProvider');
  return ctx;
}

export function useUnsavedWorkGuard(sourceKey: string, isDirty: boolean): void {
  const ctx = useContext(PWAContext);
  useEffect(() => {
    if (!ctx) return;
    ctx.setUnsavedWork(sourceKey, isDirty);
    return () => {
      ctx.setUnsavedWork(sourceKey, false);
    };
  }, [ctx, sourceKey, isDirty]);
}
