'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Icon, type IconName } from '@amigo/ui';
import { useT } from './i18n';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
declare global {
  interface Window {
    __amigoInstall?: InstallEvent | null;
  }
}

/**
 * installed: already opened from the home screen.
 * prompt:    the browser offers one-tap install (Chrome, Edge, Samsung Internet on Android and desktop).
 * ios:       iPhone or iPad: Safari's Share menu, then "Add to Home Screen".
 * manual:    any other browser: its menu has "Install app" or "Add to Home screen".
 */
export type InstallState = 'loading' | 'installed' | 'prompt' | 'ios' | 'manual';

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function useInstall() {
  const [state, setState] = useState<InstallState>('loading');
  const read = useCallback(() => {
    if (isStandalone()) setState('installed');
    else if (window.__amigoInstall) setState('prompt');
    else setState(isIos() ? 'ios' : 'manual');
  }, []);

  useEffect(() => {
    read();
    window.addEventListener('amigo-installable', read);
    window.addEventListener('amigo-installed', read);
    return () => {
      window.removeEventListener('amigo-installable', read);
      window.removeEventListener('amigo-installed', read);
    };
  }, [read]);

  const install = useCallback(async () => {
    const e = window.__amigoInstall;
    if (!e) return 'unavailable' as const;
    await e.prompt();
    const { outcome } = await e.userChoice;
    // The event can only be used once.
    window.__amigoInstall = null;
    if (outcome === 'accepted') setState('installed');
    else read();
    return outcome;
  }, [read]);

  return { state, install };
}

/** The three taps on an iPhone or iPad, in Safari. */
export function IosSteps() {
  const t = useT();
  return (
    <ol className="install-steps">
      <li>
        <span className="install-step-icon">
          <Icon name="share" size={20} />
        </span>
        <span>
          In <strong>{t('Safari')}</strong>, tap the <strong>{t('Share')}</strong> button (the
          square with an arrow).
        </span>
      </li>
      <li>
        <span className="install-step-icon">
          <Icon name="addSquare" size={20} />
        </span>
        <span>
          Scroll down and tap <strong>{t('Add to Home Screen')}</strong>.
        </span>
      </li>
      <li>
        <span className="install-step-icon">
          <Icon name="check" size={20} />
        </span>
        <span>
          Tap <strong>{t('Add')}</strong>. The app icon appears on your home screen.
        </span>
      </li>
    </ol>
  );
}

/** Any Android browser, or a computer. */
export function AndroidSteps() {
  const t = useT();
  return (
    <ol className="install-steps">
      <li>
        <span className="install-step-icon">
          <Icon name="dots" size={20} />
        </span>
        <span>
          In <strong>{t('Chrome')}</strong>, tap the menu (three dots, top right).
        </span>
      </li>
      <li>
        <span className="install-step-icon">
          <Icon name="download" size={20} />
        </span>
        <span>
          Tap <strong>{t('Install app')}</strong> (some phones say{' '}
          <strong>{t('Add to Home screen')}</strong>).
        </span>
      </li>
      <li>
        <span className="install-step-icon">
          <Icon name="check" size={20} />
        </span>
        <span>
          Tap <strong>{t('Install')}</strong>. The app icon appears on your home screen.
        </span>
      </li>
    </ol>
  );
}

/**
 * The right install help for this device: a one-tap button where the browser allows it, otherwise the steps.
 * `compact` hides itself once installed, for use inside the app.
 */
export function InstallCard({ appName, compact }: { appName: string; compact?: boolean }) {
  const { state, install } = useInstall();
  const [showOther, setShowOther] = useState(false);
  if (state === 'loading') return null;
  if (state === 'installed')
    return compact ? null : (
      <p className="install-done">
        <Icon name="check" size={20} /> {appName} is installed on this device. Open it from your
        home screen.
      </p>
    );
  return (
    <div className="install-card">
      {state === 'prompt' && (
        <>
          <p className="install-lead">
            Install {appName} on this device. It opens like any other app, works full screen and can
            send you alerts. It takes almost no space.
          </p>
          <Button block onClick={() => void install()}>
            <Icon name="download" size={20} /> Install the app
          </Button>
        </>
      )}
      {state === 'ios' && (
        <>
          <p className="install-lead">Add {appName} to your home screen in three taps:</p>
          <IosSteps />
        </>
      )}
      {state === 'manual' && (
        <>
          <p className="install-lead">Add {appName} to your home screen in three taps:</p>
          <AndroidSteps />
        </>
      )}
      {!compact && (
        <>
          <button type="button" className="install-other" onClick={() => setShowOther((v) => !v)}>
            {showOther
              ? 'Hide other phones'
              : state === 'ios'
                ? 'Using an Android phone?'
                : 'Using an iPhone?'}
          </button>
          {showOther && (state === 'ios' ? <AndroidSteps /> : <IosSteps />)}
        </>
      )}
    </div>
  );
}

