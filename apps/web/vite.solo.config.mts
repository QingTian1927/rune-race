import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** What the solo-only site changes in `index.html`: the entry script and the online wording. */
const HTML_REPLACEMENTS: [string, string][] = [
  ['/src/main.tsx', '/src/solo/main.tsx'],
  ['<title>Rune Race | Cá ngựa online · chơi ẩn danh</title>', '<title>Rune Race | Cá ngựa có Rune, chơi với máy</title>'],
  [
    'Rune Race là game Cá ngựa online có Rune, marker bí mật và cơ chế giả danh. Vào phòng nhanh, chơi cùng bạn bè ngay trên trình duyệt.',
    'Rune Race là game Cá ngựa có Rune, marker bí mật và cơ chế giả danh. Chơi với máy ngay trên trình duyệt.',
  ],
  [
    'Game Cá ngựa online có Rune, marker bí mật và cơ chế giả danh trên trình duyệt.',
    'Game Cá ngựa có Rune, marker bí mật và cơ chế giả danh, chơi với máy trên trình duyệt.',
  ],
]

/**
 * Builds the solo-only static site (play against the computer) into `dist-solo/`.
 * Same `index.html` and source tree as the full app; the entry script and page description are
 * swapped, and nothing is prerendered.
 */
export default defineConfig({
  envDir: repoRoot,
  define: {
    'import.meta.env.VITE_SOLO_ONLY': JSON.stringify('true'),
  },
  plugins: [
    react(),
    {
      name: 'rune-race-solo-html',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return HTML_REPLACEMENTS.reduce((result, [from, to]) => {
            if (!result.includes(from)) {
              throw new Error(`index.html no longer contains "${from}"; update vite.solo.config.mts`)
            }
            return result.replace(from, to)
          }, html)
        },
      },
    },
  ],
  build: {
    outDir: 'dist-solo',
  },
})
