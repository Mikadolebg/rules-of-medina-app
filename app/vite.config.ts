import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** Writes sw.js with a hash of everything published and the list of core files. The home page contains the same hash. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post', // Vite adds the home page to the bundle last
    generateBundle(_options, bundle) {
      const hash = createHash('sha256')
      const files = readdirSync('public', { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
      for (const file of files.map((entry) => join(entry.parentPath, entry.name)).sort()) hash.update(file).update(readFileSync(file))
      const built = Object.keys(bundle).sort()
      hash.update(built.join()).update(readFileSync('index.html')).update(readFileSync('sw.template.js'))
      const version = hash.digest('hex').slice(0, 12)
      const shell = ['./', './data/book.json', './manifest.webmanifest', ...built.filter((name) => name !== 'index.html').map((name) => `./${name}`)]
      const source = readFileSync('sw.template.js', 'utf8').replace('__VERSION__', version).replace('__SHELL__', JSON.stringify(shell))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
      const home = bundle['index.html']
      if (home?.type !== 'asset' || !String(home.source).includes('__VERSION__')) this.error('The home page has no version')
      home.source = String(home.source).replace('__VERSION__', version)
    },
  }
}

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  // the Android project holds a copy of the whole site: watching it slows everything down
  server: { watch: { ignored: ['**/android/**', '**/dist/**', '**/tools/**', '**/.site.git/**'] } },
  plugins: [serviceWorker()],
  // some tests read the 19 editions: slow when the computer is busy, but not wrong
  test: { environment: 'jsdom', testTimeout: 120_000 },
})
