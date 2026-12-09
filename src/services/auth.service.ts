import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { writeAuditLog, generateId } from './audit.service';
import { cleanupWebPushOnLogout } from './messaging.service';
import type { AccountStatus, Department, StaffProfile, UserProfile, UserRole } from '../types/saraban';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'M.syukrinfe@gmail.com';

export const DEFAULT_DEPARTMENTS: Array<{ id: string; code: string; name: string }> = [
  { id: 'dept_admin', code: 'BRH', name: 'งานบริหารทั่วไป' },
  { id: 'dept_academic', code: 'ACD', name: 'งานส่งเสริมการศึกษาขั้นพื้นฐาน' },
  { id: 'dept_continuing', code: 'CNT', name: 'งานการศึกษาต่อเนื่อง' },
  { id: 'dept_informal', code: 'INF', name: 'งานการศึกษาตามอัธยาศัย' },
  { id: 'dept_plan', code: 'PLN', name: 'งานแผนงานและประกันคุณภาพ' },
  { id: 'dept_finance', code: 'FIN', name: 'งานการเงินและพัสดุ' },
];

export async function loginWithEmail(email: string, password: string): Promise<FirebaseUser> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function loginWithGoogle(): Promise<FirebaseUser> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function registerWithEmail(params: {
  prefix: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  position: string;
  departmentId: string;
  departmentName: string;
  phone?: string;
}): Promise<FirebaseUser> {
  const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
  await sendEmailVerification(cred.user);
  await createPendingProfile(cred.user, params);
  return cred.user;
}

export async function createPendingProfile(
  fbUser: FirebaseUser,
  params: {
    prefix?: string;
    firstName: string;
    lastName: string;
    position: string;
    departmentId: string;
    departmentName: string;
    phone?: string;
  }
): Promise<UserProfile> {
  const uid = fbUser.uid;
  const email = fbUser.email || '';
  const isBootstrap =
    email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() && fbUser.emailVerified;

  const displayName = `${params.prefix ? params.prefix : ''}${params.firstName} ${params.lastName}`.trim();
  const roles: UserRole[] = isBootstrap
    ? ['SYSTEM_ADMIN', 'DIRECTOR', 'SARABAN_OFFICER', 'STAFF']
    : ['STAFF'];
  const accountStatus: AccountStatus = isBootstrap ? 'ACTIVE' : 'PENDING_APPROVAL';

  const userPayload: Record<string, unknown> = {
    uid,
    email,
    prefix: params.prefix || '',
    firstName: params.firstName.trim(),
    lastName: params.lastName.trim(),
    displayName,
    position: params.position.trim(),
    departmentId: params.departmentId,
    departmentName: params.departmentName,
    phone: params.phone?.trim() || '',
    roles,
    accountStatus,
    workStatus: 'ACTIVE',
    notificationPrefs: { inApp: true, webPush: false },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const staffPayload: Record<string, unknown> = {
    staffId: uid,
    uid,
    prefix: params.prefix || '',
    firstName: params.firstName.trim(),
    lastName: params.lastName.trim(),
    displayName,
    position: params.position.trim(),
    departmentId: params.departmentId,
    departmentName: params.departmentName,
    email,
    phone: params.phone?.trim() || '',
    workStatus: 'ACTIVE',
    roles,
    accountStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid), userPayload);
    await setDoc(doc(db, 'staff_profiles', uid), staffPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
  }

  return userPayload as unknown as UserProfile;
}

export async function bootstrapInitialAdminProfile(fbUser: FirebaseUser): Promise<UserProfile> {
  const names = (fbUser.displayName || 'ผู้ดูแลระบบ สกร.ยี่งอ').trim().split(/\s+/);
  const firstName = names[0] || 'ผู้ดูแลระบบ';
  const lastName = names.slice(1).join(' ') || 'สกร.ระดับอำเภอยี่งอ';
  return createPendingProfile(fbUser, {
    prefix: '',
    firstName,
    lastName,
    position: 'ผู้ดูแลระบบสารบรรณดิจิทัล',
    departmentId: DEFAULT_DEPARTMENTS[0].id,
    departmentName: DEFAULT_DEPARTMENTS[0].name,
    phone: '',
  });
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) throw new Error('ไม่พบผู้ใช้งานที่เข้าสู่ระบบ');
  await sendEmailVerification(auth.currentUser);
}

export async function sendResetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutUser(): Promise<void> {
  await cleanupWebPushOnLogout();
  await signOut(auth);
}

export async function fetchUsersForAdmin(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function fetchActiveStaffDirectory(): Promise<StaffProfile[]> {
  try {
    const q = query(collection(db, 'staff_profiles'), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StaffProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'staff_profiles');
  }
}

export async function updateAccountApprovalAndRoles(params: {
  targetUid: string;
  targetName: string;
  accountStatus: AccountStatus;
  roles: UserRole[];
  departmentId: string;
  departmentName: string;
  position: string;
  rejectionReason?: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const { apiJsonRequest } = await import('./backend.service');
  await apiJsonRequest('/auth', {
    method: 'POST',
    body: {
      action: 'update_user_status_roles',
      targetUid: params.targetUid,
      targetName: params.targetName,
      accountStatus: params.accountStatus,
      roles: params.roles,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      position: params.position,
      ...(params.rejectionReason !== undefined
        ? { rejectionReason: params.rejectionReason }
        : {}),
    },
  });
}

export async function updateOwnProfile(params: {
  uid: string;
  prefix: string;
  firstName: string;
  lastName: string;
  position: string;
  departmentId: string;
  departmentName: string;
  phone: string;
}): Promise<void> {
  const displayName = `${params.prefix ? params.prefix : ''}${params.firstName} ${params.lastName}`.trim();
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', params.uid), {
    prefix: params.prefix,
    firstName: params.firstName.trim(),
    lastName: params.lastName.trim(),
    displayName,
    position: params.position.trim(),
    departmentId: params.departmentId,
    departmentName: params.departmentName,
    phone: params.phone.trim(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'staff_profiles', params.uid), {
    prefix: params.prefix,
    firstName: params.firstName.trim(),
    lastName: params.lastName.trim(),
    displayName,
    position: params.position.trim(),
    departmentId: params.departmentId,
    departmentName: params.departmentName,
    phone: params.phone.trim(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${params.uid}`);
  }
}

export async function fetchDepartmentsList(): Promise<Department[]> {
  try {
    const q = query(collection(db, 'departments'), where('isActive', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Department);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'departments');
  }
}
