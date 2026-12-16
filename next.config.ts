import type { NextConfig } from 'next';
const config: NextConfig = {
  devIndicators: false,
  distDir: process.env.LAB_BUILD_DIR || '.next',
  async rewrites() {
    return [{ source: '/join', destination: '/' }, { source: '/lab-api/:path*', destination: (process.env.LAB_API_URL || 'http://127.0.0.1:8080') + '/:path*' }];
  },
};
export default config;