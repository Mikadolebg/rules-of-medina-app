import { h } from './dom'
import type { PageView } from './pageview'

export interface PagerOptions {
  /** the page after (1) or before (-1) this one, if there is one */
  beside(number: number, step: 1 | -1): number | undefined
  build(number: number): PageView
  /** the next page is on the left, as in an Arabic book */
  rtl(): boolean
  /** the finger slid far enough to turn the page */
  turn(step: 1 | -1): void
}

export const SLIDE_MS = 280
const FADE_MS = 180
/** A page that is slow to load is shown empty after this, rather than keeping the old one. */
const PATIENCE_MS = 500
/** space between two pages, see .slot in style.css */
const GAP_PX = 24
/** a finger that moves less than this is a tap */
const DRAG_PX = 10
const TURN_PX = 48
/** a short but quick movement also turns the page */
const FLICK = { px: 20, pxPerMs: 0.2 }
/** only the end of the movement counts to know how quick it is */
const SPEED_MS = 100
/** After a quick movement the page goes on at the speed of the finger. `slope`: how fast the curve of style.css starts. */
const GLIDE = { slope: 3.2, minMs: 160, maxMs: 400 }
/** Beyond this the page is zoomed in: one finger moves around it. */
const ZOOMED = 1.05

const zoomedIn = (): boolean => (window.visualViewport?.scale ?? 1) > ZOOMED

interface Point {
  readonly x: number
  readonly time: number
}

interface Drag {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly trail: readonly Point[]
  /** where the finger and the pages were when the slide began; undefined until the finger has clearly moved */
  readonly caught?: { readonly x: number; readonly offset: number }
}

/** Length of a slide that starts at the speed of the finger. */
const glide = (distance: number, speed: number): number =>
  Math.round(Math.min(GLIDE.maxMs, Math.max(GLIDE.minMs, Math.abs((GLIDE.slope * distance) / speed))))

/** Pixels per ms at the end of the movement, 0 if the finger stopped before leaving the screen. */
function speedOf({ trail }: Drag, end: Point): number {
  const from = trail.find(({ time }) => end.time - time <= SPEED_MS)
  return from ? (end.x - from.x) / Math.max(1, end.time - from.time) : 0
}

/**
 * The page on screen with its two neighbours on either side, already drawn.
 * Pages sit in a row and the whole row moves, so one can turn again before the previous slide is over.
 */
export class Pager {
  private readonly track = h('div', { class: 'track' })
  private readonly slots = new Map<number, { readonly view: PageView; readonly node: HTMLElement }>()
  /** place of the current page in the row */
  private at = 0
  private timer = 0
  private drag: Drag | undefined
  private dragged = false
  /** how long the next slide lasts */
  private pace = SLIDE_MS

  constructor(private readonly stage: HTMLElement, private readonly options: PagerOptions) {
    stage.append(this.track)
    stage.addEventListener('pointerdown', (event) => this.press(event))
    stage.addEventListener('pointermove', (event) => this.follow(event))
    stage.addEventListener('pointerup', (event) => this.release(event, true))
    stage.addEventListener('pointercancel', (event) => this.release(event, false))
    // the end of a slide is not a tap. detail = 0: keyboard or screen reader
    stage.addEventListener('click', (event) => this.dragged && event.detail && event.stopPropagation(), true)
    const zoomed = (): unknown => stage.classList.toggle('zoomed', zoomedIn())
    window.visualViewport?.addEventListener('resize', zoomed)
    zoomed()
  }

  /** Shows a page: sliding if it is the next (1) or previous (-1) one, otherwise (0) in place of the current one. */
  show(number: number, step: -1 | 0 | 1): PageView {
    window.clearTimeout(this.timer)
    this.letGo()
    if (step) this.at += this.side(step)
    const view = step ? this.place(this.at, number) : this.replace(number)
    for (const [at, slot] of this.slots) slot.node.inert = at !== this.at
    view.retry()
    this.move()
    this.timer = window.setTimeout(() => this.settle(), step ? this.pace : 0)
    this.pace = SLIDE_MS
    // without waiting for the end of the slide: the reader may already turn again
    void view.ready.then(() => {
      if (this.slots.get(this.at)?.view === view && !this.drag?.caught) this.prepare()
    })
    return view
  }

  private side(step: 1 | -1): 1 | -1 {
    return this.options.rtl() === (step === 1) ? -1 : 1
  }

  private place(at: number, number: number): PageView {
    const known = this.slots.get(at)
    if (known?.view.pageNumber === number) return known.view
    known?.node.remove()
    const view = this.options.build(number)
    const node = h('div', { class: 'slot', style: `--at:${at}` }, view.root)
    node.inert = at !== this.at
    this.slots.set(at, { view, node })
    this.track.append(node)
    return view
  }