export interface OtherApp {
  name: string;
  /** Who it is for, in a few words. */
  who: string;
  href: string;
  icon: string;
}

/** A phone home screen with this app's icon among the others: what "install" means, without words. */
function HomeScreenMock({ icon, label }: { icon: string; label: string }) {
  return (
    <div className="home-mock" aria-hidden="true">
      <div className="home-mock-screen">
        <div className="home-mock-status">
          <span>10:30</span>
          <span className="home-mock-bars" />
        </div>
        <div className="home-mock-grid">
          {Array.from({ length: 12 }, (_, i) =>
            i === 5 ? (
              <div key={i} className="home-mock-app is-this">
                <img src={icon} alt="" width={52} height={52} />
                <span>{label}</span>
              </div>
            ) : (
              <div key={i} className="home-mock-app">
                <i data-tone={i % 4} />
                <b />
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

const WHY: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'home',
    title: 'Opens in one tap',
    text: 'Right from your home screen, full screen, like any other app.',
  },
  {
    icon: 'bell',
    title: 'Alerts on your phone',
    text: 'Switch on phone alerts inside the app to hear the moment something changes.',
  },
  {
    icon: 'check',
    title: 'Nothing to update',
    text: 'No app store and no downloads to manage. You always have the latest version.',
  },
];

/**
 * The public "get the app" page. Each app has its own, because a phone installs the site it is looking at.
 * On a computer it offers to send the link to the person's phone over WhatsApp instead.
 */
export function InstallPage({
  appName,
  shortName,
  icon,
  lead,
  otherApps = [],
  shareText,
  shareLabel,
}: {
  appName: string;
  shortName: string;
  icon: string;
  lead: string;
  otherApps?: OtherApp[];
  /** Message sent along with the link when someone shares this page. */
  shareText: string;
  /** The share button, e.g. "Share with your neighbours". */
  shareLabel: string;
}) {
  const t = useT();
  const [url, setUrl] = useState('');
  const [onPhone, setOnPhone] = useState(true);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setUrl(`${window.location.origin}/install`);
    setOnPhone(window.matchMedia('(pointer: coarse)').matches);
    setCanShare(typeof navigator.share === 'function');
  }, []);
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${url}`)}`;

  return (
    <main className="install-page">
      <section className="install-hero">
        <HomeScreenMock icon={icon} label={shortName} />
        <div className="install-copy">
          <h1>Get {appName} on your phone</h1>
          <p className="install-intro">{lead}</p>
          <Card className="install-box">
            <InstallCard appName={shortName} />
          </Card>
          {url && !onPhone && (
            <div className="install-send">
              <h2>{t('On a computer?')}</h2>
              <p>
                Open <strong>{url.replace(/^https?:\/\//, '')}</strong> on your phone, or send the
                link to yourself.
              </p>
              <a
                className="btn secondary"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('Send the link on WhatsApp')}
              </a>
            </div>
          )}
        </div>
      </section>

      <section className="install-why">
        <h2>{t('Why add it to your home screen')}</h2>
        <ul>
          {WHY.map((w) => (
            <li key={w.title}>
              <span className="install-why-icon">
                <Icon name={w.icon} size={22} />
              </span>
              <span>
                <strong>{w.title}</strong>
                {w.text}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {otherApps.length > 0 && (
        <section className="install-others">
          <h2>{t('Other Amigo apps')}</h2>
          <ul>
            {otherApps.map((a) => (
              <li key={a.name}>
                <a href={a.href}>
                  <img src={a.icon} alt="" width={48} height={48} />
                  <span>
                    <strong>{a.name}</strong>
                    {a.who}
                  </span>
                  <Icon name="chevron" size={20} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="install-footer">
        {url && (canShare || onPhone) && (
          <Button
            variant="secondary"
            onClick={() => {
              if (canShare)
                void navigator
                  .share({ title: appName, text: shareText, url })
                  .catch(() => undefined);
              else window.open(whatsapp, '_blank', 'noopener');
            }}
          >
            <Icon name="share" size={20} /> {shareLabel}
          </Button>
        )}
        <a href="/login">{t('Already set up? Sign in')}</a>
      </footer>
    </main>
  );
}

/** "Get the app" inside a signed-in app. Hidden once the person is already using the installed app. */
export function InstallPanel({ appName, className }: { appName: string; className: string }) {
  const t = useT();
  const { state } = useInstall();
  if (state === 'loading' || state === 'installed') return null;
  return (
    <section className={className} aria-labelledby="install-panel-title">
      <h2 id="install-panel-title">{t('Get the app')}</h2>
      <InstallCard appName={appName} compact />
      <a className="install-more" href="/install">
        {t('More help with installing')}
      </a>
    </section>
  );
}
