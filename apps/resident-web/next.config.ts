import type { NextConfig } from 'next';
import { securityHeaders } from '@amigo/web-core/security-headers';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@amigo/shared', '@amigo/ui', '@amigo/web-core'],
  poweredByHeader: false,
  async headers() {
    return securityHeaders();
  },
};

export default nextConfig;
