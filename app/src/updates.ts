import { registerPlugin } from '@capacitor/core'

/** Published version, as described by latest.json in the GitHub releases. */
export interface Release {
  readonly version: string
  readonly size: number
  readonly sha256: string
}

/** Version on offer. The installed app already has most of it, so less than its size is downloaded. */
export interface Offer extends Release {
  readonly download: number
}

/** What the phone already has of a version. */
export interface Prepared {
  readonly ready: boolean
  /** it opens without an install: only pages, sounds or texts changed */
  readonly web?: boolean
  readonly download?: number
  /** it never started on this phone */
  readonly refused?: boolean
  /** the user has just allowed installs, but Android closed the app at that moment */
  readonly resume?: boolean
}

/** Android side. Missing from the website and the Google Play build, which update in other ways. */
export interface UpdaterPlugin {
  /** ok: the first page is on screen. A version that never says so is dropped for the previous one. */
  started(options: { ok: boolean }): Promise<{ version: string }>
  latest(): Promise<{ manifest: string }>
  prepared(options: { version: string; size: number }): Promise<Prepared>
  /** Never downloads more than what the user saw on the button: it fails instead, and prepared() gives the new size. */
  download(options: Offer): Promise<{ web: boolean }>
  /** Opens a version that needs no install. */
  restart(): Promise<void>
  /** ask: opens the phone's settings if installs are not allowed yet; otherwise it fails with NOT_ALLOWED. Ends only if the user declines or does not answer: an install closes the app. */
  install(options: { version: string; ask: boolean }): Promise<void>
  addListener(event: 'progress', listener: (progress: { percent: number }) => void): Promise<unknown>
}

export type UpdateState =
  | { readonly step: 'idle' | 'checking' | 'current' }
  | { readonly step: 'available' | 'installing' | 'forbidden'; readonly release: Offer }
  | { readonly step: 'ready'; readonly release: Offer; readonly web: boolean }
  | { readonly step: 'downloading'; readonly release: Offer; readonly percent: number }
  | { readonly step: 'error'; readonly release?: Offer }

export const updater = registerPlugin<UpdaterPlugin>('Updater')

const VERSION = /^\d{1,3}\.\d{1,2}\.\d{1,2}$/

export function readRelease(text: string): Release {
  const { version, size, sha256 } = JSON.parse(text) as Partial<Release>
  if (typeof version !== 'string' || !VERSION.test(version)) throw new Error('Unreadable version number')
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) throw new Error('Unreadable size')
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Unreadable hash')
  return { version, size, sha256 }
}

export function isNewer(version: string, installed: string): boolean {
  const [a, b] = [version, installed].map((text) => text.split('.').map(Number))
  const at = a.findIndex((part, i) => part !== (b[i] ?? 0))
  return at >= 0 && a[at] > (b[at] ?? 0)
}

/** Finds, downloads and opens or installs new versions. */
export class Updates {
  private current: UpdateState = { step: 'idle' }

  /** watched: true while the update is on screen and nothing plays, so that one tap is enough for all the steps. */
  constructor(private readonly plugin: UpdaterPlugin, readonly installed: string, private readonly onChange: (state: UpdateState) => void, private readonly watched: () => boolean) {
    void plugin.addListener('progress', ({ percent }) => {
      if (this.current.step === 'downloading') this.set({ ...this.current, percent })
    })
  }

  get state(): UpdateState {
    return this.current
  }

  /** A version is waiting for the user: the settings button shows it. One that opens by itself is not. */
  get waiting(): boolean {
    return this.current.step === 'available' || (this.current.step === 'ready' && !this.current.web)
  }

  async check(): Promise<void> {
    if (this.busy) return
    try {
      await this.look()
    } catch (error) {
      this.fail('Update check failed', error)
    }
  }

  /** At launch, only looks, and failures stay silent. Returns true if there is a version to offer. */
  async atLaunch(): Promise<boolean> {
    if (this.busy) return false
    const before = this.current
    try {
      const resume = await this.look()
      if (!resume) return this.waiting
      await this.finish()
    } catch (error) {
      console.warn('Update check postponed', error)
      this.set(before.step === 'available' || before.step === 'ready' ? before : { step: 'idle' })
    }
    return false
  }

  /** Downloads the version, then opens or installs it, unless the user went back to the book meanwhile. */
  async update(): Promise<void> {
    if (this.busy || !('release' in this.current) || !this.current.release) return
    const { release } = this.current
    try {
      this.set({ step: 'downloading', release, percent: 0 })
      const { web } = await this.plugin.download(release)
      this.set({ step: 'ready', release, web })
    } catch (error) {
      // it may take the whole app after all: the button then shows that size, and the user decides again
      const { download } = await this.plugin.prepared(release).catch((): Partial<Prepared> => ({}))
      this.fail('Update download failed', error, { ...release, download: download ?? release.download })
      return
    }
    if (this.watched()) await this.finish()
  }

  /** Opens or installs a version that is ready. */
  async finish(): Promise<void> {
    if (this.current.step !== 'ready' && this.current.step !== 'forbidden') return
    const { release } = this.current
    const ask = this.current.step === 'forbidden' // the user has read why: some phones then show an alarming page
    if (this.current.step === 'ready' && this.current.web) {
      await this.plugin.restart()
      return
    }
    this.set({ step: 'installing', release })
    try {
      await this.plugin.install({ version: release.version, ask })
      this.set({ step: 'ready', release, web: false })
    } catch (error) {
      if ((error as { code?: string }).code === 'NOT_ALLOWED') this.set({ step: 'forbidden', release })
      else this.fail('Update install failed', error, release)
    }
  }

  private get busy(): boolean {
    return ['checking', 'downloading', 'installing'].includes(this.current.step)
  }

  /** Returns true if an install that the user started has to go on. */
  private async look(): Promise<boolean> {
    this.set({ step: 'checking' })
    const { manifest } = await this.plugin.latest()
    const published = readRelease(manifest)
    if (!isNewer(published.version, this.installed)) {
      this.set({ step: 'current' })
      return false
    }
    const { ready, web = false, download = published.size, refused, resume = false } = await this.plugin.prepared({ version: published.version, size: published.size })
    const release = { ...published, download }
    // the phone keeps the version that works, and waits for the next one
    this.set(refused ? { step: 'current' } : ready ? { step: 'ready', release, web } : { step: 'available', release })
    return ready && !web && resume
  }

  private fail(message: string, error: unknown, release?: Offer): void {
    console.error(message, error)
    this.set({ step: 'error', release })
  }

  private set(state: UpdateState): void {
    this.current = state
    this.onChange(state)
  }
}
