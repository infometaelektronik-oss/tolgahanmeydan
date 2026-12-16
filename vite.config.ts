import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    define: {
      "process.env": {},
    },
    plugins: [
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
      },
    },
  };
});
