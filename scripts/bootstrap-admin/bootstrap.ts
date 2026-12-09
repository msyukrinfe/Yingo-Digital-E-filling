import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

/**
 * Bootstrap Initial SYSTEM_ADMIN script (Run once during production setup).
 * Uses Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS or gcloud ADC).
 * Never hardcodes passwords or embeds service account keys in source control.
 *
 * Usage:
 *   FIREBASE_PROJECT_ID=yingo-e-filling ADMIN_EMAIL=M.syukrinfe@gmail.com npm run bootstrap
 */
async function main() {
  const projectId = process.env.FIREBASE_PROJECT_ID || 'yingo-e-filling';
  const databaseId = process.env.FIRESTORE_DATABASE_ID || '(default)';
  const adminEmail = process.env.ADMIN_EMAIL || 'M.syukrinfe@gmail.com';
  const displayName = process.env.ADMIN_DISPLAY_NAME || 'ผู้ดูแลระบบ สกร.ระดับอำเภอยี่งอ';
  const position = process.env.ADMIN_POSITION || 'ผู้ดูแลระบบสารบรรณอิเล็กทรอนิกส์';

  initializeApp({
    credential: applicationDefault(),
    projectId,
  });

  const auth = getAuth();
  const db = databaseId === '(default)' ? getFirestore() : getFirestore(databaseId);

  const userRecord = await auth.getUserByEmail(adminEmail);
  const uid = userRecord.uid;

  if (!userRecord.emailVerified) {
    await auth.updateUser(uid, { emailVerified: true });
  }

  const now = FieldValue.serverTimestamp();
  const [firstName, ...rest] = displayName.split(' ');
  const lastName = rest.join(' ') || 'สกร.ยี่งอ';

  await db.collection('users').doc(uid).set(
    {
      uid,
      email: adminEmail,
      prefix: '',
      firstName,
      lastName,
      displayName,
      position,
      departmentId: 'dept_admin',
      departmentName: 'งานอำนวยการและสารบรรณ',
      roles: ['SYSTEM_ADMIN'],
      accountStatus: 'ACTIVE',
      workStatus: 'ACTIVE',
      approvedBy: uid,
      approvedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  await db.collection('staff_profiles').doc(uid).set(
    {
      staffId: uid,
      uid,
      prefix: '',
      firstName,
      lastName,
      displayName,
      position,
      departmentId: 'dept_admin',
      departmentName: 'งานอำนวยการและสารบรรณ',
      email: adminEmail,
      workStatus: 'ACTIVE',
      roles: ['SYSTEM_ADMIN'],
      accountStatus: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  const evtRef = db.collection('audit_logs').doc();
  await evtRef.set({
    eventId: evtRef.id,
    actorUid: uid,
    actorNameSnapshot: displayName,
    action: 'BOOTSTRAP_INITIAL_ADMIN',
    resourceType: 'users',
    resourceId: uid,
    changeSummary: `กำหนดสิทธิ์ SYSTEM_ADMIN เริ่มต้นให้ ${adminEmail}`,
    timestamp: now,
  });

  console.log(`Bootstrap completed for ${adminEmail} (uid: ${uid}) on project ${projectId}`);
}

main().catch((err) => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});
