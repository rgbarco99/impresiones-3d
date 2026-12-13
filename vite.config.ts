/// <reference types="vitest/config" />
import vue from '@vitejs/plugin-vue'
import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import vuetify from 'vite-plugin-vuetify'

/* Files that make the app. Commits that touch nothing else (the shop the app publishes into
   public/tienda, data, docs, tests, the inbox) build the very same files: no «new version» notice. */
const APP_PATHS = ['src', 'public', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', ':(exclude)public/tienda']

/** Version of this build: the last commit that changed the app, with its date (CI checks out the whole history). */
function buildVersion(): { sha: string; date: string } {
  try {
    const sLine = execSync(`git log -1 --format=%h%x20%cI --abbrev=7 -- ${APP_PATHS.map((sPath) => `'${sPath}'`).join(' ')}`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
    const [sSha, sDate] = sLine.split(' ')
    if (sSha && sDate) return { sha: sSha, date: new Date(sDate).toISOString() }
  } catch {
    // no git: a local build outside the repo
  }
  return { sha: 'local', date: '1970-01-01T00:00:00.000Z' }
}

// Served from https://rgbarco99.github.io/impresiones-3d/
export default defineConfig({
  base: '/impresiones-3d/',
  define: {
    __APP_BUILD__: JSON.stringify(buildVersion()),
  },
  plugins: [
    vue(),
    vuetify({ autoImport: true }),
    VitePWA({
      // A new version waits until it is accepted (UpdateBanner): an open editor is never reloaded under the user
      registerType: 'prompt',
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
        globIgnores: ['galeria/**', 'tienda/**', 'ocr/**'], // OCR files (≈7 MB) load only when a screenshot is read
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
