import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { PAGE_LANGS } from '../src/i18n'
import { dictionaryFile, fillPage, imageNames } from '../src/pageimage'
import { boxesOf, clipsFor, inEdition, lettersOf, spotsOf, unitsFrom } from '../src/sequence'
import type { Book, Lang } from '../src/types'

const book = JSON.parse(readFileSync('public/data/book.json', 'utf8')) as Book
const LANGS: readonly Lang[] = PAGE_LANGS
/** In the recording, but not printed on that page of these editions: page, first unit, last unit, editions. */
const NOT_PRINTED: readonly (readonly [number, number, number, string])[] = [
  [3, 3, 3, 'en ur id ms bn hi ru es sq sw ml zh'], [3, 1, 1, 'id'], [3, 2, 3, 'fa'], [5, 4, 4, 'sq'], [5, 0, 0, 'ml'],
  // point 11: read at the end of page 6, and again at the start of page 7 for the editions that print it there
  [6, 50, 53, 'ar en hi fa'], [7, 0, 3, 'fr ur id ms bn ru es it pt sq ha sw ff ml zh'], [8, 20, 22, 'ml'], [9, 10, 11, 'fr ff'], [9, 4, 4, 'ur'], [9, 16, 16, 'ml'],
  [14, 3, 3, 'ru'], [22, 68, 71, 'sw'], [36, 22, 33, 'fr ur id bn hi ru es it pt sq ha sw ff ml'], [44, 28, 35, 'zh'], [66, 19, 19, 'hi'], [70, 14, 14, 'ml'],
  [100, 79, 80, 'fr ur id ms bn hi fa ru es it pt sq ha sw ff ml zh'], [100, 13, 15, 'id'], [100, 70, 71, 'id fa it ml'],
]
const file = (n: number) => String(n).padStart(3, '0')

