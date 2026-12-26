/**
 * The website stays up to date by itself. Opening it always gives the newest version. A page left open looks for
 * changes from time to time, and loads again at a quiet moment, in the same place. The Android app has its own updates.
 */
const LOOK_MS = 30 * 60 * 1000
const TICK_MS = 1000
/** a little less: timers are never exact, and a check must not be skipped for a few milliseconds */
const LOOK_AGAIN_MS = LOOK_MS - 60 * 1000
/** quiet seconds in a row: between two pages read aloud, nothing plays for a moment either */
const QUIET_TICKS = 3
/** just after a version is published, the host may answer with the old one and the new one in turn */
const REST_MS = 10 * 60 * 1000
const REFRESHED = 'qaidah.refreshed'

export interface OpenPage {
  /** version of the website this page was opened with */
  readonly version: string
  /** nobody is listening, answering or touching the page */
  quiet(): boolean
  /** the new version starts with an empty store: what is on screen has to be kept again */
  keep(): void
  reload(): void
}

export function pageVersion(root: ParentNode = document): string {
  return root.querySelector<HTMLMetaElement>('meta[name="version"]')?.content ?? ''
}

export function followVersions(worker: ServiceWorkerContainer, page: OpenPage): void {
  let looked = Date.now()
  let ticker = 0

  const look = async (): Promise<void> => {
    if (!navigator.onLine || Date.now() - looked < LOOK_AGAIN_MS) return
    looked = Date.now()
    try {
      await (await worker.getRegistration())?.update()
    } catch (error) {
      console.warn('Changes not checked', error)
    }
  }
  setInterval(() => void look(), LOOK_MS)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void look())

  // on a first visit too, when offline mode becomes ready
  worker.addEventListener('controllerchange', () => void (async () => {
    if (await isPublished(page.version)) page.keep()
    else ticker ||= refreshWhenQuiet(page)
  })())
}

/** Without an answer, the page stays as it is. */
async function isPublished(version: string): Promise<boolean> {
  try {
    const response = await fetch('./', { cache: 'no-cache' })
    if (!response.ok) return true
    return pageVersion(new DOMParser().parseFromString(await response.text(), 'text/html')) === version
  } catch {
    return true
  }
}

function refreshWhenQuiet(page: OpenPage): number {
  let quiet = 0
  const ticker = window.setInterval(() => {
    quiet = navigator.onLine && page.quiet() && !refreshedLately() ? quiet + 1 : 0
    if (quiet < QUIET_TICKS) return
    window.clearInterval(ticker)
    sessionStorage.setItem(REFRESHED, String(Date.now()))
    page.reload()
  }, TICK_MS)
  return ticker
}

const refreshedLately = (): boolean => Date.now() - Number(sessionStorage.getItem(REFRESHED) ?? 0) < REST_MS
