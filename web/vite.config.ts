/// <reference types="vitest/config" />
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

import { olderCss } from './olderCss.ts'

// `//go:embed all:dist` fails to compile on an empty directory, and emptyOutDir
// deletes the committed keep-file along with the old output.
function keepDist() {
  return {
    name: 'arrowloop-keep-dist',
    closeBundle() {
      writeFileSync(resolve(__dirname, 'dist/.gitkeep'), '')
    },
  }
}

/** Puts x.older.css next to x.css, for lib/olderStyles.ts to load. */
function olderStylesheet(): Plugin {
  return {
    name: 'arrowloop-older-stylesheet',
    enforce: 'post',
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue
        this.emitFile({ type: 'asset', fileName: file.fileName.replace(/css$/, 'older.css'), source: olderCss(String(file.source)) })
      }
    },
  }
}

// The dev server proxies /api to a locally running `arrowloop web`.
export default defineConfig({
  plugins: [react(), olderStylesheet(), keepDist()],
  // Relative, so that the same build works under any path the server names.
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
  test: { setupFiles: ['./src/testSetup.ts'] },
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8422', changeOrigin: true },
    },
  },
})
