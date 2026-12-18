import type { Metadata } from 'next';

// RR-125 (S25-0206): one place that builds a public page's title, description, canonical address, Open Graph and social card.
// The sharing picture is drawn by app/opengraph-image.tsx and app/twitter-image.tsx and named on every page here.
export const SITE_NAME = 'THE NET';
export const SHARE_IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: 'THE NET, the Dallas–Fort Worth business network ecosystem' };

export function pageMeta(title: string, description: string, path: string, extra: Metadata = {}): Metadata {
  const d = description.length > 200 ? description.slice(0, 197).replace(/\s+\S*$/, '') + '...' : description;
  return {
    title, description: d,
    alternates: { canonical: path },
    openGraph: { title, description: d, url: path, siteName: SITE_NAME, type: 'website', locale: 'en_US', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description: d, images: ['/twitter-image'] },
    ...extra,
  };
}
