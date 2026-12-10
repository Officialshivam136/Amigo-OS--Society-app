'use client';

import Link from 'next/link';
import { Icon, type IconName } from '@amigo/ui';
import { TextSizeControl } from '@amigo/web-core/client';
import { InstallPanel } from '@amigo/web-core/install';
import { useAdmin } from './admin-shell';

interface Task {
  href: string;
  icon: IconName;
  title: string;
  /** Plain steps, in order. */
  steps: string[];
}
type Role = 'SOCIETY_ADMIN' | 'MAINTENANCE_STAFF' | 'SECURITY';

/** Every office task, written as "how do I…", with the steps on the screen it links to. */
const GROUPS: { title: string; roles: Role[]; tasks: Task[] }[] = [
  {
    title: 'Knowing what is going on',
    roles: ['SOCIETY_ADMIN'],
    tasks: [
      {
        href: '/activity',
        icon: 'activity',
        title: 'See every update in the society',
        steps: [
          'Open Society activity in the menu. It lists everything that happened, newest first.',
          'Use the chips to see only complaints, parking, home services, members, or notices and setup.',
          'Tap any line to open that complaint, report, booking or person.',
        ],
      },
      {
        href: '/reports',
        icon: 'chart',
        title: 'See reports and download them',
        steps: [
          'Open Reports in the menu and pick a period: the last 7, 30 or 90 days, this year, or your own dates.',
          'Choose Complaints, Parking, Home services or Residents.',
          'Point at a column in a chart to see its numbers, or open "Show as a table".',
          'Tap Download CSV beside any table to open it in Excel or Google Sheets.',
        ],
      },
    ],
  },
  {
    title: 'Telling everyone',
    roles: ['SOCIETY_ADMIN'],
    tasks: [
      {
        href: '/announcements',
        icon: 'megaphone',
        title: 'Post a notice for all residents',
        steps: [
          'Open Notice board in the menu.',
          'Write a short heading and the message. Tick Important to keep it at the top.',
          'Optionally choose "Show until" so it disappears by itself after that day.',
          'Tap Post notice. Every resident gets an alert and sees it on their home screen.',
          'To correct it, tap Edit (no second alert is sent). To remove it, tap Take down.',
        ],
      },
    ],
  },
  {
    title: 'Getting residents in',
    roles: ['SOCIETY_ADMIN'],
    tasks: [
      {
        href: '/structure',
        icon: 'building',
        title: 'Add buildings and flats',
        steps: [
          'Add each building or tower with a name and short code.',
          'Then fill in the floors and flats per floor, and tap Generate.',
        ],
      },
      {
        href: '/invitations',
        icon: 'mail',
        title: 'Invite residents',
        steps: [
          'Create an invitation code. You can tie it to one flat, or leave it open for any flat.',
          'Share the code with residents by WhatsApp, a notice or in person.',
          'They enter it in the resident app and pick their flat.',
        ],
      },
      {
        href: '/members',
        icon: 'userPlus',
        title: 'Approve people who asked to join',
        steps: [
          'Open Members. "Waiting for approval" lists everyone who used a code.',
          'Check the flat and name, then tap Approve or Reject.',
        ],
      },
    ],
  },
  {
    title: 'Complaints',
    roles: ['SOCIETY_ADMIN'],
    tasks: [
      {
        href: '/complaints',
        icon: 'requests',
        title: 'Assign a complaint to staff',
        steps: [
          'Open Complaints and tap "Needs assigning".',
          'Open a complaint, choose a person under "Assign to" and tap Assign.',
          'The resident gets an alert at every step.',
        ],
      },
      {
        href: '/complaints',
        icon: 'clock',
        title: 'Chase late complaints',
        steps: [
          'Tap "Overdue" on the Complaints page.',
          'Each one shows who has it and when it was due.',
        ],
      },
      {
        href: '/settings',
        icon: 'gear',
        title: 'Change categories and response times',
        steps: [
          'Open Settings.',
          'Set how fast each urgency level must be handled, and add or hide categories.',
        ],
      },
    ],
  },
  {
    title: 'Your assigned work',
    roles: ['MAINTENANCE_STAFF'],
    tasks: [
      {
        href: '/complaints',
        icon: 'requests',
        title: 'See and update the jobs given to you',
        steps: [
          'Open My assignments.',
          'Open a job, read the details and photos, and change its status as you work.',
          'Write in Messages and notes if you need something from the resident.',
        ],
      },
    ],
  },
  {
    title: 'Parking',
    roles: ['SOCIETY_ADMIN', 'SECURITY'],
    tasks: [
      {
        href: '/parking',
        icon: 'car',
        title: 'Handle a parking report',
        steps: [
          'Open Parking. New reports are at the top.',
          'Open one, assign it to security, and update it until it is resolved.',
        ],
      },
      {
        href: '/parking',
        icon: 'parkingSign',
        title: 'Deal with parking disputes and no-parking cases',
        steps: [
          'Open Parking. The chips at the top show No-parking area, Slot disputes, Vehicle damage and Blocked cars, each with how many are open.',
          'Tap one to see only those reports, then open a report and assign it to security.',
          'Open disputes also appear under Needs your action on the dashboard.',
        ],
      },
      {
        href: '/parking/vehicles',
        icon: 'parkingSign',
        title: 'Find whose vehicle it is',
        steps: ['Open Vehicle lookup and type the number plate.'],
      },
      {
        href: '/parking/slots',
        icon: 'grid',
        title: 'Create and allocate parking slots',
        steps: [
          'Open Parking, then Slots.',
          'Add slots in a range (for example B1-001 to B1-040).',
          'Pick a flat next to each slot to allocate it.',
        ],
      },
    ],
  },
  {
    title: 'Home services',
    roles: ['SOCIETY_ADMIN'],
    tasks: [
      {
        href: '/services/providers',
        icon: 'users',
        title: 'Add and approve service providers',
        steps: [
          'Open Home services, then Providers, and tap "Add a provider".',
          'Open the provider, check their documents, mark them Verified and make them active.',
          'Only verified, active providers can be given jobs.',
        ],
      },
      {
        href: '/services',
        icon: 'wrench',
        title: 'Give a booking to a provider',
        steps: [
          'Open Home services and tap "Needs a provider".',
          'Open a booking, choose an approved provider and tap Assign.',
        ],
      },
    ],
  },
  {
    title: 'Private neighbour complaints',
    roles: ['SOCIETY_ADMIN'],
    tasks: [
      {
        href: '/neighbour',
        icon: 'shield',
        title: 'Handle a private case',
        steps: [
          'Only people named as case handlers can open these.',
          'Open Private cases. New cases wait in the Intake queue.',
          'Open one, assign it to a handler, and update it until it is resolved.',
          'The neighbour is never shown who complained.',
        ],
      },
    ],
  },
];

