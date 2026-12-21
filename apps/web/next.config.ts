import type { NextConfig } from 'next';

const serverUrl = (process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${serverUrl}/api/:path*` },
      { source: '/mcp', destination: `${serverUrl}/mcp` },
    ];
  },
};

export default nextConfig;
