// Pages, sounds and data that were already opened stay available offline.
// VERSION changes whenever a published file changes, so old sounds never mix with new timings.
const VERSION = '__VERSION__'
const SHELL = __SHELL__
const CACHE = `qaidah-${VERSION}`
const LASTING = /\/(pages|audio|icons|assets)\//
/** Kept with the files while the page on screen is newer than this worker, whose own files are then too old for it. */
const OUTDATED = './outdated'
/** the browser may stop the worker at any time: it reads the mark again when it restarts */
let outdated

async function isOutdated(cache) {
  outdated ??= !!(await cache.match(OUTDATED))
  return outdated
}

async function setOutdated(cache, value) {
  if ((await isOutdated(cache)) === value) return
  outdated = value
  await (value ? cache.put(OUTDATED, new Response('')) : cache.delete(OUTDATED)).catch((error) => console.warn('Not marked as outdated', error))
}

/**
 * The host lets browsers reuse a file for ten minutes: just after a version is published, that would mix the two.
 * A page can't be copied as a request, so it is asked for by its address.
 */
const fresh = (request) =>
  request.mode === 'navigate' ? new Request(request.url, { cache: 'no-cache', redirect: 'manual' }) : new Request(request, { cache: 'no-cache' })

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'no-cache' })))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  const clean = async () => {
    const old = (await caches.keys()).filter((key) => key.startsWith('qaidah-') && key !== CACHE)
    await Promise.all(old.map((key) => caches.delete(key)))
    await self.clients.claim()
  }
  event.waitUntil(clean())
})

/** Storage full: the page still shows, it is just not kept. */
function keep(event, cache, response) {
  if (response.status !== 200) return
  // home page returned instead of a missing sound or page: never keep it
  if (LASTING.test(event.request.url) && response.headers.get('content-type')?.includes('text/html')) return
  event.waitUntil(cache.put(event.request, response.clone()).catch((error) => console.warn('Not cached for offline use', error)))
}

async function cacheFirst(event) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(event.request)
  const old = await isOutdated(cache)
  if (hit && !old) return hit
  try {
    const response = await fetch(fresh(event.request))
    if (!old) keep(event, cache, response)
    return response
  } catch (error) {
    if (hit) return hit
    throw error
  }
}

async function networkFirst(event) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(fresh(event.request))
    if (event.request.mode === 'navigate' && response.ok) await setOutdated(cache, !(await response.clone().text()).includes(VERSION))
    if (!(await isOutdated(cache))) keep(event, cache, response)
    return response
  } catch (error) {
    const hit = await cache.match(event.request, { ignoreSearch: true })
    if (hit) return hit
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.headers.has('range')) return
  if (new URL(request.url).origin !== self.location.origin) return
  event.respondWith(LASTING.test(request.url) ? cacheFirst(event) : networkFirst(event))
})
