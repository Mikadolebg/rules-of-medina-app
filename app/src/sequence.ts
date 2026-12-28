import type { Box, Lang, Page, Span, Unit } from './types'

export interface Clip {
  readonly unit: number
  readonly step: number
  /** how many readings this unit has */
  readonly steps: number
  readonly start: number
  readonly end: number
  /** rank in the full recording of the page: two consecutive ranks play without a cut */
  readonly order: number
}

/** Silence played before and after a sound, in seconds: some speakers take a moment to wake up, and would miss the first consonant. */
const LEAD = 0.12
const TAIL = 0.12

const OWN_LAYOUT: readonly Lang[] = ['ar', 'en', 'fr']

/** Translated editions use the French layout; only the boxes that differ are stored. */
export const boxesOf = (unit: Unit, lang: Lang): readonly Box[] =>
  unit.b[lang] ?? (OWN_LAYOUT.includes(lang) ? undefined : unit.b.fr) ?? []

/** What is pressed and lights up as one: a unit or, in a translation, the paragraph that says the same as several units. */
export interface Spot {
  readonly units: readonly number[]
  readonly boxes: readonly Box[]
}

export function spotsOf(page: Page, lang: Lang): readonly Spot[] {
  const paragraphs = new Map<string, Spot>()
  for (const [x, y, w, h, first, last] of page.t?.[lang] ?? []) {
    const key = `${first}-${last}`
    const units = paragraphs.get(key)?.units ?? Array.from({ length: last - first + 1 }, (_, i) => first + i)
    paragraphs.set(key, { units, boxes: [...(paragraphs.get(key)?.boxes ?? []), [x, y, w, h]] })
  }
  const written = new Set([...paragraphs.values()].flatMap((spot) => spot.units))
  const single = page.u
    .map((unit, i): Spot => ({ units: [i], boxes: unit.a.length && !written.has(i) ? boxesOf(unit, lang) : [] }))
    .filter((spot) => spot.boxes.length)
  return [...single, ...paragraphs.values()].sort((a, b) => a.units[0] - b.units[0])
}

/** Letters read in a segment, in % of the box on screen: [start, width]. Nothing when the whole box is read. */
export function lettersOf(unit: Unit, step: number, steps: number, lang: Lang): Span | undefined {
  if (unit.st?.length !== steps) return undefined
  if (lang === 'ar' || lang === 'en') return unit.st[step]
  // like the boxes, a translation is stored only where it differs from the French layout
  const fit = unit.fit?.[lang] ?? unit.fit?.fr
  if (!fit) return undefined
  if ('st' in fit) return fit.st[step]
  const [start, width] = unit.st[step]
  return [fit.by[0] + start * fit.by[1], width * fit.by[1]]
}

/**
 * A few words and sentences differ between editions. What is missing from the edition on screen
 * is never played, so that nobody hears something other than what is printed.
 */
export function inEdition(page: Page, index: number, lang: Lang): boolean {
  const unit = page.u[index]
  if (unit.k !== 'cell' && unit.k !== 'word' && unit.k !== 'text') return true
  return boxesOf(unit, lang).length > 0 || (page.t?.[lang]?.some(([, , , , first, last]) => index >= first && index <= last) ?? false)
}

export function clipsFor(page: Page, units: readonly number[], lang: Lang): readonly Clip[] {
  const all = page.u.flatMap((unit) => unit.a).sort((a, b) => a[0] - b[0])
  const starts = all.map(([s]) => s)
  return units
    .filter((i) => inEdition(page, i, lang))
    .flatMap((i) =>
      page.u[i].a.map(([s, e], step, { length: steps }) => {
        const order = starts.indexOf(s)
        // the margins stop at the sounds before and after: two phrases can follow each other without a pause
        const before = all[order - 1]?.[1] ?? 0
        const after = all[order + 1]?.[0] ?? Infinity
        return { unit: i, step, steps, start: Math.min(s, Math.max(s - LEAD, before)), end: Math.max(e, Math.min(e + TAIL, after)), order }
      }),
    )
    .sort((a, b) => a.start - b.start)
}

/** Last segment of a unit: the full word or letter. */
export function answerClip(page: Page, unit: number, lang: Lang): Clip | undefined {
  return clipsFor(page, [unit], lang).at(-1)
}

export const pageUnits = (page: Page): readonly number[] => page.u.map((_, i) => i)

/** From one unit to the end of the page. */
export const unitsFrom = (page: Page, index: number): readonly number[] => pageUnits(page).slice(index)

/** Nothing but titles before this unit: from here to the end, the whole page is heard. */
export const opensPage = (page: Page, index: number, lang: Lang): boolean =>
  page.u.slice(0, index).every((unit, i) => !unit.a.length || unit.k === 'head' || unit.k === 'title' || unit.k === 'label' || !inEdition(page, i, lang))

/** Next page with a recording: a few pages have none, and reading goes on after them. */
export const nextAudible = (pages: readonly Page[], number: number): number | undefined =>
  pages.find((page) => page.n > number && page.sound)?.n

export const moduleUnits = (page: Page, group: number): readonly number[] =>
  pageUnits(page).filter((i) => page.u[i].g === group)

/** A sentence is its words and their joined readings; otherwise the unit alone. */
export interface Row {
  readonly units: readonly number[]
  readonly top: number
  readonly height: number
}

const ROW_TOLERANCE = 1.2

export function rowsOf(page: Page, lang: Lang): readonly Row[] {
  const rows: { units: number[]; top: number; height: number }[] = []
  page.u.forEach((unit, i) => {
    if (unit.k === 'join') {
      rows.at(-1)?.units.push(i)
      return
    }
    if (unit.k !== 'cell' && unit.k !== 'word') return
    const box = boxesOf(unit, lang)[0]
    if (!box) return
    const last = rows.at(-1)
    if (last && Math.abs(last.top - box[1]) < ROW_TOLERANCE) last.units.push(i)
    else rows.push({ units: [i], top: box[1], height: box[3] })
  })
  return rows
}
