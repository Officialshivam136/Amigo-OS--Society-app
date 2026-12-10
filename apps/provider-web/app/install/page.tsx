import type { Metadata } from 'next';
import { InstallPage } from '@amigo/web-core/install';

export const metadata: Metadata = {
  title: 'Get the Amigo Jobs app',
  description: 'Add Amigo Jobs to your phone’s home screen. No app store needed.',
};

export default function Install() {
  return (
    <InstallPage
      appName="Amigo Jobs"
      shortName="Amigo Jobs"
      icon="/icon.svg"
      lead="See the jobs societies give you, send your price and mark the work done. Add it to your home screen so a new job is one tap away."
      shareText="Get society jobs on Amigo Jobs:"
      shareLabel="Share with other workers"
    />
  );
}
