import { beforeEach, describe, expect, test, vi } from 'vitest'
import { drawUpdatePanel, offerUpdate, updatePanel } from '../src/updatepanel'
import { isNewer, readRelease, Updates, type UpdaterPlugin, type UpdateState } from '../src/updates'

const sha256 = 'a'.repeat(64)
const manifest = (version: string) => JSON.stringify({ version, size: 141_000_000, sha256 })

describe('published version', () => {
  test('compares numbers, not text', () => {
    expect(isNewer('1.0.1', '1.0.0')).toBe(true)
    expect(isNewer('1.10.0', '1.9.9')).toBe(true)
    expect(isNewer('2.0.0', '1.99.99')).toBe(true)
    expect(isNewer('1.0.0', '1.0.0')).toBe(false)
    expect(isNewer('1.0.9', '1.1.0')).toBe(false)
    expect(isNewer('1.0.1', '1.0')).toBe(true)
  })

  test('refuses an incomplete or malicious description', () => {
    expect(readRelease(manifest('1.2.3'))).toEqual({ version: '1.2.3', size: 141_000_000, sha256 })
    for (const bad of [{ version: '../x', size: 1, sha256 }, { version: '1.0', size: 1, sha256 }, { version: '1.0.0', size: 0, sha256 }, { version: '1.0.0', size: 1, sha256: 'x' }, {}])
      expect(() => readRelease(JSON.stringify(bad))).toThrow()
    expect(() => readRelease('<html>')).toThrow()
  })
})

