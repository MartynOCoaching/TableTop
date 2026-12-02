import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, BOOTSTRAP_SUPER_ADMIN_EMAIL, db, googleProvider } from '../firebase';
import { UserRole } from '../types';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { clearGoogleBusinessToken } from '../services/googleBusinessService';

export type AuthPortalIntent = 'client' | 'admin';

const PORTAL_INTENT_STORAGE_KEY = 'tabletop_studio_portal_intent';
const PENDING_VENUE_STORAGE_KEY = 'tabletop_studio_pending_venue_name';

function formatAuthErrorMessage(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Email & password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Use Google Sign-In or enable Email/Password in Firebase Console.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In to access your dashboard.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials or continue with Google.';
    case 'auth/weak-password':
      return 'Please choose a password with at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    default:
      return err instanceof Error ? err.message : fallback;
  }
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  role: UserRole;
  isSuperAdmin: boolean;
  isBootstrapAdmin: boolean;
  authBusy: boolean;
  authError: string | null;
  portalIntent: AuthPortalIntent;
  pendingVenueName: string | null;
  setPortalIntent: (intent: AuthPortalIntent) => void;
  consumePendingVenueName: () => string | null;
  signInWithGoogle: (options?: {
    pendingVenueName?: string;
    intent?: AuthPortalIntent;
  }) => Promise<User | null>;
  signInWithEmail: (params: {
    email: string;
    password: string;
    intent?: AuthPortalIntent;
  }) => Promise<User | null>;
  signUpWithEmail: (params: {
    email: string;
    password: string;
    venueName?: string;
    displayName?: string;
  }) => Promise<{ user: User; needsVerification: boolean } | null>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [role, setRole] = useState<UserRole>('client');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isBootstrapAdmin, setIsBootstrapAdmin] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [portalIntent, setPortalIntentState] = useState<AuthPortalIntent>(() => {
    try {
      const saved = sessionStorage.getItem(PORTAL_INTENT_STORAGE_KEY);
      return saved === 'admin' ? 'admin' : 'client';
    } catch {
      return 'client';
    }
  });

  const [pendingVenueName, setPendingVenueNameState] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(PENDING_VENUE_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  const setPortalIntent = (intent: AuthPortalIntent) => {
    setPortalIntentState(intent);
    try {
      sessionStorage.setItem(PORTAL_INTENT_STORAGE_KEY, intent);
    } catch {
      // Ignore storage errors
    }
  };

  const setPendingVenueName = (name: string | null) => {
    const clean = name?.trim() || null;
    setPendingVenueNameState(clean);
    try {
      if (clean) {
        sessionStorage.setItem(PENDING_VENUE_STORAGE_KEY, clean);
      } else {
        sessionStorage.removeItem(PENDING_VENUE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const consumePendingVenueName = (): string | null => {
    const current = pendingVenueName;
    if (current) {
      setPendingVenueName(null);
    }
    return current;
  };

  const evaluateUserPermissions = async (nextUser: User | null) => {
    if (!nextUser) {
      clearGoogleBusinessToken();
      setRole('client');
      setIsSuperAdmin(false);
      setIsBootstrapAdmin(false);
      setAuthReady(true);
      return;
    }

    try {
      const normalizedEmail = (nextUser.email ?? '').trim().toLowerCase();
      const emailVerified = Boolean(nextUser.emailVerified);
      const bootstrapMatch =
        emailVerified && normalizedEmail === BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase();

      let adminUidMatch = false;
      let adminInviteMatch = false;

      if (emailVerified) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
          adminUidMatch = adminSnap.exists();
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `admins/${nextUser.uid}`);
        }

        if (normalizedEmail) {
          try {
            const inviteSnap = await getDoc(doc(db, 'adminInvites', normalizedEmail));
            adminInviteMatch = inviteSnap.exists();
          } catch (err) {
            handleFirestoreError(err, OperationType.GET, `adminInvites/${normalizedEmail}`);
          }
        }
      }

      const adminAccess = emailVerified && (bootstrapMatch || adminUidMatch || adminInviteMatch);
      const resolvedRole: UserRole = adminAccess ? 'super_admin' : 'client';

      setIsBootstrapAdmin(bootstrapMatch);
      setIsSuperAdmin(adminAccess);
      setRole(resolvedRole);

      {
        const userDocRef = doc(db, 'users', nextUser.uid);
        try {
          const existingSnap = await getDoc(userDocRef);
          const cleanDisplayName = (nextUser.displayName || normalizedEmail || 'User').slice(0, 120);
          const cleanEmail = normalizedEmail.slice(0, 200);

          if (!existingSnap.exists()) {
            await setDoc(userDocRef, {
              uid: nextUser.uid,
              email: cleanEmail,
              displayName: cleanDisplayName,
              role: resolvedRole,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            const currentData = existingSnap.data() as { role?: UserRole };
            if (adminAccess && currentData.role !== 'super_admin') {
              await updateDoc(userDocRef, {
                email: cleanEmail,
                displayName: cleanDisplayName,
                role: 'super_admin',
                updatedAt: serverTimestamp(),
              });
            } else {
              await updateDoc(userDocRef, {
                email: cleanEmail,
                displayName: cleanDisplayName,
                updatedAt: serverTimestamp(),
              });
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${nextUser.uid}`);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to verify account permissions.';
      setAuthError(message);
    } finally {
      setAuthReady(true);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      await evaluateUserPermissions(nextUser);
    });

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signInWithGoogle = async (options?: {
    pendingVenueName?: string;
    intent?: AuthPortalIntent;
  }): Promise<User | null> => {
    setAuthError(null);
    if (options?.intent) {
      setPortalIntent(options.intent);
    }
    if (options?.pendingVenueName !== undefined) {
      setPendingVenueName(options.pendingVenueName);
    }
    setAuthBusy(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthError(formatAuthErrorMessage(err, 'Google sign-in failed.'));
      }
      return null;
    } finally {
      setAuthBusy(false);
    }
  };

  const signInWithEmail = async (params: {
    email: string;
    password: string;
    intent?: AuthPortalIntent;
  }): Promise<User | null> => {
    setAuthError(null);
    if (params.intent) {
      setPortalIntent(params.intent);
    }
    setAuthBusy(true);
    try {
      const result = await signInWithEmailAndPassword(
        auth,
        params.email.trim().toLowerCase(),
        params.password
      );
      return result.user;
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err, 'Email sign-in failed.'));
      return null;
    } finally {
      setAuthBusy(false);
    }
  };

  const signUpWithEmail = async (params: {
    email: string;
    password: string;
    venueName?: string;
    displayName?: string;
  }): Promise<{ user: User; needsVerification: boolean } | null> => {
    setAuthError(null);
    setPortalIntent('client');
    if (params.venueName) {
      setPendingVenueName(params.venueName);
    }
    setAuthBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        params.email.trim().toLowerCase(),
        params.password
      );
      const profileName = (params.displayName || params.venueName || '').trim().slice(0, 120);
      if (profileName) {
        await updateProfile(cred.user, { displayName: profileName }).catch(() => null);
      }
      return {
        user: cred.user,
        needsVerification: false,
      };
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err, 'Account registration failed.'));
      return null;
    } finally {
      setAuthBusy(false);
    }
  };

  const sendPasswordReset = async (email: string) => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err, 'Unable to send password reset email.'));
      throw err;
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    setAuthError(null);
    setPendingVenueName(null);
    setPortalIntent('client');
    setAuthBusy(true);
    try {
      clearGoogleBusinessToken();
      await firebaseSignOut(auth);
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err, 'Sign-out failed.'));
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        role,
        isSuperAdmin,
        isBootstrapAdmin,
        authBusy,
        authError,
        portalIntent,
        pendingVenueName,
        setPortalIntent,
        consumePendingVenueName,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        signOut,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
