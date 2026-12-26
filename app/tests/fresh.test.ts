import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest'
import { followVersions, pageVersion } from '../src/fresh'

const home = (version: string) => `<!doctype html><head><meta name="version" content="${version}" /></head>`
const MINUTE = 60_000

describe('the website follows its own versions', () => {
  let worker: EventTarget & { getRegistration: () => Promise<{ update: typeof update }> }
  let update: ReturnType<typeof vi.fn<() => Promise<void>>>
  let quiet: boolean
  let online: boolean
  let listening: MockInstance<typeof document.addEventListener>
  let published: string
  let page: { version: string; quiet: () => boolean; keep: ReturnType<typeof vi.fn<() => void>>; reload: ReturnType<typeof vi.fn<() => void>> }

  const newWorker = async () => {
    worker.dispatchEvent(new Event('controllerchange'))
    await vi.advanceTimersByTimeAsync(0)
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    sessionStorage.clear()
    quiet = true
    online = true
    published = 'old'
    update = vi.fn(async () => {})
    worker = Object.assign(new EventTarget(), { getRegistration: async () => ({ update }) })
    page = { version: 'old', quiet: () => quiet, keep: vi.fn(), reload: vi.fn() }
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(home(published))))
    listening = vi.spyOn(document, 'addEventListener')
    followVersions(worker as unknown as ServiceWorkerContainer, page)
  })

  afterEach(() => {
    for (const [type, listener] of listening.mock.calls) document.removeEventListener(type, listener)
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  test('on a first visit, only keeps the page for offline use', async () => {
    await newWorker()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(page.keep).toHaveBeenCalledTimes(1)
    expect(page.reload).not.toHaveBeenCalled()
  })

  test('loads again when a new version is out', async () => {
    published = 'new'
    await newWorker()
    await vi.advanceTimersByTimeAsync(3000)
    expect(page.reload).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  test('waits for a quiet moment that lasts', async () => {
    published = 'new'
    quiet = false
    await newWorker()
    await vi.advanceTimersByTimeAsync(20 * MINUTE)
    quiet = true
    await vi.advanceTimersByTimeAsync(2000) // the pause between two pages read aloud
    quiet = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(page.reload).not.toHaveBeenCalled()
    quiet = true
    await vi.advanceTimersByTimeAsync(3000)
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  test('never loads again without a connection', async () => {
    published = 'new'
    await newWorker()
    online = false
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(page.reload).not.toHaveBeenCalled()
    online = true
    await vi.advanceTimersByTimeAsync(3000)
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  test('stays as it is when the website does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    await newWorker()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(page.reload).not.toHaveBeenCalled()
  })

  test('never goes round in circles', async () => {
    published = 'new'
    await newWorker()
    await vi.advanceTimersByTimeAsync(3000)
    // the page is open again, and the host answers with the other version
    const reopened = { ...page, version: 'new', reload: vi.fn() }
    followVersions(worker as unknown as ServiceWorkerContainer, reopened)
    published = 'old'
    await newWorker()
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(reopened.reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(6 * MINUTE) // a second version just after the first one is not forgotten
    expect(reopened.reload).toHaveBeenCalledTimes(1)
  })

  test('a page left open looks for changes every half hour, and when it comes back on screen', async () => {
    await vi.advanceTimersByTimeAsync(29 * MINUTE)
    expect(update).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(update).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(update).toHaveBeenCalledTimes(1) // already done a minute ago
    vi.setSystemTime(Date.now() + 40 * MINUTE) // the phone was asleep: its timers did not run
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(update).toHaveBeenCalledTimes(2)
    online = false
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    expect(update).toHaveBeenCalledTimes(2)
  })
})

test('reads the version of a page', () => {
  expect(pageVersion(new DOMParser().parseFromString(home('abc123'), 'text/html'))).toBe('abc123')
  expect(pageVersion(new DOMParser().parseFromString('<p>', 'text/html'))).toBe('')
})
