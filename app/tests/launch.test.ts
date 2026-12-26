import { readFileSync } from 'node:fs'
import { beforeEach, expect, test, vi } from 'vitest'

// The whole app starts here, as on Android, with a fake updater: this protects what the privacy policy promises.
const plugin = vi.hoisted(() => ({
  started: vi.fn(async () => ({ version: '1.0.0' })),
  latest: vi.fn(async () => ({ manifest: JSON.stringify({ version: '1.0.1', size: 138_000_000, sha256: 'a'.repeat(64) }) })),
  prepared: vi.fn(async () => ({ ready: false, download: 1_200_000 })),
  download: vi.fn(async () => ({ web: true })),
  restart: vi.fn(async () => {}),
  install: vi.fn(async () => {}),
  addListener: vi.fn(async () => {}),
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true }, registerPlugin: () => plugin }))
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => {}), exitApp: vi.fn() } }))
vi.mock('@fontsource-variable/readex-pro', () => ({}))

const later = (ms = 150) => new Promise((done) => setTimeout(done, ms))

async function launch(settings: object, offered?: number): Promise<void> {
  localStorage.setItem('qaidah.settings', JSON.stringify(settings))
  if (offered) localStorage.setItem('qaidah.updateOffered', String(offered))
  await import('../src/main')
  await vi.waitFor(() => expect(plugin.started).toHaveBeenCalledTimes(1), { timeout: 5000 })
  await later()
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  localStorage.clear()
  document.body.innerHTML = '<div id="app"></div>'
  HTMLImageElement.prototype.decode = async () => {}
  URL.createObjectURL ??= () => 'blob:page'
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(readFileSync(`public/${String(url).replace(/^\.?\//, '')}`))))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

const offer = () => document.querySelector('.offer')

test('tells about a new version and downloads nothing', async () => {
  await launch({ ui: 'en' })
  expect(offer()?.textContent).toContain('Version 1.0.1 is available.')
  expect(plugin.started).toHaveBeenCalledWith({ ok: true })
  expect(plugin.download).not.toHaveBeenCalled()
})

test('asks GitHub nothing when the user does not want to be told', async () => {
  for (const settings of [{ notifyUpdates: false }, { autoUpdate: false }]) {
    vi.resetModules()
    vi.clearAllMocks()
    await launch(settings)
    expect(plugin.latest).not.toHaveBeenCalled()
    expect(plugin.prepared).not.toHaveBeenCalled()
    expect(offer()).toBeNull()
  }
})

test('shows the card at most once a day', async () => {
  await launch({ ui: 'en' }, Date.now() - 60_000)
  expect(plugin.latest).toHaveBeenCalled()
  expect(offer()).toBeNull()
  expect(document.querySelector('[data-key="settings"]')?.classList.contains('news')).toBe(true)
})
