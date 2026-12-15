import type { MetadataRoute } from 'next';

// Search engines stay out until the owner turns indexing on at launch.
export default function robots(): MetadataRoute.Robots {
  if (process.env.PUBLIC_INDEXING !== 'on') return { rules: { userAgent: '*', disallow: '/' } };
  const site = process.env.SITE_URL ?? 'https://thenetdfw.com';
  return { rules: { userAgent: '*', allow: '/', disallow: ['/portal', '/api', '/login'] }, sitemap: `${site}/sitemap.xml` };
}
