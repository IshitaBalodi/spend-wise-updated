import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  browserLocalPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Ensure persistent auth session across browser reloads and PWA launches
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback silently if storage is restricted in private browsing
});

function createFirestoreInstance(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId,
    );
  } catch {
    return getFirestore(app, databaseId);
  }
}

export const db = createFirestoreInstance();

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
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Mandatory startup connectivity check
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface FriendlyAuthError {
  code: string;
  message: string;
  needsConsoleEmailSetup?: boolean;
}

export function getFriendlyAuthError(error: unknown): FriendlyAuthError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code ?? '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return {
        code,
        needsConsoleEmailSetup: true,
        message:
          'Email/Password sign-in is not enabled yet in Firebase Console. Enable Email/Password under Authentication → Sign-in method, or continue with Google right now.',
      };
    case 'auth/email-already-in-use':
      return {
        code,
        message: 'An account with this email already exists. Try signing in instead.',
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        message: 'Incorrect email or password. Double-check your details or reset your password.',
      };
    case 'auth/weak-password':
      return {
        code,
        message: 'Please choose a stronger password with at least 8 characters.',
      };
    case 'auth/invalid-email':
      return {
        code,
        message: 'Please enter a valid email address.',
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many attempts. Please wait a minute and try again.',
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: 'Google sign-in window was closed before completing.',
      };
    case 'auth/popup-blocked':
      return {
        code,
        message: 'Pop-up was blocked by your browser. Allow pop-ups for this site and try again.',
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        message:
          'This domain is not authorized in Firebase Console yet. Add it under Authentication → Settings → Authorized domains.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error. Check your internet connection and try again.',
      };
    default:
      return {
        code: code || 'auth/unknown',
        message:
          error instanceof Error && error.message
            ? error.message
            : 'Something went wrong during authentication. Please try again.',
      };
  }
}
