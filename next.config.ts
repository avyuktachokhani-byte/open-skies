import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';
const onVercel = process.env.VERCEL === '1';

/**
 * Explicit WebSocket origins for the multiplayer socket.
 * CSP level 3 lets `'self'` match same-origin ws:/wss:, but older Safari does not, so the
 * deployment's own hostnames (known at build time on Vercel) and the optional local-dev
 * override are listed as well.
 */
function webSocketSources(): string[] {
  const sources = new Set<string>();
  for (const host of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    if (host) {
      sources.add(`wss://${host}`);
    }
  }
  const override = process.env.NEXT_PUBLIC_WS_URL;
  if (override) {
    try {
      const url = new URL(override);
      if (url.protocol === 'ws:' || url.protocol === 'wss:') {
        sources.add(`${url.protocol}//${url.host}`);
      }
    } catch {
      // Not a URL: the client reports the bad value when it tries to connect.
    }
  }
  if (isDev) {
    sources.add('ws://localhost:*');
    sources.add('ws://127.0.0.1:*');
  }
  return [...sources];
}

// Hosts the 3D world streams from; all are keyless open-data services (src/data/attributions.ts).
//   s3.amazonaws.com        terrain heights (Terrain Tiles on AWS Open Data, bucket elevation-tiles-prod)
//   tiles.maps.eox.at       satellite imagery (EOxCloudless 2016)
//   tiles.openfreemap.org   building footprints (OpenFreeMap vector tiles)
// Terrain and building tiles are fetched (connect-src); imagery tiles are loaded as images (img-src).
const SCENERY_HOSTS = ['https://s3.amazonaws.com', 'https://tiles.maps.eox.at', 'https://tiles.openfreemap.org'];

// Vercel adds its toolbar (comments and feedback) to preview builds unless the project or branch
// sets VERCEL_PREVIEW_FEEDBACK_ENABLED=0. It loads from vercel.live; these are the sources Vercel's
// toolbar documentation lists. Production builds have no toolbar and get none of them.
const vercelToolbar = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_PREVIEW_FEEDBACK_ENABLED !== '0';
const TOOLBAR_SOURCES: Record<string, string[]> = vercelToolbar
  ? {
      'script-src': ['https://vercel.live'],
      'connect-src': ['https://vercel.live', 'wss://ws-us3.pusher.com'],
      'img-src': ['https://vercel.live', 'https://vercel.com'],
      'frame-src': ["'self'", 'https://vercel.live'],
      'style-src': ['https://vercel.live'],
      'font-src': ['https://vercel.live', 'https://assets.vercel.com'],
    }
  : {};

function contentSecurityPolicy(options: { allowEval: boolean }): string {
  const scriptSrc = [
    "'self'",
    // Next.js bootstraps with inline scripts. Nonces would force every page to render
    // dynamically and are incompatible with the prerendered shell (Cache Components).
    "'unsafe-inline'",
    // Cesium compiles its Draco / KTX2 / zip decoders from WebAssembly.
    "'wasm-unsafe-eval'",
    // Cesium starts workers from blob: URLs when it has to wrap a worker script.
    'blob:',
  ];
  if (options.allowEval) {
    scriptSrc.push("'unsafe-eval'");
  }

  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': scriptSrc,
    'worker-src': ["'self'", 'blob:'],
    // Cesium's credit display injects a <style> element; React sets style attributes.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...SCENERY_HOSTS],
    'font-src': ["'self'", 'data:'],
    'media-src': ["'self'", 'data:', 'blob:'],
    'connect-src': ["'self'", 'data:', 'blob:', ...SCENERY_HOSTS, ...webSocketSources()],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  for (const [name, values] of Object.entries(TOOLBAR_SOURCES)) {
    directives[name] = [...(directives[name] ?? []), ...values];
  }
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(' ')}`);
  if (onVercel) {
    // Not sent from local `next start` / `next dev`, where the page itself is plain http.
    policy.push('upgrade-insecure-requests');
  }
  return policy.join('; ');
}

const isolatedDistDir = process.env.OPEN_SKIES_DIST_DIR || undefined;

const nextConfig: NextConfig = {
  // Next allows one `next dev` per build directory. `npm run dev:isolated -- <name> <port>`
  // (scripts/dev-isolated.mjs) gives a local dev server its own directory and tsconfig so several
  // can run side by side; deployments and plain `npm run dev` use the defaults.
  distDir: isolatedDistDir ?? '.next',
  typescript: process.env.OPEN_SKIES_TSCONFIG ? { tsconfigPath: process.env.OPEN_SKIES_TSCONFIG } : undefined,
  cacheComponents: true,
  partialPrefetching: true,
  // The development badge sits bottom-left, exactly where the map attribution must stay visible.
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // React's development build needs eval for its debugging features; production does not.
          { key: 'Content-Security-Policy', value: contentSecurityPolicy({ allowEval: isDev }) },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Tile servers see the origin only, never the path or query of the page.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), payment=(), usb=()' },
        ],
      },
      {
        // Cesium's KTX2 (Basis Universal) transcoder is an Emscripten/embind build that creates
        // functions with `new Function`. A worker is governed by the policy served with its own
        // script, so eval is allowed for this one DOM-less worker and nowhere else.
        source: '/cesium/Workers/transcodeKTX2.js',
        headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy({ allowEval: true }) }],
      },
    ];
  },
};

export default nextConfig;
