import type { ReactNode } from 'react';
import type { Viewport } from 'next';
import '@amigo/ui/styles.css';

export const metadata = {
  title: 'Amigo OS Platform',
  description: 'Onboard and manage societies.',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: '#0f766e', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
