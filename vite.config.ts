/// <reference types="vitest/config" />
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import vuetify from 'vite-plugin-vuetify'

// Served from https://rgbarco99.github.io/impresiones-3d/
export default defineConfig({
  base: '/impresiones-3d/',
  plugins: [
    vue(),
    vuetify({ autoImport: true }),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Impresiones 3D',
        short_name: 'Impresiones 3D',
        description: 'Registro de impresiones, filamentos y costes de la Bambu Lab X2D',
        lang: 'es',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#181B20',
        theme_color: '#20242A',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only: data always comes from the GitHub API, never from the service worker
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The shop (tienda/: encrypted catalogue, photos and its share page) changes
        // without a new build: never precached, and tienda/ is a real page, not the app
        globIgnores: ['galeria/**', 'tienda/**'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/galeria\//, /\/tienda\//],
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 600 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'worker/src/**/*.test.ts'],
  },
})
