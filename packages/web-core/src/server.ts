/**
 * Server-side session layer for the Next apps (a small backend-for-frontend).
 * Tokens live ONLY in httpOnly cookies, so page JavaScript (and any XSS) can never read them.
 * The browser talks to same-origin /api/auth/* and /api/proxy/*; this code talks to the real API.
 */
import { NextRequest, NextResponse, connection } from 'next/server';

const apiUrl = () => (process.env.API_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');

/** Cookies are shared across ports on localhost, so each app gets its own names. */
export const cookieNames = (app: string) => ({
  access: `amigo_${app}_at`,
  refresh: `amigo_${app}_rt`,
});

interface TokenPair {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

const REFRESH_COOKIE_SECONDS = 60 * 24 * 3600;

function setSession(res: NextResponse, app: string, pair: TokenPair) {
  const names = cookieNames(app);
  const base = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
  res.cookies.set(names.access, pair.access_token, { ...base, maxAge: pair.expires_in });
  res.cookies.set(names.refresh, pair.refresh_token, { ...base, maxAge: REFRESH_COOKIE_SECONDS });
}

function clearSession(res: NextResponse, app: string) {
  const names = cookieNames(app);
  res.cookies.delete(names.access);
  res.cookies.delete(names.refresh);
}

function forwardHeaders(
  req: NextRequest,
  extra: Record<string, string> = {},
): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json', ...extra };
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) h['x-forwarded-for'] = fwd; // so per-IP rate limits see the real client (self-hosted, TRUST_PROXY)
  // On Vercel the header is rewritten again in front of the API, so also pass the visitor's IP explicitly,
  // vouched for by the shared secret. Vercel sets x-real-ip / x-forwarded-for itself, so they can be trusted here.
  const secret = process.env.BFF_SECRET;
  const ip = (req.headers.get('x-real-ip') ?? fwd?.split(',')[0])?.trim();
  if (secret && ip) {
    h['x-amigo-bff'] = secret;
    h['x-amigo-client-ip'] = ip;
  }
  const key = req.headers.get('idempotency-key');
  if (key) h['idempotency-key'] = key; // lets a retried submission return the original result
  const ua = req.headers.get('user-agent');
  if (ua) h['user-agent'] = ua;
  return h;
}

interface ApiJson {
  success?: boolean;
  data?: unknown;
  error?: unknown;
  meta?: unknown;
}

