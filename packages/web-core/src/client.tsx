'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Field, Icon, Notice, Spinner, TextInput, type IconName } from '@amigo/ui';
import { safeNextPath } from '@amigo/shared';
import { TEXT_SIZE_KEY } from './boot';
import { LanguageSwitch, useT } from './i18n';

// ───────────────────────── API client (browser → same-origin proxy) ─────────────────────────

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: unknown[] = [],
  ) {
    super(message);
  }
  /** First retry-after hint from a 429, if any. */
  get retryAfter(): number | undefined {
    const d = this.details[0] as { retry_after_seconds?: number } | undefined;
    return d?.retry_after_seconds;
  }
}

interface Envelope<T> {
  success: boolean;
  data: T;
  meta?: { request_id?: string; next_cursor?: string | null };
  error?: { code: string; message: string; details?: unknown[] };
}

async function request<T>(
  path: string,
  opts: {
    method?: string;
    body?: unknown;
    societyId?: string;
    raw?: boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<Envelope<T>> {
  const prefix = opts.raw ? '/api/auth' : '/api/proxy';
  let res: Response;
  try {
    res = await fetch(`${prefix}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        'x-amigo-csrf': '1',
        ...(opts.societyId ? { 'x-society-id': opts.societyId } : {}),
        ...opts.headers,
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'You appear to be offline. Check your connection and try again.',
    );
  }
  const json = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || !json?.success) {
    if (res.status === 401 && !opts.raw && typeof window !== 'undefined') {
      window.location.assign(
        `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`,
      );
    }
    throw new ApiError(
      res.status,
      json?.error?.code ?? 'ERROR',
      json?.error?.message ?? 'Something went wrong. Please try again.',
      json?.error?.details,
    );
  }
  return json;
}

export const api = {
  get: <T,>(path: string, societyId?: string) =>
    request<T>(path, { societyId }).then((r) => r.data),
  page: <T,>(path: string, societyId?: string) =>
    request<T[]>(path, { societyId }).then((r) => ({
      items: r.data,
      nextCursor: r.meta?.next_cursor ?? null,
    })),
  post: <T,>(path: string, body?: unknown, societyId?: string, headers?: Record<string, string>) =>
    request<T>(path, { method: 'POST', body: body ?? {}, societyId, headers }).then((r) => r.data),
  patch: <T,>(path: string, body: unknown, societyId?: string) =>
    request<T>(path, { method: 'PATCH', body, societyId }).then((r) => r.data),
  del: <T,>(path: string, societyId?: string) =>
    request<T>(path, { method: 'DELETE', societyId }).then((r) => r.data),
};

export const authApi = {
  requestOtp: (mobile: string) =>
    request<{ resend_in_seconds: number; expires_in_seconds: number }>('/otp/request', {
      method: 'POST',
      body: { mobile },
      raw: true,
    }).then((r) => r.data),
  verifyOtp: (mobile: string, otp: string) =>
    request<{ user: { id: string; name: string | null; is_new: boolean } }>('/otp/verify', {
      method: 'POST',
      body: { mobile, otp },
      raw: true,
    }).then((r) => r.data),
  logout: () => request('/logout', { method: 'POST', body: {}, raw: true }),
};

// ───────────────────────── data hooks ─────────────────────────

export function useApi<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data?: T; error?: ApiError; loading: boolean }>({
    loading: true,
  });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: undefined }));
    try {
      setState({ data: await loaderRef.current(), loading: false });
    } catch (e) {
      setState({
        error: e instanceof ApiError ? e : new ApiError(0, 'ERROR', 'Something went wrong.'),
        loading: false,
      });
    }
  }, []);
  useEffect(() => {
    void reload();
  }, deps);
  return { ...state, reload };
}

export interface MeResponse {
  user: {
    id: string;
    mobile: string;
    name: string | null;
    email: string | null;
    is_platform_admin: boolean;
  };
  memberships: {
    society: {
      id: string;
      name: string;
      code: string;
      city: string | null;
      timezone: string;
      status: string;
    };
    membership: {
      id: string;
      role: string;
      status: string;
      relationship: string | null;
      flat: {
        id: string;
        flat_number: string;
        floor_number: number;
        building: { id: string; name: string; code: string };
      } | null;
    };
  }[];
}

export const useMe = () => useApi(() => api.get<MeResponse>('/auth/me'));

const SOCIETY_KEY = 'amigo.societyId';
/** A notification's society takes precedence; callers validate it against active memberships. */
export const getStoredSociety = () => {
  if (typeof window === 'undefined') return null;
  const linked = new URLSearchParams(window.location.search).get('society');
  if (linked) return linked;
  try {
    return window.localStorage.getItem(SOCIETY_KEY);
  } catch {
    return null;
  }
};
export const storeSociety = (id: string) => window.localStorage.setItem(SOCIETY_KEY, id);

// ───────────────────────── login form ─────────────────────────

/** Two-step mobile + OTP sign-in used by every app. On success the BFF has set httpOnly cookies. */
/** Shows "98222 22222" the way people write Indian mobile numbers. */
const spaced = (digits: string) => `${digits.slice(0, 5)} ${digits.slice(5)}`;

export interface LoginFormProps {
  title: string;
  subtitle: string;
  /** Square app icon shown above the title. */
  icon?: string;
  /** The public demo account for this app, when the deployment is a demo. */
  demo?: { mobile: string; code: string } | null;
  /** Extra content shown beside the form on wide screens, and below it on phones. */
  aside?: ReactNode;
  /** Link to this app's install page. */
  installHref?: string;
}

export function LoginForm({ title, subtitle, icon, demo, aside, installHref }: LoginFormProps) {
  const t = useT();
  const router = useRouter();
  const [step, setStep] = useState<'mobile' | 'otp'>('mobile');
  const [digits, setDigits] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const mobile = `+91${digits}`;
  const mobileValid = /^[6-9]\d{9}$/.test(digits);
  const demoDigits = demo?.mobile.replace(/^\+91/, '') ?? null;
  const isDemo = demoDigits !== null && digits === demoDigits;

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function sendCodeTo(number: string) {
    if (!/^[6-9]\d{9}$/.test(number) || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await authApi.requestOtp(`+91${number}`);
      setCooldown(r.resend_in_seconds);
      // The demo code is public, so fill it in: one less thing to type.
      setOtp(demo && number === demoDigits ? demo.code : '');
      setStep('otp');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RATE_LIMITED' && err.retryAfter) {
        setError(
          t('Please wait {n} seconds before asking for another code.', { n: err.retryAfter }),
        );
        setCooldown(err.retryAfter);
        if (step === 'mobile') setStep('otp');
      } else {
        setError(err instanceof ApiError ? err.message : t('Something went wrong.'));
      }
    } finally {
      setBusy(false);
    }
  }

  function sendCode(e?: FormEvent) {
    e?.preventDefault();
    void sendCodeTo(digits);
  }

  function startDemo() {
    if (!demoDigits) return;
    setDigits(demoDigits);
    void sendCodeTo(demoDigits);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (otp.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.verifyOtp(mobile, otp);
      // Read at submit time (not via useSearchParams) so the form is server-rendered and shows instantly.
      const next = new URLSearchParams(window.location.search).get('next');
      router.replace(safeNextPath(next));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Something went wrong.'));
      setBusy(false);
    }
  }

  return (
    <main className={`login${aside ? ' login-split' : ''}`}>
      <div className="login-main stack">
        <header className="login-head">
          {icon && <img className="login-icon" src={icon} alt="" width={64} height={64} />}
          <h1>{t(title)}</h1>
          <p className="muted">{t(subtitle)}</p>
        </header>
        <Card>
          {step === 'mobile' ? (
            <form className="stack" onSubmit={sendCode} noValidate>
              <Field label={t('Mobile number')}>
                <div className="input-group">
                  <span className="prefix">+91</span>
                  <TextInput
                    className="input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="98765 43210"
                    maxLength={10}
                    value={digits}
                    onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    autoFocus={!demo}
                    aria-label={t('Mobile number')}
                  />
                </div>
              </Field>
              {error && <Notice tone="error">{error}</Notice>}
              <Button block type="submit" disabled={!mobileValid || busy}>
                {busy ? <Spinner /> : t('Send code')}
              </Button>
              <p className="muted login-fine">
                {t.rich(
                  'We send a 6-digit code to this number by SMS. By continuing you agree to the {terms} and {privacy}.',
                  {
                    terms: <a href="/terms">{t('Terms')}</a>,
                    privacy: <a href="/privacy">{t('Privacy Policy')}</a>,
                  },
                )}
              </p>
            </form>
          ) : (
            <form className="stack" onSubmit={verify} noValidate>
              <p>
                {isDemo ? t('Demo account') : t('Enter the 6-digit code sent to')}{' '}
                <strong>+91 {spaced(digits)}</strong>.
              </p>
              <Field label={t('One-time code')}>
                <TextInput
                  className="input otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  autoFocus
                  aria-label={t('One-time code')}
                />
              </Field>
              {isDemo && (
                <p className="muted">{t('The demo code is filled in for you. No SMS is sent.')}</p>
              )}
              {error && <Notice tone="error">{error}</Notice>}
              <Button block type="submit" disabled={otp.length !== 6 || busy}>
                {busy ? <Spinner /> : t('Verify and continue')}
              </Button>
              <div className="row between">
                <Button
                  type="button"
                  variant="link"
                  onClick={() => {
                    setStep('mobile');
                    setError(null);
                  }}
                >
                  {t('Change number')}
                </Button>
                {!isDemo && (
                  <Button
                    type="button"
                    variant="link"
                    disabled={cooldown > 0 || busy}
                    onClick={() => sendCode()}
                  >
                    {cooldown > 0 ? t('Resend in {n}s', { n: cooldown }) : t('Resend code')}
                  </Button>
                )}
              </div>
            </form>
          )}
        </Card>
        {demo && demoDigits && step === 'mobile' && (
          <section className="demo-pass" aria-labelledby="demo-pass-title">
            <div className="demo-pass-text">
              <h2 id="demo-pass-title">{t('Just looking around?')}</h2>
              <p>
                {t(
                  'Sign in to the demo society. Nothing you do there is real, and no SMS is sent.',
                )}
              </p>
              <dl>
                <div>
                  <dt>{t('Mobile')}</dt>
                  <dd>+91 {spaced(demoDigits)}</dd>
                </div>
                <div>
                  <dt>{t('Code')}</dt>
                  <dd>{demo.code}</dd>
                </div>
              </dl>
            </div>
            <Button variant="secondary" block disabled={busy} onClick={startDemo}>
              {t('Use the demo account')}
            </Button>
          </section>
        )}
        <LanguageSwitch />
        {installHref && (
          <a className="login-install" href={installHref}>
            <Icon name="phone" size={20} />
            <span>{t('Get the app on your phone')}</span>
          </a>
        )}
      </div>
      {aside && <aside className="login-aside">{aside}</aside>}
    </main>
  );
}

/** The "what you can do here" list shown beside the sign-in form. */
export function LoginFeatures({
  title,
  items,
}: {
  title: string;
  items: { icon: IconName; title: string; text: string }[];
}) {
  const t = useT();
  return (
    <>
      <h2>{t(title)}</h2>
      <ul className="login-features">
        {items.map((i) => (
          <li key={i.title}>
            <span className="login-feature-icon">
              <Icon name={i.icon} size={22} />
            </span>
            <span>
              <strong>{t(i.title)}</strong>
              {t(i.text)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function LogoutButton() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      small
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await authApi.logout().catch(() => null);
        window.location.assign('/login');
      }}
    >
      {t('Log out')}
    </Button>
  );
}

// ---------------------------------------------------------------- text size

const TEXT_SIZES = [
  { value: 'normal', label: 'Normal', sample: 15 },
  { value: 'large', label: 'Larger', sample: 18 },
  { value: 'xlarge', label: 'Largest', sample: 21 },
] as const;
type TextSize = (typeof TEXT_SIZES)[number]['value'];

/** Lets the person make all text in this app bigger. Saved on this device only. */
export function TextSizeControl() {
  const t = useT();
  const [size, setSize] = useState<TextSize>('normal');
  useEffect(() => {
    const saved = window.localStorage.getItem(TEXT_SIZE_KEY) as TextSize | null;
    if (saved && TEXT_SIZES.some((t) => t.value === saved)) setSize(saved);
  }, []);
  const choose = (v: TextSize) => {
    setSize(v);
    window.localStorage.setItem(TEXT_SIZE_KEY, v);
    if (v === 'normal') delete document.documentElement.dataset.textSize;
    else document.documentElement.dataset.textSize = v;
  };
  return (
    <div className="text-size" role="radiogroup" aria-label={t('Text size')}>
      {TEXT_SIZES.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={size === opt.value}
          className="text-size-option"
          onClick={() => choose(opt.value)}
        >
          <span aria-hidden="true" style={{ fontSize: opt.sample, fontWeight: 800 }}>
            {'A'}
          </span>
          <span>{t(opt.label)}</span>
        </button>
      ))}
    </div>
  );
}
