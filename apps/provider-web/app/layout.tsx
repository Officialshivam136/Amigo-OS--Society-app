import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import '@amigo/ui/styles.css';
import './provider.css';
import { INSTALL_BOOT, TEXT_SIZE_BOOT } from '@amigo/web-core/boot';
import { Icon } from '@amigo/ui';
import { I18nProvider } from '@amigo/web-core/i18n';
import { getLang } from '@amigo/web-core/i18n-server';
import { OfflineBanner } from '@amigo/web-core/screens';
import { SplashScreen } from '@amigo/web-core/splash';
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
export const viewport: Viewport = { themeColor: '#14201e', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_BOOT + INSTALL_BOOT }} />
        <I18nProvider lang={lang}>
          <RegisterServiceWorker />
          {children}
          <OfflineBanner />
          <SplashScreen
            tone="dark"
            name="Amigo Jobs"
            tagline="Jobs from your societies"
            mark={<Icon name="wrench" size={72} className="splash-wrench" />}
          />
        </I18nProvider>
      </body>
    </html>
  );
}
