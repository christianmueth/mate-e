import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  eslint: {
    // Warning: This allows production builds to successfully complete even if
    // your project has ESLint errors.
    ignoreDuringBuilds: true,
  },
  typescript: {
    // Warning: This allows production builds to successfully complete even if
    // your project has type errors.
    ignoreBuildErrors: true,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb'
    }
  },
  // Webpack config for Transformers.js
  webpack: (config, { isServer }) => {
    // Handle .node files
    config.resolve.extensions.push('.node');
    
    // Transformers.js uses ONNX runtime - don't bundle on server
    if (isServer) {
      config.externals = [...(config.externals || []), 'onnxruntime-node'];
    }
    
    return config;
  },
  // Old URLs (bookmarks, emails, Stripe return links) keep working.
  async redirects() {
    return [
      { source: "/app", destination: "/do", permanent: true },
      { source: "/app/workspace", destination: "/do", permanent: true },
      { source: "/app/workspace/operations", destination: "/plan", permanent: true },
      { source: "/app/workspace/presentations", destination: "/plan/presentations", permanent: true },
      { source: "/app/workspace/whiteboard", destination: "/capture", permanent: true },
      {
        source: "/app/study-notes/view",
        has: [{ type: "query", key: "deckId", value: "(?<deckId>[^&]+)" }],
        destination: "/capture/:deckId",
        permanent: true,
      },
      { source: "/app/study-notes/view", destination: "/capture/latest", permanent: true },
      { source: "/app/billing", destination: "/billing", permanent: true },
      { source: "/app/deck/:id", destination: "/deck/:id", permanent: true },
      { source: "/app/reasoning/:path*", destination: "/reasoning/:path*", permanent: true },
      { source: "/workspace", destination: "/do", permanent: true },
      { source: "/workspace/presentations", destination: "/plan/presentations", permanent: true },
      { source: "/workspace/whiteboard", destination: "/capture", permanent: true },
    ];
  },
  // Pricing has a plain address; it is the plans view of the billing page.
  async rewrites() {
    return [{ source: "/pricing", destination: "/billing" }];
  },
  // Cross-Origin Isolation: disable by default to avoid blocking 3rd-party SDKs (e.g., Clerk)
  // Enable only when needed by setting ENABLE_CROSS_ORIGIN_ISOLATION=1 at build time
  async headers() {
    if (process.env.ENABLE_CROSS_ORIGIN_ISOLATION === '1') {
      return [
        {
          source: '/(.*)',
          headers: [
            { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
            { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
          ],
        },
      ];
    }
    // Default: no special headers
    return [];
  },
};

export default nextConfig;
