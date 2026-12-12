import type { MetadataRoute } from 'next';

const icons = [
  { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
] satisfies NonNullable<MetadataRoute.Manifest['icons']>;

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Amigo Society Office',
    short_name: 'Amigo Office',
    description:
      'Run your society: complaints, parking, home services, members, notices and reports.',
    id: '/',
    scope: '/',
    lang: 'en-IN',
    start_url: '/',
    display: 'standalone',
    background_color: '#eef3f1',
    theme_color: '#0a3a36',
    categories: ['business', 'productivity'],
    icons,
    // Phone-shaped screenshots make Android show the richer install sheet.
    screenshots: [
      {
        src: '/screenshots/dashboard.png',
        sizes: '824x1830',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'Dashboard: what needs your action today',
      },
      {
        src: '/screenshots/complaints.png',
        sizes: '824x1830',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'Complaints from residents, ready to assign',
      },
      {
        src: '/screenshots/dashboard-wide.png',
        sizes: '1600x1000',
        type: 'image/png',
        form_factor: 'wide',
        label: 'The society office on a computer',
      },
    ],
    shortcuts: [
      { name: 'Complaints', url: '/complaints', icons: [icons[0]] },
      { name: 'Post a notice', url: '/announcements', icons: [icons[0]] },
      { name: 'Reports', url: '/reports', icons: [icons[0]] },
    ],
  };
}
