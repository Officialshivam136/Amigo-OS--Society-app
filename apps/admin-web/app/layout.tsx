import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import '@amigo/ui/styles.css';
import './admin.css';
import { INSTALL_BOOT, TEXT_SIZE_BOOT } from '@amigo/web-core/boot';
import { I18nProvider } from '@amigo/web-core/i18n';
import { getLang } from '@amigo/web-core/i18n-server';
import { OfflineBanner } from '@amigo/web-core/screens';
import { RegisterServiceWorker } from '@/components/register-sw';

export const metadata: Metadata = {
  title: 'Amigo Society Office',
  applicationName: 'Amigo Office',
  description:
    'Run your society: complaints, parking, home services, members, notices and reports.',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  // iPhone "Add to Home Screen": open full screen with this name under the icon.
  appleWebApp: { title: 'Amigo Office', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: '#0a3a36', width: 'device-width', initialScale: 1 };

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
        </I18nProvider>
      </body>
    </html>
  );
}
