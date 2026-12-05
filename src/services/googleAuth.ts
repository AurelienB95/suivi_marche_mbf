import {initializeApp, getApps, getApp, type FirebaseApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type Auth,
  type User,
} from 'firebase/auth';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
] as const;

// Non-secret public identifiers for this application's Google/Firebase project.
// The Firebase apiKey itself is never hardcoded here: it is loaded from
// firebase-applet-config.json locally or VITE_FIREBASE_API_KEY at build time.
const PUBLIC_PROJECT_DEFAULTS = {
  authDomain: 'gen-lang-client-0968411436.firebaseapp.com',
  projectId: 'gen-lang-client-0968411436',
  storageBucket: 'gen-lang-client-0968411436.firebasestorage.app',
  messagingSenderId: '84997611588',
  appId: '1:84997611588:web:d2affb17251b3930709c11',
  oAuthClientId:
    '84997611588-q0keo77ts6almfdbt3vtfkmd0vei3rsh.apps.googleusercontent.com',
} as const;

const localConfigModules = import.meta.glob<{default: Record<string, string>}>(
  '../../firebase-applet-config.json',
  {eager: true},
);
const localConfig = Object.values(localConfigModules)[0]?.default ?? {};

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || localConfig.apiKey || '',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    localConfig.authDomain ||
    PUBLIC_PROJECT_DEFAULTS.authDomain,
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID ||
    localConfig.projectId ||
    PUBLIC_PROJECT_DEFAULTS.projectId,
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    localConfig.storageBucket ||
    PUBLIC_PROJECT_DEFAULTS.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    localConfig.messagingSenderId ||
    PUBLIC_PROJECT_DEFAULTS.messagingSenderId,
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    localConfig.appId ||
    PUBLIC_PROJECT_DEFAULTS.appId,
};

const oAuthClientId =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  localConfig.oAuthClientId ||
  PUBLIC_PROJECT_DEFAULTS.oAuthClientId;

const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId,
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
}

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Strictly in-memory cache per Workspace security guidelines (never persisted in localStorage)
let cachedAccessToken: string | null = null;

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (err: {type?: string; message?: string}) => void;
  }) => {requestAccessToken: (overrideConfig?: {prompt?: string}) => void};
  revoke?: (token: string, done?: () => void) => void;
}

function getGisOAuth2(): GoogleAccountsOAuth2 | undefined {
  return (
    window as unknown as {
      google?: {accounts?: {oauth2?: GoogleAccountsOAuth2}};
    }
  ).google?.accounts?.oauth2;
}

async function ensureGisLoaded(): Promise<GoogleAccountsOAuth2> {
  const existing = getGisOAuth2();
  if (existing) return existing;

  await new Promise<void>((resolve, reject) => {
    const scriptId = 'google-gsi-client-script';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      const existingBySrc = Array.from(document.scripts).find((s) =>
        s.src.includes('accounts.google.com/gsi/client'),
      );
      if (existingBySrc) {
        script = existingBySrc;
      } else {
        script = document.createElement('script');
        script.id = scriptId;
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
    }

    const started = Date.now();
    const timer = window.setInterval(() => {
      if (getGisOAuth2()) {
        window.clearInterval(timer);
        resolve();
      } else if (Date.now() - started > 5000) {
        window.clearInterval(timer);
        reject(
          new Error(
            'Impossible de charger le module de connexion Google. Vérifiez votre connexion internet.',
          ),
        );
      }
    }, 80);
  });

  const loaded = getGisOAuth2();
  if (!loaded) {
    throw new Error('Connexion Google indisponible pour le moment.');
  }
  return loaded;
}

async function signInWithNativeGis(): Promise<{
  user: User | null;
  accessToken: string;
}> {
  const oauth2 = await ensureGisLoaded();

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: oAuthClientId,
      scope: WORKSPACE_SCOPES.join(' '),
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                'Autorisation Google annulée ou refusée.',
            ),
          );
          return;
        }
        cachedAccessToken = response.access_token;
        resolve({user: null, accessToken: response.access_token});
      },
      error_callback: (err) => {
        if (err.type === 'popup_closed') {
          reject(new Error('Fenêtre de connexion fermée avant validation.'));
          return;
        }
        if (err.type === 'popup_failed_to_open') {
          reject(
            new Error(
              'Le navigateur a bloqué la fenêtre de connexion Google. Autorisez les popups pour ce site.',
            ),
          );
          return;
        }
        reject(
          new Error(
            err.message || 'Impossible de finaliser la connexion Google.',
          ),
        );
      },
    });

    client.requestAccessToken({prompt: 'consent'});
  });
}

function formatFirebaseAuthError(err: unknown): Error {
  const code = (err as {code?: string})?.code;
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      `Domaine « ${window.location.hostname} » non autorisé : ajoutez-le dans Firebase Console → Authentication → Settings → Authorized domains.`,
    );
  }
  if (code === 'auth/popup-closed-by-user') {
    return new Error('Fenêtre de connexion fermée avant validation.');
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Le navigateur a bloqué la fenêtre de connexion Google. Autorisez les popups pour ce site.',
    );
  }
  if (err instanceof Error) return err;
  return new Error('Connexion Google annulée ou impossible.');
}

export function initAuth(
  onAuthReady: (user: User | null, accessToken: string | null) => void,
) {
  if (!auth) {
    onAuthReady(null, cachedAccessToken);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthReady(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthReady(user, null);
      }
    } else {
      cachedAccessToken = null;
      onAuthReady(null, null);
    }
  });
}

export async function googleSignIn(): Promise<{
  user: User | null;
  accessToken: string;
}> {
  if (!auth) {
    return signInWithNativeGis();
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        "Impossible d'obtenir le jeton d'accès Google Workspace. Réessayez.",
      );
    }
    cachedAccessToken = credential.accessToken;
    return {user: result.user, accessToken: cachedAccessToken};
  } catch (err) {
    throw formatFirebaseAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

export async function logoutGoogle(): Promise<void> {
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  if (auth) {
    await auth.signOut();
  } else if (tokenToRevoke) {
    getGisOAuth2()?.revoke?.(tokenToRevoke);
  }
}