  /** The old page stays until the new one is ready, then fades: no white flash. */
  private replace(number: number): PageView {
    const old = [...this.slots.values()].map(({ node }) => node)
    this.slots.clear()
    const view = this.place(this.at, number)
    if (!old.length) return view
    for (const node of old) node.inert = true
    view.root.classList.add('waiting')
    void Promise.race([view.ready, new Promise((done) => window.setTimeout(done, PATIENCE_MS))]).then(() => {
      view.root.classList.remove('waiting')
      window.setTimeout(() => old.forEach((node) => node.remove()), FADE_MS)
    })
    return view
  }

  /** Once still, only the neighbours are kept. */
  private settle(): void {
    for (const [at, { node }] of this.slots)
      if (Math.abs(at - this.at) > 1) {
        node.remove()
        this.slots.delete(at)
      }
  }

  /** Draws the pages on both sides of the current one. */
  prepare(): void {
    const number = this.slots.get(this.at)?.view.pageNumber
    if (number === undefined) return
    for (const step of [1, -1] as const) {
      const beside = this.options.beside(number, step)
      const at = this.at + this.side(step)
      if (beside !== undefined) this.place(at, beside)
      else {
        this.slots.get(at)?.node.remove()
        this.slots.delete(at)
      }
    }
  }

  /** Puts the current page in the middle, or a few pixels away while a finger holds it. */
  private move(offset = 0): void {
    this.track.style.transitionDuration = `${this.pace}ms`
    this.track.style.transform = `translateX(calc(${-this.at} * (100% + ${GAP_PX}px) + ${offset}px))`
  }

  /** Distance left before the current page is in the middle, when a slide is not over. */
  private offset(): number {
    const { transform } = getComputedStyle(this.track)
    const x = transform.startsWith('matrix(') ? Number(transform.slice(7, -1).split(',')[4]) : 0
    return x + this.at * this.step()
  }

  /** Pixels from one page to the next. Many Android screens are not a whole number of pixels wide: rounded, the error grows with each page. */
  private step(): number {
    return this.stage.getBoundingClientRect().width + GAP_PX
  }

  private press(event: PointerEvent): void {
    if (!event.isPrimary) return this.letGo() // a second finger: this is a zoom
    this.dragged = false
    if (event.button !== 0 || zoomedIn()) return
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, trail: [{ x: event.clientX, time: event.timeStamp }] }
  }

  private follow(event: PointerEvent): void {
    const { drag } = this
    if (!drag || event.pointerId !== drag.id) return
    // the button was released where we could not see it
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) return this.letGo()
    const point = { x: event.clientX, time: event.timeStamp }
    const caught = drag.caught ?? this.catch(drag, event)
    this.drag = { ...drag, caught, trail: [...drag.trail.filter(({ time }) => point.time - time <= SPEED_MS), point] }
    if (caught) this.move(this.shift(caught, point.x))
  }

  /** The finger has clearly moved sideways: from here the pages follow it. */
  private catch(drag: Drag, event: PointerEvent): Drag['caught'] {
    const dx = Math.abs(event.clientX - drag.x)
    if (dx < DRAG_PX || dx < Math.abs(event.clientY - drag.y)) return undefined
    this.dragged = true
    this.prepare()
    this.stage.setPointerCapture?.(event.pointerId) // keeps following if the finger leaves the page
    const caught = { x: event.clientX, offset: this.offset() } // read before `held` stops a slide that is not over
    this.track.classList.add('held')
    return caught
  }

  /** Where the finger brings the pages, counted from their place. */
  private shift(caught: NonNullable<Drag['caught']>, x: number): number {
    const dx = x - caught.x
    return caught.offset + (this.free(dx) ? dx : dx / 4) // nothing on that side: the page resists
  }

  private free(dx: number): boolean {
    return this.options.beside(this.slots.get(this.at)?.view.pageNumber ?? 0, this.stepTo(dx)) !== undefined
  }

  /** Sliding to the right brings the page that is on the left. */
  private stepTo(dx: number): 1 | -1 {
    return dx > 0 === this.options.rtl() ? 1 : -1
  }

  /** The finger no longer moves the page, which goes back to its place, until it touches the screen again. */
  letGo(): void {
    const caught = this.drag?.caught
    this.drag = undefined
    this.track.classList.remove('held')
    if (caught) this.move()
  }

  private release(event: PointerEvent, lifted: boolean): void {
    const { drag } = this
    if (!drag || event.pointerId !== drag.id) return
    const dx = event.clientX - drag.x
    const speed = lifted ? speedOf(drag, { x: event.clientX, time: event.timeStamp }) : 0
    const quick = Math.abs(dx) > FLICK.px && Math.abs(speed) > FLICK.pxPerMs
    // a quick finger decides by itself, even when it comes back; otherwise the distance does
    const turns = !!drag.caught && lifted && this.free(dx) && (quick ? speed > 0 === dx > 0 : Math.abs(dx) > TURN_PX)
    if (drag.caught && quick) {
      const goal = turns ? Math.sign(dx) * this.step() : 0
      this.pace = glide(goal - this.shift(drag.caught, event.clientX), speed)
    }
    this.letGo()
    if (turns) this.options.turn(this.stepTo(dx))
    this.pace = SLIDE_MS
  }
}
