import { readFileSync } from 'node:fs'
import { beforeEach, expect, test, vi } from 'vitest'

// Runs the real worker with a store and a network that fit in a few lines.
const SITE = 'https://site.test/'
const source = readFileSync('sw.template.js', 'utf8').replace('__VERSION__', 'v1').replace('__SHELL__', "['./', './data/book.json']")
const home = (version) => `<meta name="version" content="${version}" />`

let listeners, stores, online, network, asked

class FakeRequest {
  constructor(input, init = {}) {
    this.url = new URL(input.url ?? input, SITE).href
    this.method = 'GET'
    this.headers = new Headers(input.headers)
    this.mode = input.mode ?? 'cors'
    this.cache = init.cache ?? input.cache ?? 'default'
  }
}

const urlOf = (request) => new URL(request.url ?? request, SITE).href
const openStore = (name) => {
  if (!stores.has(name)) stores.set(name, new Map())
  const store = stores.get(name)
  const put = async (request, response) => void store.set(urlOf(request), response)
  return {
    match: async (request) => store.get(urlOf(request))?.clone(),
    put,
    delete: async (request) => store.delete(urlOf(request)),
    addAll: async (requests) => { for (const request of requests) await put(request, await get(request)) },
  }
}

async function get(request) {
  asked.push(`${urlOf(request).replace(SITE, '/')} ${request.cache ?? 'default'}`)
  if (!online) throw new TypeError('offline')
  return new Response(network[urlOf(request).replace(SITE, '/')])
}

async function open(path, mode = 'cors') {
  const waiting = []
  let answer
  listeners.fetch({ request: Object.assign(new FakeRequest(path), { mode }), respondWith: (response) => { answer = response }, waitUntil: (work) => waiting.push(work) })
  const text = await (await answer).text()
  await Promise.all(waiting)
  return text
}

/** The browser starts the worker, for the first time or after stopping it. */
function start() {
  listeners = {}
  const caches = { open: async (name) => openStore(name), keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name) }
  const self = { addEventListener: (name, listener) => { listeners[name] = listener }, location: { origin: new URL(SITE).origin }, skipWaiting: async () => {}, clients: { claim: vi.fn(async () => {}) } }
  new Function('self', 'caches', 'fetch', 'Request', source)(self, caches, get, FakeRequest)
}

beforeEach(async () => {
  stores = new Map()
  online = true
  asked = []
  network = { '/': home('v1'), '/data/book.json': 'book 1', '/audio/007.mp3': 'sound 1', '/pages/7.svg': 'page 1' }
  start()
  let installed
  listeners.install({ waitUntil: (work) => { installed = work } })
  await installed
})

test('a sound already heard opens without the network, even offline', async () => {
  expect(await open('/audio/007.mp3')).toBe('sound 1')
  asked = []
  online = false
  expect(await open('/audio/007.mp3')).toBe('sound 1')
  expect(asked).toEqual([])
  expect(await open('/', 'navigate')).toContain('v1')
  expect(await open('/data/book.json')).toBe('book 1')
})

test('when a new version is out, its page never gets an old sound', async () => {
  await open('/', 'navigate')
  await open('/audio/007.mp3')
  network = { '/': home('v2'), '/data/book.json': 'book 2', '/audio/007.mp3': 'sound 2' }
  expect(await open('/', 'navigate')).toContain('v2')
  expect(await open('/data/book.json')).toBe('book 2')
  expect(await open('/audio/007.mp3')).toBe('sound 2')
  start() // the browser stopped the worker in between
  expect(await open('/audio/007.mp3')).toBe('sound 2')
  // and the store of the old version stays whole: offline, everything in it goes together
  online = false
  expect(await open('/', 'navigate')).toContain('v1')
  expect(await open('/data/book.json')).toBe('book 1')
})

test('asks the host whether a file changed, instead of trusting a recent copy', async () => {
  expect(asked).toEqual(['/ no-cache', '/data/book.json no-cache'])
  asked = []
  await open('/audio/007.mp3')
  await open('/data/book.json')
  await open('/', 'navigate')
  expect(asked).toEqual(['/audio/007.mp3 no-cache', '/data/book.json no-cache', '/ no-cache'])
})
