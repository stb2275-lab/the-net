import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.SITE_URL ?? 'https://thenetdfw.com';
  return ['', '/about', '/members', '/events', '/spotlight', '/media', '/sponsors', '/products', '/scoreboard', '/search', '/community', '/communities', '/social', '/government-bids', '/grant-opportunities', '/academy', '/exchange', '/impact', '/join', '/contact'].map(p => ({ url: `${site}${p}` }));
}
