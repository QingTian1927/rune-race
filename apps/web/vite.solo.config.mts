import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * Builds the solo-only static site (play against the computer) into `dist-solo/`.
 * Same `index.html` and source tree as the full app; only the entry script differs and nothing is
 * prerendered.
 */
export default defineConfig({
  envDir: repoRoot,
  define: {
    'import.meta.env.VITE_SOLO_ONLY': JSON.stringify('true'),
  },
  plugins: [
    react(),
    {
      name: 'rune-race-solo-entry',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          if (!html.includes('/src/main.tsx')) {
            throw new Error('index.html no longer references /src/main.tsx; update vite.solo.config.mts')
          }
          return html.replace('/src/main.tsx', '/src/solo/main.tsx')
        },
      },
    },
  ],
  build: {
    outDir: 'dist-solo',
  },
})
