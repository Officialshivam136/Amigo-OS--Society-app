import type { MetadataRoute } from 'next';

const icons = [
  { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
] satisfies NonNullable<MetadataRoute.Manifest['icons']>;

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Amigo: your society app',
    short_name: 'Amigo',
    description:
      'Report problems, track repairs, sort out parking, book trusted help and read society notices.',
    id: '/',
    scope: '/',
    lang: 'en-IN',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#eef3f1',
    theme_color: '#0f766e',
    categories: ['lifestyle', 'utilities'],
    icons,
    // Phone-shaped screenshots make Android show the richer install sheet.
    screenshots: [
      {
        src: '/screenshots/home.png',
        sizes: '824x1830',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'Home: your flat, open requests and society notices',
      },
      {
        src: '/screenshots/requests.png',
        sizes: '824x1830',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'Your requests and where each one stands',
      },
    ],
    // Long-press the app icon to jump straight to these.
    shortcuts: [
      { name: 'Report a problem', url: '/report', icons: [icons[0]] },
      { name: 'Book a service', url: '/services/new', icons: [icons[0]] },
      { name: 'Notices', url: '/notices', icons: [icons[0]] },
      { name: 'Alerts', url: '/notifications', icons: [icons[0]] },
    ],
  };
}
