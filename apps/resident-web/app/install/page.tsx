import type { Metadata } from 'next';
import { InstallPage } from '@amigo/web-core/install';

export const metadata: Metadata = {
  title: 'Get the Amigo app',
  description:
    'Add Amigo to your phone’s home screen. Works on Android and iPhone, no app store needed.',
};

const OFFICE_URL = process.env.ADMIN_WEB_URL ?? 'http://localhost:3001';
const JOBS_URL = process.env.PROVIDER_WEB_URL ?? 'http://localhost:3002';

export default function Install() {
  return (
    <InstallPage
      appName="Amigo"
      shortName="Amigo"
      icon="/icon.svg"
      lead="Report problems, follow repairs, sort out parking and read society notices. Amigo runs in your phone’s browser, and you can add it to your home screen so it opens like any other app."
      shareText="Our society is on Amigo. Get the app here:"
      shareLabel="Share with your neighbours"
      otherApps={[
        {
          name: 'Amigo Society Office',
          who: 'For the committee and office staff.',
          href: `${OFFICE_URL}/install`,
          icon: '/apps/office.svg',
        },
        {
          name: 'Amigo Jobs',
          who: 'For plumbers, electricians and other helpers working in your society.',
          href: `${JOBS_URL}/install`,
          icon: '/apps/jobs.svg',
        },
      ]}
    />
  );
}
