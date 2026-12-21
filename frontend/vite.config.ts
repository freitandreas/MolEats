import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Content Security Policy (GitHub Pages can't send headers, so it goes into a <meta> tag).
 * Scripts only from the app itself; network only to the services the app uses; Trusted Types.
 * Only added to production builds (the dev server needs inline scripts for hot reload).
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://lh3.googleusercontent.com https://upload.wikimedia.org",
  "connect-src 'self' https://script.google.com https://script.googleusercontent.com https://photon.komoot.io https://nominatim.openstreetmap.org https://en.wikipedia.org https://de.wikipedia.org",
  "font-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  // No HTML or script strings into the DOM; script URLs only through src/trustedTypes.ts.
  "require-trusted-types-for 'script'",
  "trusted-types default",
  "upgrade-insecure-requests",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'moleats-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
    },
  };
}

export default defineConfig({
  base: '/MolEats/',
  build: { target: 'es2022' },
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16)) },
  plugins: [
    preact(),
    contentSecurityPolicy(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'MolEats',
        short_name: 'MolEats',
        description: 'Restaurant and recipe recommendations from friends',
        lang: 'en',
        start_url: '/MolEats/',
        scope: '/MolEats/',
        display: 'standalone',
        background_color: '#faf8f5',
        theme_color: '#d9482b',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only. Data lives in IndexedDB; snapshot.json is fetched only on a first visit.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // The nutrition catalog loads with the first recipe and then works offline; a new version
        // arrives in the background.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/nutrition/foods.json'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'moleats-nutrition', expiration: { maxEntries: 2 } },
          },
        ],
      },
    }),
  ],
});