export function AdminHelp() {
  const { role } = useAdmin();
  const groups = GROUPS.filter((g) => g.roles.includes(role as Role));

  return (
    <div className="stack help" style={{ maxWidth: 880 }}>
      <div>
        <h1>Help</h1>
        <p className="muted">
          Everything you can do here, step by step. Tap a task to go straight to it.
        </p>
      </div>

      {groups.map((g) => (
        <section key={g.title} className="panel help-group" aria-label={g.title}>
          <h2>{g.title}</h2>
          <ul className="task-list">
            {g.tasks.map((t) => (
              <li key={t.title}>
                <Link href={t.href} className="task">
                  <span className="todo-icon task-icon">
                    <Icon name={t.icon} size={20} />
                  </span>
                  <span className="grow">
                    <strong>{t.title}</strong>
                    <ol>
                      {t.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  </span>
                  <Icon name="chevron" size={18} className="todo-chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <InstallPanel appName="Amigo Office" className="panel stack" />
      <section className="panel" aria-labelledby="ts">
        <h2 id="ts">Text size</h2>
        <p className="muted">Make the writing bigger everywhere in this app, on this device.</p>
        <TextSizeControl />
      </section>

      <section className="panel" aria-labelledby="alerts">
        <h2 id="alerts">Alerts</h2>
        <p>
          The bell shows everything that needs you: new complaints, reports and replies.{' '}
          <Link href="/notifications">Open alerts</Link>
        </p>
      </section>
    </div>
  );
}
