import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage: FirebaseStorage | null = firebaseConfig.storageBucket
  ? getStorage(app)
  : null;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const emailAuthProvider = new EmailAuthProvider();

type CachedAppCheckHandle = {
  instance: import('firebase/app-check').AppCheck;
  getToken: typeof import('firebase/app-check').getToken;
};

let appCheckHandlePromise: Promise<CachedAppCheckHandle | null> | null = null;

const PLACEHOLDER_APP_CHECK_KEY_REGEX = /^(?:MY_|YOUR_|REPLACE_|CHANGE_ME|<.+>)/i;

export function isValidAppCheckSiteKey(rawKey: string | undefined): boolean {
  if (!rawKey) return false;
  const trimmed = rawKey.trim();
  if (trimmed.length < 10) return false;
  if (PLACEHOLDER_APP_CHECK_KEY_REGEX.test(trimmed)) return false;
  return true;
}

/**
 * Optionally acquires a fresh Firebase App Check token when `VITE_FIREBASE_APP_CHECK_SITE_KEY`
 * is validly configured. Caches the App Check instance, delegates expiry/refresh to `getToken`,
 * and retries once with forceRefresh if the cached token is empty or fails.
 * Returns null when App Check is disabled so local dev keeps working.
 */
export async function getOptionalAppCheckToken(options?: {
  forceRefresh?: boolean;
}): Promise<string | null> {
  const siteKey = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_FIREBASE_APP_CHECK_SITE_KEY;
  if (!isValidAppCheckSiteKey(siteKey)) return null;
  const trimmedKey = siteKey!.trim();

  if (!appCheckHandlePromise) {
    appCheckHandlePromise = (async () => {
      try {
        const { initializeAppCheck, ReCaptchaV3Provider, getToken } = await import(
          'firebase/app-check'
        );
        const instance = initializeAppCheck(app, {
          provider: new ReCaptchaV3Provider(trimmedKey),
          isTokenAutoRefreshEnabled: true,
        });
        return { instance, getToken };
      } catch {
        appCheckHandlePromise = null;
        return null;
      }
    })();
  }

  const handle = await appCheckHandlePromise;
  if (!handle) return null;

  try {
    const res = await handle.getToken(handle.instance, Boolean(options?.forceRefresh));
    if (res.token) return res.token;
  } catch {
    // Fall through to one forced refresh attempt below
  }

  if (!options?.forceRefresh) {
    try {
      const refreshed = await handle.getToken(handle.instance, true);
      return refreshed.token || null;
    } catch {
      return null;
    }
  }

  return null;
}

export async function signInWithGoogle(): Promise<UserCredential> {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerWithEmailPassword(
  displayName: string,
  email: string,
  password: string
): Promise<UserCredential> {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const trimmedName = displayName.trim();
  if (trimmedName) {
    await updateProfile(credential.user, { displayName: trimmedName });
  }
  try {
    await sendEmailVerification(credential.user);
  } catch {
    // Verification email can be retried in AuthModal or Settings & Privacy
  }
  return credential;
}

export async function resetPasswordWithEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on /test/connection is expected because of default-deny rules and confirms online connectivity
    return true;
  }
}
