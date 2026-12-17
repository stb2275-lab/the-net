import type { MetadataRoute } from 'next';
// RR-66 (V8 web app): THE NET can be added to a phone or computer home screen and opens to the member portal.
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'THE NET', short_name: 'THE NET', description: 'The Dallas–Fort Worth business network ecosystem', start_url: '/portal', scope: '/', display: 'standalone',
    background_color: '#04140f', theme_color: '#04140f', icons: [{ src: '/app-icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/app-icon-512.png', sizes: '512x512', type: 'image/png' }] };
}
