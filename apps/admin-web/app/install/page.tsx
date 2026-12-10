import type { Metadata } from 'next';
import { InstallPage } from '@amigo/web-core/install';

export const metadata: Metadata = {
  title: 'Get the Amigo Society Office app',
  description: 'Add the society office app to your phone or computer. No app store needed.',
};

const RESIDENT_URL = process.env.RESIDENT_WEB_URL ?? 'http://localhost:3000';

export default function Install() {
  return (
    <InstallPage
      appName="Amigo Society Office"
      shortName="Amigo Office"
      icon="/icon.svg"
      lead="Handle complaints, parking, home services and notices from anywhere. Add the office app to your phone, or install it on your computer for a window of its own."
      shareText="The society office app for our committee:"
      shareLabel="Share with the committee"
      otherApps={[
        {
          name: 'Amigo for residents',
          who: 'Send this to residents so they can report problems and read notices.',
          href: `${RESIDENT_URL}/install`,
          icon: '/apps/amigo.svg',
        },
      ]}
    />
  );
}
