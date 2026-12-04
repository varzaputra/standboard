import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from '../../firebase-applet-config.json';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  )
);

export interface WsAuthResult {
  authorized: boolean;
  uid?: string;
  email?: string;
  error?: string;
  status?: number;
}

export type WsAuthVerifier = (params: {
  originHeader: string | null;
  hostHeader: string | null;
  token: string | undefined;
}) => Promise<WsAuthResult>;

export function isAllowedWsOrigin(
  originHeader: string | null,
  hostHeader: string | null,
  appUrl?: string
): boolean {
  if (!originHeader) {
    // Non-browser / direct test WebSocket clients may omit Origin;
    // token verification still gates access.
    return true;
  }
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  if (hostHeader && parsedOrigin.host === hostHeader) {
    return true;
  }

  if (appUrl) {
    try {
      const configured = new URL(appUrl);
      if (parsedOrigin.origin === configured.origin) {
        return true;
      }
    } catch {
      // ignore invalid APP_URL
    }
  }

  return false;
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string = firebaseConfig.projectId
): Promise<{ uid: string; email?: string }> {
  const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`,
  });

  if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
    throw new Error('Invalid Firebase token subject.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
  };
}

export function createDefaultWsAuthVerifier(options?: {
  projectId?: string;
  appUrl?: string;
  allowUnauthenticatedLocalWs?: boolean;
}): WsAuthVerifier {
  const projectId = options?.projectId ?? firebaseConfig.projectId;
  const appUrl = options?.appUrl ?? process.env.APP_URL;
  const allowLocalFallback =
    options?.allowUnauthenticatedLocalWs ??
    (process.env.ALLOW_UNAUTHENTICATED_WS === 'true' &&
      process.env.NODE_ENV !== 'production');

  return async ({ originHeader, hostHeader, token }) => {
    if (!isAllowedWsOrigin(originHeader, hostHeader, appUrl)) {
      return {
        authorized: false,
        status: 403,
        error: 'Cross-origin WebSocket connection rejected.',
      };
    }

    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken) {
      if (allowLocalFallback) {
        return {
          authorized: true,
          uid: 'local-preview-guest',
        };
      }
      return {
        authorized: false,
        status: 401,
        error: 'Sign in with Google is required before opening a Gemini Live session.',
      };
    }

    try {
      const verified = await verifyFirebaseIdToken(cleanToken, projectId);
      return {
        authorized: true,
        uid: verified.uid,
        email: verified.email,
      };
    } catch {
      return {
        authorized: false,
        status: 401,
        error: 'Invalid or expired authentication token for Gemini Live session.',
      };
    }
  };
}
