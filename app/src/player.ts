import { fetchFile } from './file'
import { passagesOf, type Passage, type PlayOptions } from './passage'
import { decodeRecording, RATE } from './recording'
import type { Clip } from './sequence'
import { stretch } from './stretch'

export interface PlayerEvents {
  onClip(clip: Clip, echoing: boolean): void
  onStop(finished: boolean): void
  onError(error: unknown): void
}

/** A sound that starts or stops at once makes the speaker click. */
const FADE_S = 0.004
/** A sound is always asked for a little ahead: what is already late when it starts would be missing at its end. */
const AHEAD_S = 0.005
/** After a few seconds without a sound, a speaker may be asleep and miss the first moment of the next one. */
const ASLEEP_AFTER_S = 3
const WAKE_S = 0.08
/** Without a touch, a browser may never let the sound start. */
const REFUSED_MS = 1500
/** After a call, an iPhone may say that the audio runs when its clock is stopped. */
const STUCK_MS = 1000
/** Silent for this long, the audio is switched off to spare the battery. */
const IDLE_MS = 45_000

/** On the samples of the recording: between two of them, browsers blur the sound. */
const onSample = (seconds: number): number => Math.ceil(seconds * RATE - 1e-6) / RATE

/** What a passage gives to the speaker. */
interface Voice {
  readonly buffer: AudioBuffer
  readonly offset: number
  readonly length: number
}

interface Sounding {
  readonly source: AudioBufferSourceNode
  readonly volume: GainNode
}

/**
 * Plays the recording of a page from memory. An <audio> element would be simpler, but an iPhone takes about
 * a second to start one, at each touch.
 */
export class Player {
  private audio: AudioContext | undefined
  private recording: AudioBuffer | undefined
  private source = ''
  private loading: Promise<void> | undefined
  /** each recording asked for replaces the one before, even if that one arrives later */
  private request = 0
  private decoding: Promise<unknown> = Promise.resolve()
  private sounding: Sounding | undefined
  /** from the touch to the end of the last pause */
  private active = false
  /** the same, once the audio runs */
  private reading = false
  /** the audio was asked to switch off: it may still say that it runs */
  private resting = false
  /** when the last sound ended, or will end, on the clock of the audio */
  private quietFrom = -Infinity
  private timer: number | undefined
  private watch: number | undefined
  private idle: number | undefined
  private run = 0

  constructor(private readonly events: PlayerEvents) {}

  get playing(): boolean {
    return this.active
  }

  load(url: string): Promise<void> {
    if (url === this.source && this.loading) return this.loading
    this.stop(false)
    this.source = url
    this.recording = undefined // frees the memory before the next one needs it
    const request = ++this.request
    const wanted = (): boolean => request === this.request
    const loading = this.fetchAudio(url, wanted).catch((error: unknown) => {
      if (wanted()) this.source = '' // allows another try
      throw error
    })
    this.loading = loading
    return loading
  }

  private async fetchAudio(url: string, wanted: () => boolean): Promise<void> {
    const response = await fetchFile(url)
    const mp3 = await response.blob()
    // one at a time: a long recording takes 100 MB, and pages can be turned quickly
    const decoded = this.decoding.then(() => (wanted() ? decodeRecording(mp3) : undefined))
    this.decoding = decoded.then(() => {}, () => {}) // the queue keeps neither the recording nor the error
    const recording = await decoded
    if (wanted()) this.recording = recording
  }

