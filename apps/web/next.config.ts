import type { NextConfig } from 'next';

// Built as a standalone Node server so the site can run on any host that runs Node or a container.
const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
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
    }];
  },
};
export default config;
