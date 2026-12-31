import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import type { AuthUser } from '../types/mandimind';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) || '',
  authDomain:
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) || '',
  projectId:
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) || '',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined) || '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId,
);

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

function getFirebaseAuth(): Auth | null {
  if (!isFirebaseConfigured) return null;
  if (!cachedApp) {
    cachedApp =
      getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  return cachedAuth;
}

export async function signInWithGoogleAuth(): Promise<{
  user: AuthUser;
  idToken: string;
}> {
  const auth = getFirebaseAuth();

  if (!auth) {
    // Local dev fallback when Firebase web env vars are not set yet
    const demoUser: AuthUser = {
      uid: `google-demo-${Date.now().toString(36)}`,
      name: 'रमेश पाटील',
      email: 'farmer.demo@gmail.com',
      provider: 'demo_google',
    };
    const token = 'demo-token';
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('mandimind_jwt', token);
    }
    return { user: demoUser, idToken: token };
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken();

  if (typeof window !== 'undefined') {
    window.localStorage.setItem('mandimind_jwt', idToken);
  }

  const user: AuthUser = {
    uid: cred.user.uid,
    name: cred.user.displayName || 'शेतकरी',
    email: cred.user.email || undefined,
    phone: cred.user.phoneNumber || undefined,
    photoUrl: cred.user.photoURL || undefined,
    provider: 'google',
  };
  return { user, idToken };
}

export async function signOutFirebaseAuth(): Promise<void> {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem('mandimind_jwt');
  }
  const auth = getFirebaseAuth();
  if (auth) {
    try {
      await signOut(auth);
    } catch {
      // Ignore sign-out errors if offline
    }
  }
}
