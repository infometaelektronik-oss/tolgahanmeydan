import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const VIRTUAL_FIREBASE_MODULE_ID = 'virtual:tg-firebase-config';
const RESOLVED_VIRTUAL_FIREBASE_ID = `\0${VIRTUAL_FIREBASE_MODULE_ID}`;

function tgPrivateFirebaseConfigPlugin(): Plugin {
  return {
    name: 'tg-private-firebase-config',
    resolveId(id) {
      if (id === VIRTUAL_FIREBASE_MODULE_ID) return RESOLVED_VIRTUAL_FIREBASE_ID;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_FIREBASE_ID) return null;
      const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
      if (!fs.existsSync(cfgPath)) {
        return 'export default null;';
      }
      try {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        const publicSubset =
          raw && raw.apiKey && raw.projectId
            ? {
                apiKey: String(raw.apiKey),
                authDomain: String(raw.authDomain || ''),
                projectId: String(raw.projectId),
                ...(raw.appId ? {appId: String(raw.appId)} : {}),
              }
            : null;
        return `export default ${JSON.stringify(publicSubset)};`;
      } catch {
        return 'export default null;';
      }
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    define: {
      "process.env": {},
    },
    plugins: [
      tgPrivateFirebaseConfigPlugin(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'TG NexoRA TV — Otonom Yayın Platformu',
          short_name: 'TG NexoRA TV',
          description: 'TG NexoRA TV: Canlı TV, Radyo, Diziler, Filmler ve 7/24 yayınlar tek çatı altında. Windows, macOS, Linux, Android ve Smart TV uyumlu.',
          theme_color: '#050508',
          background_color: '#050508',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['entertainment', 'video', 'tv'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,woff,woff2}', 'pwa-*.png', 'apple-touch-icon.png'],
          navigateFallbackDenylist: [/^\/api\//, /^\/healthz$/, /^\/readyz$/, /^\/manifest\.webmanifest$/],
          runtimeCaching: [
            {
              urlPattern: /^\/assets\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'tg-nexora-tv-assets',
                expiration: {
                  maxEntries: 200,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@tanstack/react-start/server': path.resolve(__dirname, './src/lib/server-fn-server-bridge.ts'),
        '@tanstack/react-start': path.resolve(__dirname, './src/lib/server-fn-bridge.ts'),
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 2500,
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      fs: {
        strict: true,
        deny: [
          '.env',
          '.env.*',
          '*.pem',
          '*.key',
          'firebase-applet-config.json',
          '**/firebase-adminsdk*.json',
          '**/service-account*.json',
          path.resolve(__dirname, 'data/**'),
          path.resolve(__dirname, 'packaging/**'),
          path.resolve(__dirname, 'scripts/**'),
          'server.ts',
          'package.json',
          'package-lock.json',
          '**/*.server.ts',
        ],
      },
    },
  };
});
