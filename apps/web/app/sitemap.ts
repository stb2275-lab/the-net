import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.SITE_URL ?? 'https://thenetdfw.com';
  return ['', '/about', '/members', '/events', '/spotlight', '/media', '/sponsors', '/products', '/scoreboard', '/community', '/communities', '/feed', '/government-bids', '/grant-opportunities', '/academy', '/exchange', '/impact', '/join', '/contact'].map(p => ({ url: `${site}${p}` }));
}
