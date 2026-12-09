export const SENSITIVE_PWA_HOSTS = [
  'firestore.googleapis.com',
  'firebasestorage.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'cloudfunctions.net',
  'firebaseinstallations.googleapis.com',
  'fcmregistrations.googleapis.com',
  'drive.google.com',
  'www.googleapis.com',
] as const;

/**
 * Returns true if the URL targets Firebase Auth/Firestore, Vercel/Express /api/* endpoints,
 * Cloudflare Workers edge endpoints, Google Drive API endpoints, or PDF documents —
 * all of which MUST NEVER be cached by the Service Worker.
 */
export function isSensitivePwaRequest(url: URL): boolean {
  if (
    SENSITIVE_PWA_HOSTS.some(
      (host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
    )
  ) {
    return true;
  }
  if (
    url.hostname.endsWith('.firebasestorage.app') ||
    url.hostname.endsWith('.workers.dev')
  ) {
    return true;
  }
  if (url.pathname.startsWith('/__/auth') || url.pathname.startsWith('/api/')) {
    return true;
  }
  if (url.pathname.toLowerCase().endsWith('.pdf')) {
    return true;
  }
  return false;
}
