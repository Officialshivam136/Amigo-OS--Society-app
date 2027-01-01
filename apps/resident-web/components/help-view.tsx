'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon, type IconName } from '@amigo/ui';
import { TextSizeControl } from '@amigo/web-core/client';
import { useT } from '@amigo/web-core/i18n';

interface Feature {
  href: string;
  icon: IconName;
  title: string;
  text: string;
}

/** Every resident feature, in plain words, grouped by what the person wants to do. */
const GROUPS: { title: string; items: Feature[] }[] = [
  {
    title: 'Something is broken or wrong',
    items: [
      {
        href: '/report',
        icon: 'plus',
        title: 'Report a problem',
        text: 'Leaks, lights, lifts, cleaning, security and anything else in your flat or the building.',
      },
      {
        href: '/requests',
        icon: 'requests',
        title: 'See my requests',
        text: 'Where each problem stands, messages from the office, and confirming it is fixed.',
      },
    ],
  },
  {
    title: 'Parking',
    items: [
      {
        href: '/parking/report',
        icon: 'parkingSign',
        title: 'Report a parking problem',
        text: 'A car blocking yours, a dispute over your slot, a vehicle in a no-parking area, or damage to your car.',
      },
      {
        href: '/parking',
        icon: 'car',
        title: 'My slot and vehicles',
        text: 'See the slot given to your flat, and add or remove your cars and bikes.',
      },
    ],
  },
  {
    title: 'Help at home',
    items: [
      {
        href: '/services/new',
        icon: 'wrench',
        title: 'Book a plumber, electrician or other service',
        text: 'Only people your society has checked and approved.',
      },
      {
        href: '/services',
        icon: 'clock',
        title: 'My bookings',
        text: 'Approve the price, see who is coming, and confirm when the work is done.',
      },
    ],
  },
  {
    title: 'A problem with a neighbour',
    items: [
      {
        href: '/neighbour/new',
        icon: 'shield',
        title: 'Raise a private complaint',
        text: 'Noise, leaks from their flat, pets and similar. Your neighbour is never told it was you.',
      },
      {
        href: '/neighbour',
        icon: 'requests',
        title: 'My private complaints',
        text: 'Follow what the society is doing about it.',
      },
    ],
  },
  {
    title: 'News from the society',
    items: [
      {
        href: '/notices',
        icon: 'megaphone',
        title: 'Notices',
        text: 'Water cuts, repairs, meetings and events posted by the society office. New ones also come as an alert.',
      },
    ],
  },
  {
    title: 'Your account',
    items: [
      {
        href: '/notifications',
        icon: 'bell',
        title: 'Alerts',
        text: 'Every update about your requests, bookings and complaints.',
      },
      {
        href: '/profile',
        icon: 'user',
        title: 'Profile and phone alerts',
        text: 'Your details, and turning on alerts that pop up on this phone.',
      },
      {
        href: '/join',
        icon: 'home',
        title: 'Add another home',
        text: 'Own or rent a flat in another society? Join it with its invitation code.',
      },
    ],
  },
];

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    q: 'How do I report a problem?',
    a: (
      <>
        Tap <strong>Report a problem</strong> on the Home screen. Choose what kind of problem it is,
        write a short title, say where it is and how urgent it is. A photo helps the office a lot.
        You get a reference number (like CMP-000014) to quote if you call the office.
      </>
    ),
  },
  {
    q: 'How will I know what is happening?',
    a: (
      <>
        Open <strong>Requests</strong> at the bottom of the screen. Each request shows every step.
        You also get an alert in <strong>Alerts</strong> whenever something changes. To get alerts
        even when the app is closed, go to <Link href="/profile">Profile</Link> and turn on phone
        alerts.
      </>
    ),
  },
  {
    q: 'The office says it is fixed, but it is not.',
    a: (
      <>
        Open the request and tap <strong>No, reopen it</strong>, then say what is still wrong. If it
        is fixed, tap <strong>Yes, it is fixed</strong> and give a rating so the office knows.
      </>
    ),
  },
  {
    q: 'How does booking a service work?',
    a: (
      <>
        Choose the service and describe the job. The society office picks one of its approved
        providers. The provider sends you a price, and nothing is done until you tap{' '}
        <strong>Approve</strong>. When the work is finished, tap <strong>Yes, it is done</strong>{' '}
        and rate them.
      </>
    ),
  },
  {
    q: 'Will my neighbour know I complained?',
    a: (
      <>
        No. Private complaints are seen only by the few people your society has chosen to handle
        them. If you choose <strong>Anonymous</strong>, even they do not see your name.
      </>
    ),
  },
  {
    q: 'The writing is too small.',
    a: <>Choose a bigger size just below. It changes the whole app on this phone.</>,
  },
];

export function HelpView() {
  const t = useT();
  return (
    <div className="page stack help">
      <div>
        <h1>{t('Help')}</h1>
        <p className="muted">{t('Everything you can do in Amigo. Tap any line to go there.')}</p>
      </div>

      {GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2>{g.title}</h2>
          <ul className="feature-list">
            {g.items.map((f) => (
              <li key={f.href}>
                <Link href={f.href} className="feature-row">
                  <span className="status-icon">
                    <Icon name={f.icon} size={20} />
                  </span>
                  <span className="grow">
                    <strong>{f.title}</strong>
                    <span className="muted">{f.text}</span>
                  </span>
                  <Icon name="chevron" size={18} className="status-chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section aria-labelledby="text-size">
        <h2 id="text-size">{t('Text size')}</h2>
        <TextSizeControl />
      </section>

      <section aria-labelledby="faq">
        <h2 id="faq">{t('Questions people ask')}</h2>
        <div className="faq">
          {QUESTIONS.map((x) => (
            <details key={x.q}>
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
        </div>
      </section>

      <p className="muted">
        {t(
          'Still stuck? Call or visit your society office and quote the reference number shown on your request.',
        )}
      </p>
    </div>
  );
}
