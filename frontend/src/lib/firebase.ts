import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  initializeAppCheck,
  getToken as getAppCheckToken,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import type { AuthUser } from '../types/mandimind';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) || '',
  authDomain:
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) || '',
  projectId:
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) || '',
  storageBucket:
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined) || '',
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined) || '',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined) || '',
  measurementId:
    (import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined) || '',
};

const appCheckSiteKey =
  (import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY as string | undefined) || '';

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId,
);

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedAppCheck: AppCheck | null = null;

function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) return null;
  if (!cachedApp) {
    cachedApp =
      getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedAuth) {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

function getFirebaseAppCheck(): AppCheck | null {
  const app = getFirebaseApp();
  if (!app || !appCheckSiteKey || typeof window === 'undefined') return null;
  if (!cachedAppCheck) {
    cachedAppCheck = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
  return cachedAppCheck;
}

export async function getFreshAuthTokens(): Promise<{
  jwtToken?: string;
  appCheckToken?: string;
}> {
  let jwtToken =
    (typeof window !== 'undefined' && window.localStorage.getItem('mandimind_jwt')) ||
    (import.meta.env.VITE_DEMO_JWT as string | undefined) ||
    'demo-token';

  const auth = getFirebaseAuth();
  if (auth?.currentUser) {
    try {
      const fresh = await auth.currentUser.getIdToken();
      if (fresh) {
        jwtToken = fresh;
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('mandimind_jwt', fresh);
        }
      }
    } catch {
      // Keep stored JWT if offline
    }
  }

  let appCheckToken =
    (typeof window !== 'undefined' &&
      window.localStorage.getItem('mandimind_appcheck')) ||
    (import.meta.env.VITE_FIREBASE_APPCHECK_TOKEN as string | undefined);

  const appCheck = getFirebaseAppCheck();
  if (appCheck) {
    try {
      const res = await getAppCheckToken(appCheck, false);
      if (res?.token) {
        appCheckToken = res.token;
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('mandimind_appcheck', res.token);
        }
      }
    } catch {
      // Fall back to configured token if App Check refresh fails offline
    }
  }

  return { jwtToken, appCheckToken };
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

  // Initialize App Check eagerly on sign-in when configured
  getFirebaseAppCheck();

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
    window.localStorage.removeItem('mandimind_appcheck');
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
