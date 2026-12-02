import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  firstAccountSchema,
  onboardingProfileSchema,
  type Account,
  type CurrencyCode,
  type FirstAccountInput,
  type OnboardingProfileInput,
  type ThemeMode,
  type UserProfile,
} from '../schemas/phase1';
import { useTheme } from './ThemeContext';
import { hashPin, isValidPinHash, verifyPin } from '../utils/pinCrypto';
import {
  BIOMETRIC_ID_REGEX,
  registerBiometricCredential,
  verifyBiometricAssertion,
} from '../utils/webauthn';

const PENDING_NAME_KEY = 'spendwise_pending_name_v1';
const AUTO_LOCK_HIDDEN_MS = 60_000;

interface AuthContextValue {
  user: User | null;
  authLoading: boolean;
  dataLoading: boolean;
  profile: UserProfile | null;
  accounts: Account[];
  pendingName: string;
  firestoreError: Error | null;
  hasPinLock: boolean;
  hasBiometricLock: boolean;
  hasAppLock: boolean;
  isPinLocked: boolean;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  completeOnboarding: (
    profileInput: OnboardingProfileInput,
    accountInput: FirstAccountInput,
  ) => Promise<void>;
  updatePreferences: (updates: {
    name?: string;
    currency?: CurrencyCode;
    theme?: ThemeMode;
    hapticsEnabled?: boolean;
    monthlyBudgetLimit?: number;
  }) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  lockAppNow: () => void;
  savePinLock: (newPin: string, currentPin?: string) => Promise<void>;
  disablePinLock: (currentPin: string) => Promise<void>;
  enableBiometricLock: () => Promise<void>;
  disableBiometricLock: () => Promise<void>;
  resetPinWithReauth: (password?: string) => Promise<void>;
  secureLogout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setTheme, setHapticsEnabled, resetLocalPreferences } = useTheme();

  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);
  const [pendingName, setPendingName] = useState<string>(() => {
    try {
      return sessionStorage.getItem(PENDING_NAME_KEY) ?? '';
    } catch {
      return '';
    }
  });

  const [pinSessionUnlocked, setPinSessionUnlocked] = useState<boolean>(false);
  const listenersRef = useRef<Unsubscribe[]>([]);
  const hiddenAtRef = useRef<number | null>(null);

  const hasPinLock = Boolean(
    profile?.pinLockEnabled && profile?.pinHash && isValidPinHash(profile.pinHash),
  );
  const hasBiometricLock = Boolean(
    profile?.biometricEnabled &&
      profile?.biometricCredentialId &&
      BIOMETRIC_ID_REGEX.test(profile.biometricCredentialId),
  );
  const hasAppLock = hasPinLock || hasBiometricLock;
  const isPinLocked = hasAppLock && !pinSessionUnlocked;

  const detachFirestoreListeners = useCallback(() => {
    for (const unsub of listenersRef.current) {
      try {
        unsub();
      } catch {
        // ignore listener cleanup errors
      }
    }
    listenersRef.current = [];
  }, []);

  // Auto-lock when app stays hidden in the background for over 60 seconds
  useEffect(() => {
    if (!hasAppLock || !pinSessionUnlocked) {
      hiddenAtRef.current = null;
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        if (hiddenAtRef.current && Date.now() - hiddenAtRef.current >= AUTO_LOCK_HIDDEN_MS) {
          setPinSessionUnlocked(false);
        }
        hiddenAtRef.current = null;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [hasAppLock, pinSessionUnlocked]);

  // 1. Auth state listener (persistent session via browserLocalPersistence)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setEmailVerified(Boolean(firebaseUser?.emailVerified));
      setFirestoreError(null);
      if (!firebaseUser) {
        detachFirestoreListeners();
        setProfile(null);
        setAccounts([]);
        setPinSessionUnlocked(false);
        hiddenAtRef.current = null;
        setDataLoading(false);
      }
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, [detachFirestoreListeners]);

  // 2. Protected Firestore subscriptions — ONLY attach when user is authenticated AND email verified
  useEffect(() => {
    detachFirestoreListeners();

    if (!user || !emailVerified) {
      setProfile(null);
      setAccounts([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    let profileLoaded = false;
    let accountsLoaded = false;

    const markReadyIfDone = () => {
      if (profileLoaded && accountsLoaded) {
        setDataLoading(false);
      }
    };

    const userDocPath = `users/${user.uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setProfile(data);
          if (data.theme === 'light' || data.theme === 'dark' || data.theme === 'system') {
            setTheme(data.theme);
          }
          if (typeof data.hapticsEnabled === 'boolean') {
            setHapticsEnabled(data.hapticsEnabled);
          }
        } else {
          setProfile(null);
        }
        profileLoaded = true;
        markReadyIfDone();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, userDocPath);
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
          setDataLoading(false);
        }
      },
    );

    const accountsPath = `users/${user.uid}/accounts`;
    const accountsQuery = query(
      collection(db, 'users', user.uid, 'accounts'),
      where('uid', '==', user.uid),
    );
    const unsubAccounts = onSnapshot(
      accountsQuery,
      (snap) => {
        const loaded: Account[] = snap.docs.map((docSnap) => {
          const data = docSnap.data() as Omit<Account, 'id'>;
          return {
            id: docSnap.id,
            ...data,
          };
        });
        loaded.sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          const timeA = a.createdAt?.toMillis?.() ?? 0;
          const timeB = b.createdAt?.toMillis?.() ?? 0;
          return timeA - timeB;
        });
        setAccounts(loaded);
        accountsLoaded = true;
        markReadyIfDone();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, accountsPath);
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
          setDataLoading(false);
        }
      },
    );

    listenersRef.current = [unsubProfile, unsubAccounts];
    return () => detachFirestoreListeners();
  }, [user, emailVerified, detachFirestoreListeners, setTheme, setHapticsEnabled]);

  // Rethrow fatal Firestore errors to ErrorBoundary during render
  if (firestoreError) {
    throw firestoreError;
  }

  const signUpWithEmail = useCallback(async (name: string, email: string, password: string) => {
    const cleanName = name.trim();
    const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(credential.user, { displayName: cleanName });
    try {
      sessionStorage.setItem(PENDING_NAME_KEY, cleanName);
    } catch {
      // ignore
    }
    setPendingName(cleanName);
    await sendEmailVerification(credential.user);
    setEmailVerified(Boolean(credential.user.emailVerified));
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
    setEmailVerified(Boolean(credential.user.emailVerified));
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const credential = await signInWithPopup(auth, googleProvider);
    if (credential.user.displayName) {
      setPendingName(credential.user.displayName);
    }
    setEmailVerified(Boolean(credential.user.emailVerified));
  }, []);

  const sendResetEmail = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new Error('No signed-in user.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    const verified = Boolean(auth.currentUser.emailVerified);
    setEmailVerified(verified);
    setUser(auth.currentUser);
    return verified;
  }, []);

  const completeOnboarding = useCallback(
    async (profileInput: OnboardingProfileInput, accountInput: FirstAccountInput) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) {
        throw new Error('Please sign in and verify your email first.');
      }

      const parsedProfile = onboardingProfileSchema.parse(profileInput);
      const parsedAccount = firstAccountSchema.parse(accountInput);

      const userRef = doc(db, 'users', currentUser.uid);
      const accountRef = doc(collection(db, 'users', currentUser.uid, 'accounts'));
      const batch = writeBatch(db);

      if (profile) {
        batch.update(userRef, {
          name: parsedProfile.name,
          currency: parsedProfile.currency,
          theme: parsedProfile.theme,
          hapticsEnabled: profile.hapticsEnabled,
          onboardingCompleted: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(userRef, {
          uid: currentUser.uid,
          name: parsedProfile.name,
          email: currentUser.email ?? '',
          currency: parsedProfile.currency,
          theme: parsedProfile.theme,
          hapticsEnabled: true,
          onboardingCompleted: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(accountRef, {
        uid: currentUser.uid,
        name: parsedAccount.name,
        type: parsedAccount.type,
        last4: parsedAccount.last4,
        color: parsedAccount.color,
        icon: parsedAccount.icon,
        openingBalance: parsedAccount.openingBalance,
        isDefault: true,
        isArchived: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batchPath = `users/${currentUser.uid} & users/${currentUser.uid}/accounts/${accountRef.id}`;
      try {
        await batch.commit();
        if (currentUser.displayName !== parsedProfile.name) {
          await updateProfile(currentUser, { displayName: parsedProfile.name }).catch(() => {
            // non-fatal display name sync
          });
        }
        try {
          sessionStorage.removeItem(PENDING_NAME_KEY);
        } catch {
          // ignore
        }
        setPendingName('');
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, batchPath);
      }
    },
    [profile],
  );

  const updatePreferences = useCallback(
    async (updates: {
      name?: string;
      currency?: CurrencyCode;
      theme?: ThemeMode;
      hapticsEnabled?: boolean;
      monthlyBudgetLimit?: number;
    }) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !profile) return;

      const userPath = `users/${currentUser.uid}`;
      const payload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (updates.name !== undefined) payload.name = updates.name.trim();
      if (updates.currency !== undefined) payload.currency = updates.currency;
      if (updates.theme !== undefined) payload.theme = updates.theme;
      if (updates.hapticsEnabled !== undefined) payload.hapticsEnabled = updates.hapticsEnabled;
      if (updates.monthlyBudgetLimit !== undefined) {
        payload.monthlyBudgetLimit = updates.monthlyBudgetLimit;
      }

      try {
        await updateDoc(doc(db, 'users', currentUser.uid), payload);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    },
    [profile],
  );

  const unlockWithPin = useCallback(
    async (pin: string): Promise<boolean> => {
      if (!profile?.pinLockEnabled || !profile?.pinHash) {
        setPinSessionUnlocked(true);
        return true;
      }
      const ok = await verifyPin(pin, profile.pinHash);
      if (ok) {
        setPinSessionUnlocked(true);
      }
      return ok;
    },
    [profile],
  );

  const unlockWithBiometrics = useCallback(async (): Promise<boolean> => {
    if (!profile?.biometricEnabled || !profile?.biometricCredentialId) {
      return false;
    }
    const ok = await verifyBiometricAssertion({
      credentialId: profile.biometricCredentialId,
      publicKey: profile.biometricPublicKey,
      publicKeyAlg: profile.biometricPublicKeyAlg,
    });
    if (ok) {
      setPinSessionUnlocked(true);
    }
    return ok;
  }, [profile]);

  const lockAppNow = useCallback(() => {
    if (hasAppLock) {
      setPinSessionUnlocked(false);
    }
  }, [hasAppLock]);

  const savePinLock = useCallback(
    async (newPin: string, currentPin?: string) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !profile) {
        throw new Error('Sign in required to update PIN lock.');
      }

      if (hasPinLock) {
        if (!currentPin) {
          throw new Error('Enter your current PIN to change it.');
        }
        const verified = await verifyPin(currentPin, profile.pinHash ?? '');
        if (!verified) {
          throw new Error('Current PIN is incorrect.');
        }
      }

      const hashed = await hashPin(newPin);
      const userPath = `users/${currentUser.uid}`;
      try {
        await updateDoc(doc(db, 'users', currentUser.uid), {
          pinLockEnabled: true,
          pinHash: hashed,
          updatedAt: serverTimestamp(),
        });
        setPinSessionUnlocked(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    },
    [hasPinLock, profile],
  );

  const disablePinLock = useCallback(
    async (currentPin: string) => {
      const currentUser = auth.currentUser;
      if (!currentUser || !profile) {
        throw new Error('Sign in required to disable PIN lock.');
      }
      if (hasPinLock) {
        const verified = await verifyPin(currentPin, profile.pinHash ?? '');
        if (!verified) {
          throw new Error('Current PIN is incorrect.');
        }
      }

      const userPath = `users/${currentUser.uid}`;
      try {
        await updateDoc(doc(db, 'users', currentUser.uid), {
          pinLockEnabled: false,
          pinHash: '',
          updatedAt: serverTimestamp(),
        });
        setPinSessionUnlocked(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    },
    [hasPinLock, profile],
  );

  const enableBiometricLock = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || !profile) {
      throw new Error('Sign in required to enable biometric lock.');
    }

    const enrollment = await registerBiometricCredential({
      uid: currentUser.uid,
      email: currentUser.email ?? profile.email ?? currentUser.uid,
      displayName: profile.name || currentUser.displayName || 'SpendWise User',
    });

    const userPath = `users/${currentUser.uid}`;
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        biometricEnabled: true,
        biometricCredentialId: enrollment.credentialId,
        biometricPublicKey: enrollment.publicKey,
        biometricPublicKeyAlg: enrollment.publicKeyAlg,
        biometricDeviceLabel: enrollment.deviceLabel,
        updatedAt: serverTimestamp(),
      });
      setPinSessionUnlocked(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }, [profile]);

  const disableBiometricLock = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || !profile) {
      throw new Error('Sign in required to disable biometric lock.');
    }

    const userPath = `users/${currentUser.uid}`;
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        biometricEnabled: false,
        biometricCredentialId: '',
        biometricPublicKey: '',
        biometricPublicKeyAlg: 0,
        biometricDeviceLabel: '',
        updatedAt: serverTimestamp(),
      });
      setPinSessionUnlocked(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }, [profile]);

  const resetPinWithReauth = useCallback(async (password?: string) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('No active session.');
    }

    const providers = currentUser.providerData.map((p) => p.providerId);
    if (providers.includes('password')) {
      if (!password || !currentUser.email) {
        throw new Error('Enter your account password to reset your app lock.');
      }
      const cred = EmailAuthProvider.credential(currentUser.email, password);
      await reauthenticateWithCredential(currentUser, cred);
    } else {
      await reauthenticateWithPopup(currentUser, googleProvider);
    }

    const userPath = `users/${currentUser.uid}`;
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        pinLockEnabled: false,
        pinHash: '',
        biometricEnabled: false,
        biometricCredentialId: '',
        biometricPublicKey: '',
        biometricPublicKeyAlg: 0,
        biometricDeviceLabel: '',
        updatedAt: serverTimestamp(),
      });
      setPinSessionUnlocked(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }, []);

  const secureLogout = useCallback(async () => {
    // 1. Detach all active Firestore listeners before sign-out
    detachFirestoreListeners();

    // 2. Clear all in-memory user state immediately
    setProfile(null);
    setAccounts([]);
    setPendingName('');
    setEmailVerified(false);
    setPinSessionUnlocked(false);
    hiddenAtRef.current = null;
    setFirestoreError(null);
    setDataLoading(false);

    // 3. Sign out of Firebase Auth
    await signOut(auth);

    // 4. Wipe all local/session storage so the next user never sees old cached data
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      // ignore storage errors
    }

    resetLocalPreferences();
  }, [detachFirestoreListeners, resetLocalPreferences]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        dataLoading,
        profile,
        accounts,
        pendingName,
        firestoreError,
        hasPinLock,
        hasBiometricLock,
        hasAppLock,
        isPinLocked,
        signUpWithEmail,
        signInWithEmail,
        signInWithGoogle,
        sendResetEmail,
        resendVerificationEmail,
        refreshVerificationStatus,
        completeOnboarding,
        updatePreferences,
        unlockWithPin,
        unlockWithBiometrics,
        lockAppNow,
        savePinLock,
        disablePinLock,
        enableBiometricLock,
        disableBiometricLock,
        resetPinWithReauth,
        secureLogout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
