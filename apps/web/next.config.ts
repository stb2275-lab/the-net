import type { NextConfig } from 'next';

// Built as a standalone Node server so the site can run on any host that runs Node or a container.
const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // Business lists for the CRM are loaded as CSV files of up to about 4 MB (5,000 rows).
  experimental: { serverActions: { bodySizeLimit: '5mb' } },
  async headers() {
    const indexing = process.env.PUBLIC_INDEXING === 'on';
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        // Nothing is indexed by search engines until public indexing is approved.
        ...(indexing ? [] : [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]),
      ],
    }, {
      // RR-158 (S25-0093): the member's own page preview opens inside the portal (same site only); every other page stays unframeable.
      source: '/m/:slug',
      has: [{ type: 'query', key: 'preview', value: '1' }],
      headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
    }];
  },
};
export default config;
