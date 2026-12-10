import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import '@amigo/ui/styles.css';
import { INSTALL_BOOT, TEXT_SIZE_BOOT } from '@amigo/web-core/boot';
import { RegisterServiceWorker } from '@/components/register-sw';

export const metadata: Metadata = {
  title: 'Amigo for Service Providers',
  applicationName: 'Amigo Jobs',
  description: 'See the jobs a society gave you, send prices and mark work done.',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  // iPhone "Add to Home Screen": open full screen with this name under the icon.
  appleWebApp: { title: 'Amigo Jobs', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: '#ffffff', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_BOOT + INSTALL_BOOT }} />
        <RegisterServiceWorker />
        {children}
      </body>
    </html>
  );
}
