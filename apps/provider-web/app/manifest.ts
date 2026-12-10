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
    background_color: '#ffffff',
    theme_color: '#14201e',
    categories: ['business', 'productivity'],
    icons,
  };
}