async function callApi(
  path: string,
  init: RequestInit,
): Promise<{ status: number; json: ApiJson | null }> {
  const res = await fetch(`${apiUrl()}${path}`, { ...init, cache: 'no-store' });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

const unavailable = () =>
  NextResponse.json(
    {
      success: false,
      error: {
        code: 'API_UNAVAILABLE',
        message: 'Service is temporarily unavailable. Please try again.',
        details: [],
      },
    },
    { status: 503 },
  );

// ---- single-flight refresh: parallel requests with an expired token share ONE refresh call ----
// (Two refreshes with the same token would look like token theft and sign the user out.)
const inflight = new Map<string, Promise<TokenPair | null>>();

function refreshOnce(req: NextRequest, refreshToken: string): Promise<TokenPair | null> {
  let p = inflight.get(refreshToken);
  if (!p) {
    p = callApi('/auth/token/refresh', {
      method: 'POST',
      headers: forwardHeaders(req),
      body: JSON.stringify({ refresh_token: refreshToken }),
    })
      .then((r) => (r.status === 200 && r.json?.success ? (r.json.data as TokenPair) : null))
      .catch(() => null)
      .finally(() => setTimeout(() => inflight.delete(refreshToken), 5000));
    inflight.set(refreshToken, p);
  }
  return p;
}

export function createAuthRoutes(app: string) {
  const names = cookieNames(app);

  return {
    async otpRequest(req: NextRequest) {
      try {
        const body = await req.text();
        const r = await callApi('/auth/otp/request', {
          method: 'POST',
          headers: forwardHeaders(req),
          body,
        });
        return NextResponse.json(r.json, { status: r.status });
      } catch {
        return unavailable();
      }
    },

    async otpVerify(req: NextRequest) {
      try {
        const body = await req.text();
        const r = await callApi('/auth/otp/verify', {
          method: 'POST',
          headers: forwardHeaders(req),
          body,
        });
        if (r.status !== 200 || !r.json?.success)
          return NextResponse.json(r.json, { status: r.status });
        const { user, ...tokens } = r.json.data as { user: unknown } & TokenPair;
        // The browser gets the user, never the tokens.
        const res = NextResponse.json({ success: true, data: { user }, meta: r.json.meta });
        setSession(res, app, tokens as TokenPair);
        return res;
      } catch {
        return unavailable();
      }
    },

    async logout(req: NextRequest) {
      const refresh = req.cookies.get(names.refresh)?.value;
      if (refresh) {
        await callApi('/auth/logout', {
          method: 'POST',
          headers: forwardHeaders(req),
          body: JSON.stringify({ refresh_token: refresh }),
        }).catch(() => null);
      }
      const res = NextResponse.json({ success: true, data: {} });
      clearSession(res, app);
      return res;
    },

    /** Authenticated pass-through to the API. Adds the bearer token and transparently refreshes it once. */
    async proxy(req: NextRequest, path: string[]) {
      const method = req.method.toUpperCase();
      // Cross-site pages cannot set a custom header without a CORS preflight, so this blocks CSRF.
      if (method !== 'GET' && req.headers.get('x-amigo-csrf') !== '1') {
        return NextResponse.json(
          { success: false, error: { code: 'FORBIDDEN', message: 'Request blocked', details: [] } },
          { status: 403 },
        );
      }

      const url = `${apiUrl()}/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
      const body = method === 'GET' || method === 'HEAD' ? undefined : await req.text();
      const societyId = req.headers.get('x-society-id');

      let access = req.cookies.get(names.access)?.value;
      const refresh = req.cookies.get(names.refresh)?.value;
      let rotated: TokenPair | null = null;

      const send = (token: string | undefined) =>
        fetch(url, {
          method,
          cache: 'no-store',
          headers: forwardHeaders(req, {
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(societyId ? { 'x-society-id': societyId } : {}),
          }),
          body,
        });

      try {
        if (!access && refresh) {
          rotated = await refreshOnce(req, refresh);
          access = rotated?.access_token;
        }
        let upstream = await send(access);
        if (upstream.status === 401 && refresh && !rotated) {
          rotated = await refreshOnce(req, refresh);
          if (rotated) upstream = await send(rotated.access_token);
        }

        const text = await upstream.text();
        const res = new NextResponse(text, {
          status: upstream.status,
          headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
        });
        if (rotated) setSession(res, app, rotated);
        else if (upstream.status === 401 && refresh) clearSession(res, app); // refresh failed: session is over
        return res;
      } catch {
        return unavailable();
      }
    },
  };
}

export interface DemoLogin {
  mobile: string;
  code: string;
}

/**
 * The public demo number and code for this app, or null when the API is not a demo (the normal case).
 * Read per request, so switching DEMO_ACCOUNTS on the API needs no web redeploy. Never throws: a slow or
 * unreachable API just hides the demo panel.
 */
export async function getDemoLogin(
  app: 'resident' | 'admin' | 'provider',
): Promise<DemoLogin | null> {
  await connection();
  try {
    const res = await fetch(`${apiUrl()}/auth/demo`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      data?: { enabled: boolean; code?: string; accounts?: { app: string; mobile: string }[] };
    };
    const d = body.data;
    const account = d?.enabled ? d.accounts?.find((a) => a.app === app) : undefined;
    return account && d?.code ? { mobile: account.mobile, code: d.code } : null;
  } catch {
    return null;
  }
}
