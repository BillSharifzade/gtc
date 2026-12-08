import type { NextConfig } from 'next';

// The Rust API. In production the reverse proxy sends /api and /media straight to it;
// the rewrites below cover local development and direct access to the Next.js server.
const API = process.env.API_URL || 'http://localhost:8080';

const security = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const config: NextConfig = {
  // A self-contained server for Docker: `node server.js`, no Vercel involved
  output: 'standalone',
  poweredByHeader: false,
  // Old-site addresses end with "/": src/proxy.ts decides where they go in one hop
  skipTrailingSlashRedirect: true,
  // Photos are served by the API as ready WebP files
  images: { unoptimized: true },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API}/api/:path*` },
      { source: '/media/:path*', destination: `${API}/media/:path*` },
    ];
  },
  async headers() {
    return [
      { source: '/:path*', headers: security },
      { source: '/fonts/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // The admin panel and draft previews are not for search engines or caches
      { source: '/admin/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Cache-Control', value: 'no-store' }] },
      { source: '/preview/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
};

export default config;
