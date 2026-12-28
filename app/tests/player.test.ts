import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PlayOptions } from '../src/passage'
import { Player } from '../src/player'
import { decodeRecording, RATE } from '../src/recording'
import type { Clip } from '../src/sequence'

vi.mock('../src/recording', async (original) => ({ ...(await original<object>()), decodeRecording: vi.fn() }))

/** What was asked of the audio: from when, what part of the recording, for how long. All in seconds. */
interface Sound { at: number; from: number; length: number; samples: number; stopped: boolean; asked: number; volume: [number, number][] }

/** Fake audio: its clock follows the fake timers. */
class FakeContext extends EventTarget {
  static last: FakeContext
  /** browsers only start the audio during a touch */
  static touched = true
  static made = 0
  /** time taken by the phone to change the speed */
  static slowness = 0
  frozenAt: number | undefined
  state = 'suspended'
  outputLatency = 0
  destination = {}
  readonly sounds: Sound[] = []
  private readonly born = Date.now()
  constructor(readonly options: { sampleRate: number }) {
    super()
    FakeContext.last = this
    FakeContext.made++
  }
  get currentTime() {
    return this.frozenAt ?? (Date.now() - this.born) / 1000
  }
  become(state: string) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
  resume() {
    if (!FakeContext.touched) return new Promise<void>(() => {})
    this.become('running')
    return Promise.resolve()
  }
  /** as in browsers, the state only changes a moment later */
  async suspend() {
    await new Promise((done) => setTimeout(done, 20))
    this.become('suspended')
  }
  close() {
    this.become('closed')
    return Promise.resolve()
  }
  createGain() {
    const volume: [number, number][] = []
    const set = (value: number, at: number) => void volume.push([at, value])
    const gain = { setValueAtTime: set, linearRampToValueAtTime: set, setTargetAtTime() {}, cancelScheduledValues() {} }
    return { gain, volume, connect: (next: unknown) => next }
  }
  createBuffer(_: number, length: number) {
    return { length: 0, copyToChannel(this: { length: number }, samples: Float32Array) {
      vi.setSystemTime(Date.now() + FakeContext.slowness)
      this.length = Math.min(length, samples.length)
    } }
  }
  createBufferSource() {
    const { sounds } = this
    let ending = 0
    let volume: [number, number][] = []
    const source = {
      context: this,
      buffer: null as { length: number } | null,
      onended: null as (() => void) | null,
      connect: (next: { volume: [number, number][] }) => {
        volume = next.volume
        return next
      },
      start: (at: number, from: number, length: number) => {
        sounds.push({ at, from, length, samples: source.buffer!.length, stopped: false, asked: this.currentTime, volume })
        const mine = sounds.at(-1)!
        ending = window.setTimeout(() => source.onended?.(), (at + length - this.currentTime) * 1000)
        source.stop = () => { mine.stopped = true; clearTimeout(ending) }
      },
      stop: () => {},
    }
    return source
  }
}

const recording = { length: 60 * RATE, getChannelData: () => new Float32Array(60 * RATE) } as unknown as AudioBuffer

const clips: Clip[] = [
  { unit: 0, step: 0, steps: 1, start: 1, end: 1.5, order: 0 },
  { unit: 1, step: 0, steps: 1, start: 2, end: 2.5, order: 1 },
  { unit: 2, step: 0, steps: 1, start: 20, end: 20.5, order: 2 },
]
const normal: PlayOptions = { echo: false, rate: 1, times: 1, silence: 1 }

