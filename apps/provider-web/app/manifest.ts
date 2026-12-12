import type { MetadataRoute } from 'next';

const icons = [
  { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
] satisfies NonNullable<MetadataRoute.Manifest['icons']>;

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Amigo for Service Providers',
    short_name: 'Amigo Jobs',
    description: 'See the jobs a society gave you, send prices and mark work done.',
    id: '/',
    scope: '/',
    lang: 'en-IN',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#eef3f1',
    theme_color: '#14201e',
    categories: ['business', 'productivity'],
    icons,
    // Phone-shaped screenshots make Android show the richer install sheet.
    screenshots: [
      {
        src: '/screenshots/jobs.png',
        sizes: '824x1830',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'Your jobs from the society',
      },
      {
        src: '/screenshots/alerts.png',
        sizes: '824x1830',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'Alerts about your jobs',
      },
    ],
    shortcuts: [
      {
        name: 'Your jobs',
        short_name: 'Jobs',
        url: '/',
        icons: [{ src: '/icon-192.png', sizes: '192x192' }],
      },
      {
        name: 'Alerts',
        short_name: 'Alerts',
        url: '/notifications',
        icons: [{ src: '/icon-192.png', sizes: '192x192' }],
      },
    ],
  };
}
