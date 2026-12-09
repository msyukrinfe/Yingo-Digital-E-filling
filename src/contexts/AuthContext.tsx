import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { collection, getDocs, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured, testFirestoreConnection } from '../services/firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  bootstrapInitialAdminProfile,
  DEFAULT_DEPARTMENTS,
  fetchUserProfile,
} from '../services/auth.service';
import { ensureBaselineSystemConfig, getFallbackPolicies } from '../services/bootstrap.service';
import { getFiscalYearBEFromDate } from '../utils/thaiDate';
import { handleFirestoreError, OperationType } from '../services/firestoreError';
import { clearAppBadgeCount, updateAppBadgeCount } from './PWAContext';
import type {
  Department,
  FiscalYear,
  NotificationRecord,
  NumberingPolicy,
  NumberingSeries,
  SystemSettingRecord,
  UserProfile,
  UserRole,
} from '../types/saraban';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: FirebaseUser | null;
  userProfile: UserProfile | null;
  isConnectionReady: boolean;
  connectionError: string | null;
  selectedFiscalYear: number;
  setSelectedFiscalYear: (yearBE: number) => void;
  fiscalYears: FiscalYear[];
  departments: Department[];
  systemSetting: SystemSettingRecord | null;
  numberingPolicies: Record<NumberingSeries, NumberingPolicy>;
  notifications: NotificationRecord[];
  unreadCount: number;
  hasRole: (role: UserRole) => boolean;
  hasAnyRole: (roles: UserRole[]) => boolean;
  refreshProfile: () => Promise<void>;
  refreshReferenceData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isConnectionReady, setIsConnectionReady] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [selectedFiscalYear, setSelectedFiscalYear] = useState<number>(() => getFiscalYearBEFromDate());
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [systemSetting, setSystemSetting] = useState<SystemSettingRecord | null>(null);
  const [numberingPolicies, setNumberingPolicies] = useState<Record<NumberingSeries, NumberingPolicy>>(
    () => getFallbackPolicies()
  );
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthReady(true);
      setIsConnectionReady(false);
      return;
    }

    testFirestoreConnection().then((res) => {
      setIsConnectionReady(res.ok);
      if (!res.ok && res.error) setConnectionError(res.error);
    });

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setUserProfile(null);
        setNotifications([]);
        setAuthReady(true);
        return;
      }

      try {
        let profile = await fetchUserProfile(fbUser.uid);
        if (
          !profile &&
          fbUser.email &&
          fbUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
          fbUser.emailVerified
        ) {
          profile = await bootstrapInitialAdminProfile(fbUser);
        }
        setUserProfile(profile);
      } catch (err) {
        console.error('Error loading user profile:', err);
        setUserProfile(null);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    setFirebaseUser(auth.currentUser);
    const profile = await fetchUserProfile(auth.currentUser.uid);
    setUserProfile(profile);
  }, []);

  const isActiveAndVerified = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      userProfile &&
      userProfile.accountStatus === 'ACTIVE'
  );

  const refreshReferenceData = useCallback(async () => {
    if (!isFirebaseConfigured || !isActiveAndVerified) return;

    if (userProfile?.roles.includes('SYSTEM_ADMIN')) {
      await ensureBaselineSystemConfig();
    }

    try {
      const [fySnap, deptSnap, sysSnap, polSnap] = await Promise.all([
        getDocs(query(collection(db, 'fiscal_years'), limit(30))),
        getDocs(query(collection(db, 'departments'), limit(100))),
        getDocs(query(collection(db, 'system_settings'), limit(10))),
        getDocs(query(collection(db, 'numbering_policies'), limit(20))),
      ]);

      const fys = fySnap.docs
        .map((d) => d.data() as FiscalYear)
        .sort((a, b) => b.yearBE - a.yearBE);
      setFiscalYears(fys);
      const defaultFy = fys.find((f) => f.isDefault) || fys[0];
      if (defaultFy) {
        setSelectedFiscalYear((prev) => prev || defaultFy.yearBE);
      }

      const depts = deptSnap.docs.map((d) => d.data() as Department);
      setDepartments(
        depts.length > 0
          ? depts
          : DEFAULT_DEPARTMENTS.map((d) => ({
              ...d,
              isActive: true,
              createdAt: null,
              updatedAt: null,
            }))
      );

      const orgSetting = sysSnap.docs.find((d) => d.id === 'organization')?.data() as
        | SystemSettingRecord
        | undefined;
      if (orgSetting) setSystemSetting(orgSetting);

      if (!polSnap.empty) {
        const merged = getFallbackPolicies();
        polSnap.docs.forEach((d) => {
          const p = d.data() as NumberingPolicy;
          merged[p.series] = p;
        });
        setNumberingPolicies(merged);
      }
    } catch (error) {
      console.error('Error loading reference data:', error);
    }
  }, [isActiveAndVerified, userProfile?.roles]);

  useEffect(() => {
    if (isActiveAndVerified) {
      refreshReferenceData();
    }
  }, [isActiveAndVerified, refreshReferenceData]);

  // Scoped Real-time Notification Listener
  useEffect(() => {
    if (!authReady || !isActiveAndVerified || !firebaseUser?.uid) {
      setNotifications([]);
      return;
    }

    const uid = firebaseUser.uid;
    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => d.data() as NotificationRecord);
        setNotifications(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      }
    );

    return unsubscribe;
  }, [authReady, isActiveAndVerified, firebaseUser?.uid]);

  const hasRole = useCallback(
    (role: UserRole) => Boolean(userProfile?.roles?.includes(role)),
    [userProfile?.roles]
  );

  const hasAnyRole = useCallback(
    (roles: UserRole[]) => Boolean(userProfile?.roles?.some((r) => roles.includes(r))),
    [userProfile?.roles]
  );

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  useEffect(() => {
    if (!authReady) return;
    if (!isActiveAndVerified || !firebaseUser) {
      clearAppBadgeCount();
      return;
    }
    updateAppBadgeCount(unreadCount);
  }, [authReady, isActiveAndVerified, firebaseUser, unreadCount]);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        userProfile,
        isConnectionReady,
        connectionError,
        selectedFiscalYear,
        setSelectedFiscalYear,
        fiscalYears,
        departments,
        systemSetting,
        numberingPolicies,
        notifications,
        unreadCount,
        hasRole,
        hasAnyRole,
        refreshProfile,
        refreshReferenceData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
