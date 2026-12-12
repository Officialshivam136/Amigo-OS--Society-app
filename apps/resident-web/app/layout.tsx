import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import '@amigo/ui/styles.css';
import './resident.css';
import { INSTALL_BOOT, TEXT_SIZE_BOOT } from '@amigo/web-core/boot';
import { OfflineBanner } from '@amigo/web-core/screens';
import { HouseMark, SplashScreen } from '@amigo/web-core/splash';
import { RegisterServiceWorker } from '@/components/register-sw';

export const metadata: Metadata = {
  title: 'Amigo OS',
  applicationName: 'Amigo',
  description:
    'Report problems, track repairs, sort out parking, book trusted help and read society notices.',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  // iPhone "Add to Home Screen": open full screen with this name under the icon.
  appleWebApp: { title: 'Amigo', statusBarStyle: 'default' },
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
        <OfflineBanner />
        <SplashScreen name="Amigo" tagline="Your society, in your pocket" mark={<HouseMark />} />
      </body>
    </html>
  );
}
