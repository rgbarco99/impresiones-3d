/* Bundles the order inbox into one readable file, worker/buzon.js, to paste in Cloudflare. */
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: { entry: resolve(__dirname, 'src/index.ts'), formats: ['es'], fileName: () => 'buzon.js' },
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    minify: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        banner: `/* Buzón de pedidos de la tienda de Impresiones 3D (Cloudflare Worker).
   Generado desde worker/src/index.ts con «npm run build:worker»; instrucciones en worker/README.md.
   Variables: GITHUB_TOKEN (secreto), GITHUB_REPO, ALLOWED_ORIGINS. */`,
      },
    },
  },
})