describe('player', () => {
  let heard: string[]
  let ends: boolean[]
  let errors: unknown[]
  let player: Player

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.mocked(decodeRecording).mockReset().mockResolvedValue(recording)
    vi.stubGlobal('AudioContext', FakeContext)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url)))
    Object.assign(FakeContext, { touched: true, made: 0, slowness: 0 })
    heard = []
    ends = []
    errors = []
    player = new Player({ onClip: (c, echo) => heard.push(`${c.unit}${echo ? '?' : ''}`), onStop: (done) => ends.push(done), onError: (e) => errors.push(e) })
    await player.load('page.mp3')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const sounds = () => FakeContext.last.sounds.map(({ from, length }) => [from, length].map((x) => +x.toFixed(3)))

  test('plays segments in a row, skips long silences and stops', async () => {
    void player.play(clips, normal)
    await vi.advanceTimersByTimeAsync(1750)
    expect(heard).toEqual(['0', '1', '2'])
    expect(sounds()).toEqual([[1, 1.5], [20, 0.5]]) // the first two in one go, as recorded
    await vi.advanceTimersByTimeAsync(1000)
    expect(ends).toEqual([true])
    expect(player.playing).toBe(false)
  })

  test('a touch lights the box up and starts the sound at once when the audio is awake', async () => {
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(2000)
    const { last } = FakeContext
    for (let touch = 1; touch < 4; touch++) {
      const now = last.currentTime
      void player.play(clips.slice(0, 1), normal)
      expect(heard).toHaveLength(touch + 1)
      await vi.advanceTimersByTimeAsync(0)
      expect(last.sounds.at(-1)!.at - now).toBeLessThan(touch === 1 ? 0.011 : 0.01)
      await vi.advanceTimersByTimeAsync(300) // touched again before the end
    }
    expect(last.sounds.map(({ stopped }) => stopped)).toEqual([false, true, true, false])
    expect(ends).toEqual([true])
  })

  test('after a few seconds of silence, the sound waits a moment for a speaker that fell asleep', async () => {
    const waits: number[] = []
    for (const silence of [0, 500, 10_000]) {
      await vi.advanceTimersByTimeAsync(silence)
      void player.play(clips.slice(0, 1), normal)
      await vi.advanceTimersByTimeAsync(0)
      const { at, asked } = FakeContext.last.sounds.at(-1)!
      waits.push(Math.round((at - asked) * 100) / 100)
      await vi.advanceTimersByTimeAsync(700)
    }
    expect(waits).toEqual([0.08, 0.01, 0.08])
  })

  test.each([1, 0.5, 2])('nothing is late, even if the phone is slow (speed ×%d): the end would be missing', async (rate) => {
    FakeContext.slowness = 300
    void player.play([{ ...clips[0], end: 1.5 }, { ...clips[1], order: 5 }], { ...normal, rate })
    await vi.advanceTimersByTimeAsync(5000)
    const { sounds: played } = FakeContext.last
    expect(played).toHaveLength(2)
    for (const { at, asked, length, samples, volume } of played) {
      expect(at).toBeGreaterThan(asked)
      expect(length).toBeCloseTo(0.5 / rate, 3)
      if (rate !== 1) expect(samples / RATE).toBeCloseTo(0.5 / rate, 3)
      // full volume between two very short fades, from the start to the end of the sound
      expect(volume.map(([, value]) => value)).toEqual([0, 1, 1, 0])
      const [begins, full, still, over] = volume.map(([moment]) => moment)
      expect([begins, over].map((x) => +x.toFixed(6))).toEqual([at, at + length].map((x) => +x.toFixed(6)))
      expect(Math.max(full - begins, over - still)).toBeLessThan(0.005)
    }
    expect(ends).toEqual([true])
  })

  test('a sound always starts on a sample of the recording: between two, it would be blurred', async () => {
    await vi.advanceTimersByTimeAsync(333)
    void player.play([{ ...clips[0], start: 1.00001 }], normal)
    await vi.advanceTimersByTimeAsync(0)
    const [{ at, from }] = FakeContext.last.sounds
    for (const moment of [at, from]) expect(Math.abs(moment * RATE - Math.round(moment * RATE))).toBeLessThan(1e-6)
    expect(FakeContext.last.options).toEqual({ sampleRate: RATE })
  })

  test('leaves a silence after each reading in repeat mode', async () => {
    void player.play(clips.slice(0, 2), { ...normal, echo: true })
    await vi.advanceTimersByTimeAsync(700)
    expect(heard).toEqual(['0', '0?'])
    await vi.advanceTimersByTimeAsync(1000)
    expect(heard).toEqual(['0', '0?', '1'])
    await vi.advanceTimersByTimeAsync(800)
    expect(heard).toEqual(['0', '0?', '1', '1?'])
    expect(ends).toEqual([]) // the last silence is for the student too
    await vi.advanceTimersByTimeAsync(1500)
    expect(ends).toEqual([true])
  })

  test('reads each segment the requested number of times', async () => {
    void player.play(clips.slice(0, 2), { ...normal, times: 2 })
    await vi.advanceTimersByTimeAsync(4000)
    expect(heard).toEqual(['0', '0', '1', '1'])
    expect(sounds()).toEqual([[1, 0.5], [1, 0.5], [2, 0.5], [2, 0.5]])
  })

  /** When the second sound starts, counted from the first. In the recording, 0.5 s of sound then 0.5 s of silence. */
  const secondHeardAt = async (options: Partial<PlayOptions>) => {
    heard = []
    const at: number[] = []
    const timed = new Player({ onClip: () => at.push(Date.now()), onStop: () => {}, onError: (e) => { throw e } })
    await timed.load('page.mp3')
    void timed.play(clips.slice(0, 2), { ...normal, ...options })
    await vi.advanceTimersByTimeAsync(5000)
    expect(timed.playing).toBe(false)
    return (at[1] - at[0]) / 1000 - 0.08 // the first one also wakes the audio up
  }

  test('shortens or lengthens the silences without changing the sounds', async () => {
    const heardAt: number[] = []
    for (const silence of [0, 0.5, 1, 2, 3]) heardAt.push(await secondHeardAt({ silence }))
    ;[0.5, 0.75, 1, 1.5, 2].forEach((expected, i) => expect(Math.abs(heardAt[i] - expected), `${i}`).toBeLessThan(0.01))
  })

  test('the length of the silences also follows the speed', async () => {
    expect(await secondHeardAt({ silence: 2, rate: 2 })).toBeCloseTo(0.75, 1)
    expect(await secondHeardAt({ silence: 0, rate: 2 })).toBeCloseTo(0.25, 1)
    expect(await secondHeardAt({ rate: 0.5 })).toBeCloseTo(2, 1)
  })

  test('stops at once, also during a silence', async () => {
    void player.play(clips.slice(0, 2), { ...normal, silence: 3 })
    await vi.advanceTimersByTimeAsync(1200)
    expect(player.playing).toBe(true)
    player.stop()
    await vi.advanceTimersByTimeAsync(5000)
    expect(heard).toEqual(['0'])
    expect(ends).toEqual([false])
    expect(FakeContext.last.sounds.at(-1)!.stopped).toBe(true)
  })

  test('stops cleanly if the system takes the sound, during a call for example', async () => {
    void player.play(clips, normal)
    await vi.advanceTimersByTimeAsync(200)
    FakeContext.last.become('interrupted')
    expect(ends).toEqual([false])
    expect(player.playing).toBe(false)
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    expect(ends).toEqual([false, true])
  })

  test('a call during the last silence stops the reading too: the page must not turn', async () => {
    void player.play(clips.slice(0, 1), { ...normal, echo: true })
    await vi.advanceTimersByTimeAsync(800)
    expect(heard).toEqual(['0', '0?'])
    FakeContext.last.become('interrupted')
    await vi.advanceTimersByTimeAsync(5000)
    expect(ends).toEqual([false])
  })

  test('audio that stays stuck after a call is replaced at the next touch', async () => {
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    const stuck = FakeContext.last
    stuck.frozenAt = stuck.currentTime
    void player.play([{ ...clips[0], end: 9 }], normal)
    await vi.advanceTimersByTimeAsync(1100)
    expect(errors).toHaveLength(1)
    expect(player.playing).toBe(false)
    expect(stuck.state).toBe('closed')
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    expect(FakeContext.made).toBe(2)
    expect(ends).toEqual([true, false, true])
    expect(errors).toHaveLength(1)
  })

  test('audio that cannot start again is replaced at the next touch', async () => {
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    FakeContext.last.become('interrupted')
    vi.spyOn(FakeContext.last, 'resume').mockRejectedValue(new DOMException('', 'InvalidStateError'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    player.unlock()
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(100)
    expect(errors).toHaveLength(1)
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    expect(ends).toEqual([true, false, true])
  })

  test('a problem in the middle of a page is said, and the reading stops', async () => {
    void player.play(clips, { ...normal, rate: 2 })
    await vi.advanceTimersByTimeAsync(200)
    vi.spyOn(FakeContext.last, 'createBuffer').mockImplementation(() => { throw new RangeError('no memory') })
    await vi.advanceTimersByTimeAsync(1000)
    expect(errors).toHaveLength(1)
    expect(player.playing).toBe(false)
  })

  test('without a touch, the browser refuses the sound: said once, and the next touch works', async () => {
    FakeContext.touched = false
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(2000)
    expect(errors.map((error) => (error as DOMException).name)).toEqual(['NotAllowedError'])
    expect(ends).toEqual([false])
    FakeContext.touched = true
    player.unlock()
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    expect(ends).toEqual([false, true])
  })

  test('the audio rests after a while without a sound, never during a reading', async () => {
    const long = [{ ...clips[0], end: 59 }]
    void player.play(long, normal)
    await vi.advanceTimersByTimeAsync(57_000)
    expect(FakeContext.last.state).toBe('running')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(FakeContext.last.state).toBe('running')
    await vi.advanceTimersByTimeAsync(40_000)
    expect(FakeContext.last.state).toBe('suspended')
    expect(ends).toEqual([true])
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    expect(ends).toEqual([true, true])
  })

  test('a touch at the very moment the audio is switched off is heard', async () => {
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    const off = vi.spyOn(FakeContext.last, 'suspend').mockImplementation(async () => {})
    await vi.advanceTimersByTimeAsync(45_000)
    expect(off).toHaveBeenCalledTimes(1)
    const resume = vi.spyOn(FakeContext.last, 'resume')
    player.unlock()
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(1000)
    expect(resume).toHaveBeenCalled()
    expect(ends).toEqual([true, true])
  })

  test('an iPhone in silent mode still plays the letters', async () => {
    const audioSession = { type: 'auto' }
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { audioSession }))
    player.unlock()
    expect(audioSession.type).toBe('playback')
  })

  test('two requests for the same sound load it once, and a failure can be retried', async () => {
    const fetching = vi.fn(() => Promise.resolve(new Response(new Blob(['x']))))
    vi.stubGlobal('fetch', fetching)
    await Promise.all([player.load('a.mp3'), player.load('a.mp3')])
    expect(fetching).toHaveBeenCalledTimes(1)
    fetching.mockImplementationOnce(() => Promise.resolve(new Response('', { status: 404 })))
    await expect(player.load('b.mp3')).rejects.toThrow('HTTP 404')
    fetching.mockImplementationOnce(() => Promise.resolve(new Response('<html>', { headers: { 'content-type': 'text/html' } })))
    await expect(player.load('b.mp3')).rejects.toThrow('file not found')
    vi.mocked(decodeRecording).mockRejectedValueOnce(new Error('No answer from the decoder'))
    await expect(player.load('b.mp3')).rejects.toThrow('No answer')
    await player.load('b.mp3')
    expect(fetching).toHaveBeenCalledTimes(5)
  })

  test('decodes one recording at a time, and only the last one when pages are turned quickly', async () => {
    vi.mocked(decodeRecording).mockClear()
    let ready = (_: AudioBuffer): void => {}
    vi.mocked(decodeRecording).mockImplementationOnce(() => new Promise((done) => (ready = done)))
    const first = player.load('a.mp3')
    await vi.waitFor(() => expect(decodeRecording).toHaveBeenCalledTimes(1))
    const others = ['b.mp3', 'c.mp3', 'd.mp3'].map((url) => player.load(url))
    await vi.advanceTimersByTimeAsync(100)
    expect(decodeRecording).toHaveBeenCalledTimes(1)
    ready({ length: 0 } as AudioBuffer)
    await Promise.all([first, ...others])
    expect(decodeRecording).toHaveBeenCalledTimes(2)
    expect(await vi.mocked(decodeRecording).mock.calls[1][0].text()).toBe('d.mp3')
    void player.play(clips.slice(0, 1), normal)
    await vi.advanceTimersByTimeAsync(0)
    expect(sounds()).toEqual([[1, 0.5]]) // from the last recording, not the empty one that came late
  })
})
