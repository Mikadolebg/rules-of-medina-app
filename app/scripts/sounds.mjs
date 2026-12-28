// Checks that no sound of the book is cut: whatever is heard in the recordings must belong to a sound of book.json.
// A letter that starts too late loses its consonant. It can't see a wrong border inside a sentence read without a pause:
// those few were set by ear and by eye. Needs ffmpeg.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const RATE = 24_000
/** 5 ms, moved by half of it */
const WINDOW = 120
/**
 * Loudness that belongs to a sound, against the loudest sample possible. It is measured on the change from one sample
 * to the next: that keeps the consonants and leaves out the low hum of the room in the pauses of page 82.
 */
const HEARD_DB = -55
const FULL = 32_768 ** 2
const HEARD = FULL * 10 ** (HEARD_DB / 10)
/** Seconds of silence between two different noises. */
const APART = 0.05
const AT_ONCE = 6
/** Scraps of voice left in the official recordings, a tenth of a second long, before the title of page 20 and after the last word of page 54. */
const NOISES = { 20: [0.25], 54: [72.87] }

const app = resolve(import.meta.dirname, '..')

/** What can be heard between two moments: when each noise starts, when it ends and how loud it is. */
function heard(samples, from, to) {
  const noises = []
  for (let at = Math.round(from * RATE); at + WINDOW <= Math.round(to * RATE); at += WINDOW / 2) {
    let sum = 0
    for (let i = at + 1; i < at + WINDOW; i++) sum += (samples[i] - samples[i - 1]) ** 2
    if (sum / WINDOW <= HEARD) continue
    const noise = { from: at / RATE, to: (at + WINDOW) / RATE, db: Math.round(10 * Math.log10(sum / WINDOW / FULL)) }
    const last = noises.at(-1)
    if (last && noise.from - last.to < APART) noises.splice(-1, 1, { from: last.from, to: noise.to, db: Math.max(last.db, noise.db) })
    else noises.push(noise)
  }
  return noises
}

/** What is heard outside of the sounds of a page. `spans` are in the order of the recording. */
export function leftOut(samples, spans) {
  const length = samples.length / RATE
  return [...spans, [length, length]].flatMap(([start], i) => heard(samples, spans[i - 1]?.[1] ?? 0, start))
}

async function decode(path) {
  const { stdout } = await promisify(execFile)('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', `${RATE}`, '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 2 ** 28 })
  return new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length / 2)
}

export async function checkSounds() {
  const pages = JSON.parse(readFileSync(join(app, 'public/data/book.json'), 'utf8')).pages.filter((page) => page.sound)
  const spansOf = (page) => page.u.flatMap((unit) => unit.a).sort((a, b) => a[0] - b[0])
  const waiting = [...pages]
  const cut = []
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let page = waiting.shift(); page; page = waiting.shift()) {
      const samples = await decode(join(app, `public/audio/abdullah/${String(page.n).padStart(3, '0')}.mp3`))
      const known = (noise) => NOISES[page.n]?.some((second) => second >= noise.from && second <= noise.to)
      cut.push(...leftOut(samples, spansOf(page)).filter((noise) => !known(noise)).map((noise) => ({ page: page.n, ...noise })))
    }
  }))
  return { sounds: pages.flatMap(spansOf).length, cut: cut.sort((a, b) => a.page - b.page || a.from - b.from) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { sounds, cut } = await checkSounds()
  for (const { page, from, to, db } of cut) console.error(`Page ${page}: something is heard from ${from.toFixed(3)} to ${to.toFixed(3)} s (${db} dB), outside of every sound`)
  console.log(`${sounds} sounds checked, ${cut.length || 'none'} cut`)
  if (cut.length) process.exit(1)
}