describe('update', () => {
  let steps: UpdateState['step'][]
  let plugin: { [K in keyof UpdaterPlugin]: ReturnType<typeof vi.fn> }
  let events: Record<string, (value?: unknown) => void>
  let updates: Updates
  let watched: boolean

  beforeEach(() => {
    steps = []
    events = {}
    watched = true
    plugin = {
      started: vi.fn(async () => ({ version: '1.0.0' })),
      latest: vi.fn(async () => ({ manifest: manifest('1.0.1') })),
      prepared: vi.fn(async () => ({ ready: false })),
      download: vi.fn(async () => ({ web: false })),
      restart: vi.fn(async () => {}),
      install: vi.fn(async () => {}),
      addListener: vi.fn(async (name: string, listener: () => void) => { events[name] = listener }),
    }
    updates = new Updates(plugin as unknown as UpdaterPlugin, '1.0.0', (state) => {
      steps.push(state.step)
      const panel = document.querySelector<HTMLElement>('.updates')
      if (panel) drawUpdatePanel(panel, updates, 'en')
    }, () => watched)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  test('one tap downloads and installs', async () => {
    await updates.check()
    expect(plugin.download).not.toHaveBeenCalled()
    expect(updates.waiting).toBe(true)
    await updates.update()
    expect(steps).toEqual(['checking', 'available', 'downloading', 'ready', 'installing', 'ready'])
    expect(plugin.install).toHaveBeenCalledWith({ version: '1.0.1', ask: false })
    expect(plugin.restart).not.toHaveBeenCalled()
  })

  test('one tap downloads and opens a version that needs no install', async () => {
    plugin.download.mockResolvedValue({ web: true })
    await updates.check()
    await updates.update()
    expect(plugin.restart).toHaveBeenCalledTimes(1)
    expect(plugin.install).not.toHaveBeenCalled()
  })

  test('does not interrupt someone who went back to the book during the download', async () => {
    watched = false
    await updates.check()
    await updates.update()
    expect(plugin.install).not.toHaveBeenCalled()
    expect(updates.state.step).toBe('ready')
    plugin.download.mockResolvedValue({ web: true })
    await updates.check()
    await updates.update()
    expect(plugin.restart).not.toHaveBeenCalled()
  })

  test('does not offer to install again while Android is installing', async () => {
    let answer = (): void => {}
    plugin.install.mockImplementation(() => new Promise<void>((done) => { answer = done }))
    await updates.check()
    const run = updates.update()
    await vi.waitFor(() => expect(updates.state.step).toBe('installing'))
    expect(updatePanel(updates, 'en').querySelector('button')).toBeNull()
    void updates.finish()
    void updates.update()
    expect(plugin.install).toHaveBeenCalledTimes(1)
    answer() // the user declined
    await run
    expect(updatePanel(updates, 'en').querySelector('button')?.textContent).toBe('Install')
  })

  test('a version that is already here and needs no install is not offered: it opened by itself', async () => {
    plugin.prepared.mockResolvedValue({ ready: true, web: true })
    expect(await updates.atLaunch()).toBe(false)
    expect(updates.waiting).toBe(false)
  })

  test('a version that never started on this phone is not offered again', async () => {
    plugin.prepared.mockResolvedValue({ ready: false, refused: true, download: 5 })
    await updates.atLaunch()
    expect(updates.state.step).toBe('current')
    expect(plugin.download).not.toHaveBeenCalled()
  })

  test('goes on with the install when Android closed the app after the permission', async () => {
    plugin.prepared.mockResolvedValue({ ready: true, web: false, resume: true })
    expect(await updates.atLaunch()).toBe(false)
    expect(plugin.install).toHaveBeenCalledTimes(1)
  })

  test('announces what is really downloaded, or the whole app when Android cannot tell', async () => {
    plugin.prepared.mockResolvedValue({ ready: false, download: 3_100_000 })
    await updates.check()
    expect(plugin.prepared).toHaveBeenCalledWith({ version: '1.0.1', size: 141_000_000 })
    expect(updatePanel(updates, 'en').querySelector('button')?.textContent).toBe('Update (4 MB)')
    await updates.update()
    expect(plugin.download).toHaveBeenCalledWith({ version: '1.0.1', size: 141_000_000, sha256, download: 3_100_000 })
    plugin.prepared.mockResolvedValue({ ready: false })
    await updates.check()
    expect(updatePanel(updates, 'en').querySelector('button')?.textContent).toBe('Update (141 MB)')
  })

  test('says when everything is up to date', async () => {
    plugin.latest.mockResolvedValue({ manifest: manifest('1.0.0') })
    await updates.check()
    expect(updates.state.step).toBe('current')
    expect(updates.waiting).toBe(false)
  })

  test('at launch, tells that there is a version, and downloads nothing', async () => {
    expect(await updates.atLaunch()).toBe(true)
    expect(updates.state.step).toBe('available')
    expect(updates.waiting).toBe(true)
    expect(plugin.download).not.toHaveBeenCalled()
    expect(plugin.install).not.toHaveBeenCalled()
  })

  test('at launch, says nothing when everything is up to date', async () => {
    plugin.latest.mockResolvedValue({ manifest: manifest('1.0.0') })
    expect(await updates.atLaunch()).toBe(false)
  })

  test('at launch, offers the version already downloaded', async () => {
    plugin.prepared.mockResolvedValue({ ready: true })
    expect(await updates.atLaunch()).toBe(true)
    expect(plugin.download).not.toHaveBeenCalled()
  })

  test('offline: silent at launch, a message when the user asked', async () => {
    plugin.latest.mockRejectedValue(new Error('offline'))
    await updates.atLaunch()
    expect(updates.state.step).toBe('idle')
    await updates.check()
    expect(updates.state.step).toBe('error')
  })

  test('a version already found stays on offer when the connection drops', async () => {
    await updates.atLaunch()
    plugin.latest.mockRejectedValue(new Error('offline'))
    await updates.atLaunch()
    expect(updates.state.step).toBe('available')
  })

  test('after a failed download, the user can try again', async () => {
    plugin.download.mockRejectedValueOnce(new Error('cut'))
    await updates.check()
    await updates.update()
    expect(updates.state.step).toBe('error')
    await updates.update()
    expect(updates.state.step).toBe('ready')
  })

  test('reports a missing permission, then a refusal from Android', async () => {
    plugin.install.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'NOT_ALLOWED' }))
    await updates.check()
    await updates.update()
    expect(updates.state.step).toBe('forbidden')
    expect(updatePanel(updates, 'en').querySelector('.told')?.textContent).toContain('Turn the switch on') // before the phone's settings open
    plugin.install.mockRejectedValueOnce(new Error('refused'))
    await updates.finish()
    expect(plugin.install).toHaveBeenLastCalledWith({ version: '1.0.1', ask: true })
    expect(updates.state.step).toBe('error')
  })

  test('follows progress and ignores duplicate requests', async () => {
    let finish = (): void => {}
    plugin.download.mockImplementation(() => new Promise((done) => { finish = () => done({ web: false }) }))
    await updates.check()
    const first = updates.update()
    void updates.update()
    void updates.check()
    events.progress({ percent: 42 })
    expect(updates.state).toMatchObject({ step: 'downloading', percent: 42 })
    finish()
    await first
    expect(plugin.download).toHaveBeenCalledTimes(1)
    expect(plugin.latest).toHaveBeenCalledTimes(1)
  })

  describe('the card shown at launch', () => {
    const inside = (selector: string) => [...document.querySelectorAll<HTMLElement>(`.offer ${selector}`)]
    const tap = (label: string) => inside('button').find((button) => button.textContent === label)!.click()

    beforeEach(async () => {
      document.body.replaceChildren()
      plugin.prepared.mockResolvedValue({ ready: false, download: 1_200_000 })
      await updates.atLaunch()
      offerUpdate(updates, 'en')
    })

    test('names the version once, gives the size, and waits', () => {
      expect(inside('.title')[0].textContent).toBe('Version 1.0.1 is available.')
      expect(inside('.told')[0].textContent).toBe('')
      expect(inside('button').map((button) => button.textContent)).toEqual(['', 'Update (2 MB)', 'Later'])
      expect(plugin.download).not.toHaveBeenCalled()
    })

    test('"Later" and the cross close it and download nothing', () => {
      tap('Later')
      expect(document.querySelector('.offer')).toBeNull()
      expect(offerUpdate(updates, 'en')).toBe('Version 1.0.1 is available.')
      inside('[aria-label="Close"]')[0].click()
      expect(document.querySelector('.offer')).toBeNull()
      expect(plugin.download).not.toHaveBeenCalled()
    })

    test('is not a window: the book stays usable', () => {
      expect(document.querySelector('dialog')).toBeNull()
    })

    test('one tap does the rest, and shows how far it is', async () => {
      let finish = (): void => {}
      plugin.download.mockImplementation(() => new Promise((done) => { finish = () => done({ web: true }) }))
      tap('Update (2 MB)')
      events.progress({ percent: 40 })
      expect((inside('progress')[0] as HTMLProgressElement).value).toBe(40)
      expect(inside('button').map((button) => button.textContent)).toEqual(['']) // only the cross: closing does not cancel
      finish()
      await vi.waitFor(() => expect(plugin.restart).toHaveBeenCalledTimes(1))
      expect(plugin.install).not.toHaveBeenCalled()
    })

    test('asks again when the whole app has to be downloaded after all', async () => {
      plugin.download.mockRejectedValueOnce(new Error('not rebuilt'))
      plugin.prepared.mockResolvedValue({ ready: false, download: 138_000_000 })
      tap('Update (2 MB)')
      await vi.waitFor(() => expect(inside('.problem')).toHaveLength(1))
      expect(plugin.download).toHaveBeenCalledTimes(1)
      tap('Update (138 MB)')
      expect(plugin.download).toHaveBeenLastCalledWith(expect.objectContaining({ download: 138_000_000 }))
    })

    test('after a cut, the same button tries again', async () => {
      plugin.download.mockRejectedValueOnce(new Error('cut'))
      tap('Update (2 MB)')
      await vi.waitFor(() => expect(inside('.problem')).toHaveLength(1))
      tap('Update (2 MB)')
      await vi.waitFor(() => expect(plugin.install).toHaveBeenCalledTimes(1))
    })
  })
})