describe('book data', () => {
  test('has the 13 chapters and every non-blank page', () => {
    expect(book.chapters).toHaveLength(13)
    expect(book.pages).toHaveLength(93)
  })

  test('every page has its drawing in all 19 editions, and its recording', () => {
    for (const p of book.pages) {
      for (const lang of LANGS) expect(existsSync(`public/pages/${lang}/${file(p.n)}.svg`), `${lang} ${p.n}`).toBe(true)
      expect(existsSync(`public/audio/abdullah/${file(p.n)}.mp3`), `sound ${p.n}`).toBe(p.sound)
    }
  })

  test('every box and every word has an Arabic frame and a sound', () => {
    for (const p of book.pages)
      for (const u of p.u.filter((x) => x.k === 'cell' || x.k === 'word')) {
        expect(u.b.ar, `page ${p.n} ${u.tx}`).toHaveLength(1)
        expect(u.a.length, `page ${p.n} ${u.tx}`).toBeGreaterThan(0)
      }
  })

  const unitsOf = (n: number) => book.pages.find((p) => p.n === n)?.u ?? []
  const counts = (n: number, kind: string) => unitsOf(n).filter((u) => u.k === kind).map((u) => u.a.length)

  test.each([26, 27, 29, 30, 32, 33])('page %i: the reader starts with the title, the unread header stays silent', (n) => {
    expect(counts(n, 'head')).toEqual([0, 0])
    expect(counts(n, 'title')[0]).toBeGreaterThan(0)
  })

  test('page 75: each word keeps its own sounds, including the reading with a stop', () => {
    expect(counts(75, 'word')).toEqual([8, 8, 5, 5, 8, 7, 7, 7, 8, 7, 7, 7, 7, 7])
  })

  test.each([14, 22, 36, 44, 52, 62, 66, 70, 74, 78, 82, 90, 98])('page %i: "للمعلم" highlights the framed title', (n) => {
    const [x, y, w] = unitsOf(n)[2].b.ar![0]
    expect(y).toBeLessThan(10)
    expect(x + w / 2).toBeCloseTo(50, 0)
    expect(w).toBeGreaterThan(9)
  })

  test('titles and labels are at the same height in all 19 editions', () => {
    const middle = ([, y, , h]: readonly number[]) => y + h / 2
    for (const p of book.pages)
      for (const u of p.u.filter((x) => x.k === 'head' || x.k === 'title' || x.k === 'label'))
        for (const lang of LANGS) {
          const box = boxesOf(u, lang)[0]
          expect(box, `${p.n} ${lang} ${u.k}`).toBeDefined()
          expect(Math.abs(middle(box) - middle(u.b.ar![0])), `${p.n} ${lang} ${u.k}`).toBeLessThan(4)
        }
  })

  test('every frame stays inside the page', () => {
    for (const p of book.pages)
      for (const u of p.u)
        for (const lang of LANGS)
          for (const [x, y, w, h] of boxesOf(u, lang)) {
            expect(Math.min(x, y), `${p.n} ${lang} ${u.tx}`).toBeGreaterThanOrEqual(-1)
            expect(Math.max(x + w, y + h), `${p.n} ${lang} ${u.tx}`).toBeLessThanOrEqual(101)
          }
  })

  test('segments follow each other without overlapping', () => {
    for (const p of book.pages) {
      const spans = p.u.flatMap((u) => u.a)
      spans.forEach(([s, e], i) => {
        expect(e, `page ${p.n}`).toBeGreaterThan(s)
        if (i) expect(s, `page ${p.n}`).toBeGreaterThanOrEqual(spans[i - 1][1])
      })
    }
  })

  test.each(LANGS)('%s: every page can be fully put back together', (lang) => {
    const shared = new Map(readdirSync('public/pages/shared').map((name) => [name.replace('.webp', ''), 'data:x']))
    const dictionaries = readdirSync(`public/pages/${lang}`).filter((name) => name.endsWith('.json'))
    expect(dictionaries).toHaveLength(1)
    const text = readFileSync(`public/pages/${lang}/${dictionaries[0]}`, 'utf8')
    expect(dictionaries[0]).toBe(`paths.${createHash('sha1').update(text).digest('hex').slice(0, 12)}.json`)
    const paths = JSON.parse(text) as string[]
    for (const p of book.pages) {
      const svg = readFileSync(`public/pages/${lang}/${file(p.n)}.svg`, 'utf8')
      expect(dictionaryFile(svg)).toBe(dictionaries[0])
      const whole = fillPage(svg, paths, shared)
      expect(whole, `${lang} ${p.n}`).not.toMatch(/"@/)
      expect(whole.trimEnd().endsWith('</svg>'), `${lang} ${p.n}`).toBe(true)
    }
    expect(existsSync(`public/pages/${lang}/cover.webp`)).toBe(true)
  })

  test('every shared image is used', () => {
    const used = new Set(LANGS.flatMap((lang) => book.pages.flatMap((p) => imageNames(readFileSync(`public/pages/${lang}/${file(p.n)}.svg`, 'utf8')))))
    expect(used.size).toBe(readdirSync('public/pages/shared').length)
  })

  test('the four words that differ from the recording stay silent in every translation', () => {
    const silent = (lang: Lang) =>
      book.pages.filter((p) => p.n < 98).flatMap((p) => p.u.flatMap((u, i) => (u.k !== 'text' && !inEdition(p, i, lang) ? [`${p.n} ${u.tx}`] : [])))
    expect(silent('ar')).toEqual([])
    expect(silent('en')).toEqual(['92 الشِّتَاءِ'])
    for (const lang of LANGS.filter((l) => l !== 'ar' && l !== 'en'))
      expect(silent(lang), lang).toEqual(['91 وَالشَّجَرُ', '91 وَالصَّيْفِ', '91 وَالنَّاسِ', '92 الشِّتَاءِ'])
  })

  test('from any box, reading starts with that box and never goes back', () => {
    for (const p of book.pages)
      p.u.forEach((unit, index) => {
        if (!unit.a.length || !inEdition(p, index, 'ar')) return
        const clips = clipsFor(p, unitsFrom(p, index), 'ar')
        expect(clips[0].unit, `page ${p.n} ${unit.tx}`).toBe(index)
      })
  })

  describe('highlights', () => {
    /** words and boxes spelled out sound by sound; the table of page 11 only names the letters */
    const spelled = book.pages.filter((p) => p.n !== 11).flatMap((p) => p.u.filter((u) => (u.k === 'word' || u.k === 'cell') && u.a.length > 1).map((u) => ({ n: p.n, u })))

    test.each(LANGS)('%s: every sound of every word underlines its letters', (lang) => {
      const missing: string[] = []
      let checked = 0
      for (const { n, u } of spelled) {
        const box = boxesOf(u, lang)[0]
        if (!box) continue // word that this edition does not print
        checked++
        const places = u.a.map((_, step) => lettersOf(u, step, u.a.length, lang))
        const [left, right] = [Math.min(...places.map((s) => s?.[0] ?? NaN)), Math.max(...places.map((s) => (s ? s[0] + s[1] : NaN)))]
        const whole = places.at(-1)
        const fine =
          places.every((s) => s && (s[1] * box[2]) / 100 > 0.6 && s[0] > -2 && s[0] + s[1] < 102) && // wide enough to be seen, inside the box
          whole !== undefined && Math.abs(whole[0] - left) < 1 && Math.abs(whole[0] + whole[1] - right) < 1 // the last sound is the whole word
        if (!fine) missing.push(`${n} ${u.tx}`)
      }
      expect(missing).toEqual([])
      expect(checked).toBeGreaterThan(770)
    })

    test.each(LANGS)('%s: the words of a sentence stand side by side, none on top of another', (lang) => {
      for (const p of book.pages.filter(({ n }) => n >= 83 && n <= 87)) {
        const words = p.u.filter((u) => u.k === 'word').map((u) => ({ tx: u.tx, box: boxesOf(u, lang)[0] }))
        words.slice(1).forEach(({ tx, box }, i) => {
          const before = words[i].box
          if (Math.abs(before[1] - box[1]) > 0.5) return // next line
          expect(Math.abs(box[0] + box[2] - before[0]), `${p.n} ${words[i].tx} ${tx}`).toBeLessThan(0.3)
        })
      }
    })

    test('when several words are read together, only those light up', () => {
      const text = (n: number, u: (typeof book.pages)[number]['u'][number]) => u.of?.map((i) => unitsOf(n)[i].tx).join(' ')
      for (const p of book.pages)
        for (const u of p.u.filter((x) => x.k === 'join')) {
          expect(u.a.length, `${p.n} ${text(p.n, u)}`).toBeLessThanOrEqual(1)
          expect(u.of?.every((i) => p.u[i]?.k === 'word'), `${p.n}`).toBe(true)
        }
      expect([83, 84, 85, 86, 87].map((n) => unitsOf(n).filter((u) => u.k === 'join' && u.a.length).length)).toEqual([7, 14, 21, 24, 44])
      const read = unitsOf(87).filter((u) => u.k === 'join' && u.a.length).map((u) => text(87, u))
      for (const part of ['الْإِسْلَامُ', 'وَتُقِيمَ الصَّلَاةَ', 'وَتَصُومَ رَمَضَانَ', 'أَنْ تَعْبُدَ اللَّهَ كَأَنَّكَ تَرَاهُ']) expect(read).toContain(part)
    })

    test('a long vowel written as a small alif keeps its two sounds', () => {
      expect(unitsOf(85).find((u) => u.tx === 'الرَّحْمَنِ')?.a).toHaveLength(9)
      expect(unitsOf(87).find((u) => u.tx === 'إِلَهَ')?.a).toHaveLength(7)
    })

    test('the first page of each chapter lights up its band, not the empty header', () => {
      for (const { page } of book.chapters) {
        const [, top] = unitsOf(page)[0].b.ar![0]
        expect(top, `page ${page}`).toBeGreaterThan(20)
        expect(top, `page ${page}`).toBeLessThan(40)
      }
    })

    test('the zones of the Arabic page stand on it, with no stray ones', () => {
      for (const p of book.pages)
        for (const u of p.u.filter((x) => x.a.length && x.k !== 'join')) {
          const boxes = boxesOf(u, 'ar')
          if (u.k !== 'text') expect(boxes.length, `${p.n} at ${u.a[0][0]}`).toBeGreaterThan(0)
          for (const [x, y, w, h] of boxes) {
            expect(Math.min(x, y, 100.5 - x - w, 100 - y - h), `${p.n} at ${u.a[0][0]}`).toBeGreaterThanOrEqual(0)
            if (boxes.length > 1) expect(Math.min(w / 1.6, h / 2.6), `stray zone, ${p.n} at ${u.a[0][0]}`).toBeGreaterThanOrEqual(1)
          }
        }
    })

    test('in all 19 editions, every text that is printed lights up, and the rest is not read', () => {
      for (const p of book.pages)
        for (const lang of LANGS) {
          const lit = new Set(spotsOf(p, lang).flatMap((spot) => spot.units))
          const dark = p.u.flatMap((u, i) => (u.k === 'text' && u.a.length && !lit.has(i) ? [i] : []))
          const absent = NOT_PRINTED.filter(([n, , , langs]) => n === p.n && langs.split(' ').includes(lang))
          expect(dark, `${p.n} ${lang}`).toEqual(p.u.flatMap((_, i) => (absent.some(([, first, last]) => i >= first && i <= last) ? [i] : [])))
          const heard = new Set(clipsFor(p, p.u.map((_, i) => i), lang).map((clip) => clip.unit))
          expect(dark.filter((i) => heard.has(i)), `${p.n} ${lang}`).toEqual([])
        }
    })

    test('each paragraph of a translation stands on the page and has a sound', () => {
      for (const p of book.pages)
        for (const [lang, zones] of Object.entries(p.t ?? {}))
          for (const [x, y, w, h, first, last] of zones) {
            const where = `${p.n} ${lang} ${first}-${last}`
            expect(Math.min(x, y, 100.5 - x - w, 100.1 - y - h), where).toBeGreaterThanOrEqual(0)
            expect(Math.min(w, h), where).toBeGreaterThan(1)
            expect(p.u.slice(first, last + 1).flatMap((u) => u.a), where).not.toHaveLength(0)
            expect(last, where).toBeLessThan(p.u.length)
          }
    })

    test('a touch on a paragraph never falls on another one', () => {
      for (const p of book.pages)
        for (const [lang, zones] of Object.entries(p.t ?? {}))
          for (const [i, [x, y, w, h, first, last]] of zones.entries())
            for (const [x2, y2, w2, h2, first2, last2] of zones.slice(i + 1)) {
              if (first === first2 && last === last2) continue
              const shared = Math.max(0, Math.min(x + w, x2 + w2) - Math.max(x, x2)) * Math.max(0, Math.min(y + h, y2 + h2) - Math.max(y, y2))
              expect(shared / Math.min(w * h, w2 * h2), `${p.n} ${lang} ${first}-${last} and ${first2}-${last2}`).toBeLessThan(0.15)
            }
    })

    test('two sounds never overlap', () => {
      for (const p of book.pages) {
        const all = p.u.flatMap((u) => u.a).sort((a, b) => a[0] - b[0])
        all.slice(1).forEach(([start], i) => expect(start, `${p.n} at ${start}`).toBeGreaterThanOrEqual(all[i][1]))
      }
    })

    test('no passage lights up several lines for a long time', () => {
      for (const p of book.pages) for (const u of p.u) for (const [s, e] of u.a) expect(e - s, `${p.n} ${u.k}`).toBeLessThan(12.1)
    })
  })
})