  private get context(): AudioContext {
    if (this.audio) return this.audio
    // otherwise an iPhone in silent mode plays nothing, and stops when the screen is locked
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } }
    if (audioSession) audioSession.type = 'playback'
    const audio = (this.audio = new AudioContext({ sampleRate: RATE }))
    // a call, or another app that takes the sound: stop cleanly
    audio.addEventListener('statechange', () => {
      if (audio === this.audio && this.reading && audio.state !== 'running') this.stop(false)
    })
    this.quietFrom = -Infinity
    return audio
  }

  /** Call this during a touch: browsers only let a page start its audio then, and the recording may still be on its way. */
  unlock(): void {
    const { context } = this
    if (!this.active) this.rest()
    if (context.state !== 'running' || this.resting) context.resume().catch((error: unknown) => console.warn('Audio not started', error))
  }

  /** Switches the audio off later, if nothing is played meanwhile. */
  private rest(): void {
    window.clearTimeout(this.idle)
    this.idle = window.setTimeout(() => {
      this.resting = true
      this.audio?.suspend().catch((error: unknown) => console.warn('Audio not switched off', error))
    }, IDLE_MS)
  }

  /** Time of the first sound, once the audio runs. */
  private async wake(): Promise<number> {
    const { context } = this
    window.clearTimeout(this.idle)
    if (context.state !== 'running' || this.resting) {
      this.resting = false
      await Promise.race([context.resume(), new Promise((done) => setTimeout(done, REFUSED_MS))])
      if (context.state !== 'running') throw new DOMException('The browser waits for a touch', 'NotAllowedError')
      this.quietFrom = -Infinity
    }
    const now = context.currentTime
    return now - this.quietFrom > ASLEEP_AFTER_S ? now + WAKE_S : now
  }

  async play(clips: readonly Clip[], options: PlayOptions): Promise<void> {
    this.halt()
    if (!clips.length || !this.recording) return
    const run = ++this.run
    this.active = true
    this.events.onClip(clips[0], false) // at once, even if the audio still has to wake up
    try {
      const at = await this.wake()
      if (run !== this.run) return
      this.reading = true
      const { context } = this
      const began = context.currentTime
      this.watch = window.setTimeout(() => {
        if (run === this.run && context.currentTime <= began) this.fail(new Error('The clock of the audio is stopped'))
      }, STUCK_MS)
      this.follow(passagesOf(clips, options), 0, at, options.rate, run)
    } catch (error) {
      if (run === this.run) this.fail(error)
    }
  }

  /** The audio may be broken for good, so the next touch starts with a new one. */
  private fail(error: unknown): void {
    this.stop(false)
    window.clearTimeout(this.idle)
    const { audio } = this
    this.audio = undefined
    audio?.close().catch((failure: unknown) => console.warn('Audio not closed', failure))
    this.events.onError(error)
  }

  stop(finished = false): void {
    const was = this.active
    this.run++
    this.halt()
    if (was) this.events.onStop(finished)
  }

  private halt(): void {
    this.active = false
    this.reading = false
    window.clearTimeout(this.timer)
    window.clearTimeout(this.watch)
    if (this.audio) this.rest()
    if (!this.sounding) return
    const { source, volume } = this.sounding
    this.sounding = undefined
    source.onended = null
    const now = source.context.currentTime
    this.quietFrom = now
    volume.gain.cancelScheduledValues(now)
    volume.gain.setTargetAtTime(0, now, FADE_S)
    source.stop(now + FADE_S * 8)
  }

  /** Plays the passages one after the other. The clock of the audio decides, so nothing is late when the page is hidden. */
  private follow(passages: readonly Passage[], index: number, at: number, rate: number, run: number): void {
    const passage = passages[index]
    if (!passage) {
      const wait = (at - this.context.currentTime) * 1000
      if (wait > 0) this.timer = window.setTimeout(() => this.stop(true), wait)
      else this.stop(true)
      return
    }
    // changing the speed takes a moment: the start is chosen after it
    const voice = this.voice(passage, rate)
    const start = onSample(Math.max(at, this.context.currentTime + AHEAD_S))
    const end = start + voice.length
    const source = this.sound(voice, start, end)
    this.light(passage, index ? 0 : 1, start, rate)
    source.onended = () => {
      if (run !== this.run) return
      this.sounding = undefined
      window.clearTimeout(this.timer)
      try {
        if (passage.echo) this.events.onClip(passage.clips[0], true)
        this.follow(passages, index + 1, end + passage.pause, rate, run)
      } catch (error) {
        this.fail(error)
      }
    }
  }

  private voice({ from, to }: Passage, rate: number): Voice {
    const recording = this.recording!
    const first = Math.round(from * RATE)
    const samples = Math.min(Math.round(to * RATE), recording.length) - first
    if (rate === 1) return { buffer: recording, offset: first / RATE, length: samples / RATE }
    const changed = stretch(recording.getChannelData(0).subarray(first, first + samples), rate)
    const buffer = this.context.createBuffer(1, changed.length, RATE)
    buffer.copyToChannel(changed, 0)
    return { buffer, offset: 0, length: changed.length / RATE }
  }

  private sound({ buffer, offset, length }: Voice, start: number, end: number): AudioBufferSourceNode {
    const { context } = this
    const source = context.createBufferSource()
    const volume = context.createGain()
    source.buffer = buffer
    volume.gain.setValueAtTime(0, start)
    volume.gain.linearRampToValueAtTime(1, start + FADE_S)
    volume.gain.setValueAtTime(1, end - FADE_S)
    volume.gain.linearRampToValueAtTime(0, end)
    source.connect(volume).connect(context.destination)
    source.start(start, offset, length)
    this.sounding = { source, volume }
    this.quietFrom = end
    return source
  }

  /** Lights up each sound of a passage when it is heard. */
  private light(passage: Passage, index: number, start: number, rate: number): void {
    const clip = passage.clips[index]
    if (!clip) return
    const { currentTime, outputLatency } = this.context
    const wait = (start + (clip.start - passage.from) / rate - currentTime + (outputLatency || 0)) * 1000
    if (wait > 1) {
      this.timer = window.setTimeout(() => this.light(passage, index, start, rate), wait)
      return
    }
    this.events.onClip(clip, false)
    this.light(passage, index + 1, start, rate)
  }
}
