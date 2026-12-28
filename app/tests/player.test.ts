import { beforeEach, describe, expect, test, vi } from 'vitest'
import { Player } from '../src/player'
import { exactRecording } from '../src/recording'
import type { Clip } from '../src/sequence'

vi.mock('../src/recording', () => ({ exactRecording: vi.fn(async (mp3: Blob) => new Blob([mp3, 'exact'], { type: 'audio/wav' })) }))

/** Fake player: the clock moves while playing. */
class FakeAudio {
  static last: FakeAudio
  preload = ''
  preservesPitch = false
  playbackRate = 1
  src = ''
  ended = false
  private base = 0
  private since: number | undefined
  constructor() {
    FakeAudio.last = this
  }
  get currentTime() {
    return this.base + (this.since === undefined ? 0 : ((Date.now() - this.since) / 1000) * this.playbackRate)
  }
  set currentTime(value: number) {
    this.base = value
    if (this.since !== undefined) this.since = Date.now()
  }
  get paused() {
    return this.since === undefined
  }
  load() {}
  play() {
    this.since ??= Date.now()
    return Promise.resolve()
  }
  pause() {
    this.base = this.currentTime
    this.since = undefined
  }
}

const clips: Clip[] = [
  { unit: 0, step: 0, steps: 1, start: 1, end: 1.5, order: 0 },
  { unit: 1, step: 0, steps: 1, start: 2, end: 2.5, order: 1 },
  { unit: 2, step: 0, steps: 1, start: 20, end: 20.5, order: 2 },
]
const normal = { echo: false, rate: 1, times: 1, silence: 1 }

describe('player', () => {
  let heard: string[]
  let ends: boolean[]
  let player: Player

  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(exactRecording).mockClear()
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
    heard = []
    ends = []
    player = new Player({ onClip: (c, echo) => heard.push(`${c.unit}${echo ? '?' : ''}`), onStop: (done) => ends.push(done), onError: (e) => { throw e } })
  })

  test('plays segments in a row, skips long silences and stops', async () => {
    void player.play(clips, normal)
    await vi.advanceTimersByTimeAsync(1700)
    expect(heard).toEqual(['0', '1', '2'])
    expect(FakeAudio.last.currentTime).toBeGreaterThan(20)
    await vi.advanceTimersByTimeAsync(1000)
    expect(ends).toEqual([true])
    expect(player.playing).toBe(false)
  })

  test('leaves a silence after each reading in repeat mode', async () => {
    void player.play(clips.slice(0, 2), { ...normal, echo: true })
    await vi.advanceTimersByTimeAsync(700)
    expect(heard).toEqual(['0', '0?'])
    await vi.advanceTimersByTimeAsync(4000)
    expect(heard).toEqual(['0', '0?', '1', '1?'])
    expect(ends).toEqual([true])
  })

  test('reads each segment the requested number of times', async () => {
    void player.play(clips.slice(0, 2), { ...normal, times: 2 })
    await vi.advanceTimersByTimeAsync(4000)
    expect(heard).toEqual(['0', '0', '1', '1'])
  })

  // the silence between the first two segments lasts 0.5 s in the recording
  const secondHeardAt = async (options: Partial<typeof normal>) => {
    const began = Date.now()
    let at = 0
    const timed = new Player({ onClip: (c) => { if (c.unit === 1) at ||= Date.now() - began }, onStop: () => {}, onError: (e) => { throw e } })
    void timed.play(clips.slice(0, 2), { ...normal, ...options })
    await vi.advanceTimersByTimeAsync(5000)
    expect(timed.playing).toBe(false)
    return at / 1000
  }

  test('shortens or lengthens the silences without changing the sounds', async () => {
    const heardAt: number[] = []
    for (const silence of [0, 0.5, 1, 2, 3]) heardAt.push(await secondHeardAt({ silence }))
    ;[0.5, 0.75, 1, 1.5, 2].forEach((expected, i) => expect(Math.abs(heardAt[i] - expected), `${i}`).toBeLessThan(0.05))
  })

  test('the length of the silences also follows the speed', async () => {
    expect(await secondHeardAt({ silence: 2, rate: 2 })).toBeCloseTo(0.75, 1)
    expect(await secondHeardAt({ silence: 0, rate: 2 })).toBeCloseTo(0.25, 1)
  })

  test.each([0, 0.5, 1, 2, 3])('two sounds that nearly touch play straight through (silences ×%d)', async (silence) => {
    const close: Clip[] = [
      { unit: 0, step: 0, steps: 1, start: 1, end: 2, order: 0 },
      { unit: 1, step: 0, steps: 1, start: 1.85, end: 3, order: 1 },
    ]
    void player.play(close, { ...normal, silence })
    await vi.advanceTimersByTimeAsync(0)
    const seek = vi.spyOn(FakeAudio.last, 'currentTime', 'set')
    const pause = vi.spyOn(FakeAudio.last, 'pause')
    await vi.advanceTimersByTimeAsync(1900)
    expect(heard).toEqual(['0', '1'])
    expect(seek).not.toHaveBeenCalled()
    expect(pause).not.toHaveBeenCalled()
  })

  test('the second sound starts where it should after a longer silence, and can be stopped during it', async () => {
    void player.play(clips.slice(0, 2), { ...normal, silence: 3 })
    await vi.advanceTimersByTimeAsync(1500)
    expect(player.playing).toBe(true)
    expect(FakeAudio.last.paused).toBe(true)
    await vi.advanceTimersByTimeAsync(560)
    expect(heard).toEqual(['0', '1'])
    expect(FakeAudio.last.currentTime).toBeLessThan(2.1)
    player.stop()
    void player.play(clips.slice(0, 2), { ...normal, silence: 3 })
    await vi.advanceTimersByTimeAsync(1500)
    player.stop()
    await vi.advanceTimersByTimeAsync(3000)
    expect(heard).toEqual(['0', '1', '0'])
    expect(ends).toEqual([false, false])
  })

  test('stops cleanly if the system cuts the sound', async () => {
    void player.play(clips, normal)
    await vi.advanceTimersByTimeAsync(200)
    FakeAudio.last.pause()
    await vi.advanceTimersByTimeAsync(100)
    expect(ends).toEqual([false])
    expect(player.playing).toBe(false)
  })

  test('stopping cancels the rest', async () => {
    void player.play(clips, normal)
    await vi.advanceTimersByTimeAsync(200)
    player.stop()
    await vi.advanceTimersByTimeAsync(3000)
    expect(heard).toEqual(['0'])
    expect(ends).toEqual([false])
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
    await player.load('b.mp3')
    expect(fetching).toHaveBeenCalledTimes(4)
  })

  test('plays the uncompressed recording, because an MP3 loses the start of the letters', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Blob(['x'])))
    const played = vi.spyOn(URL, 'createObjectURL')
    await player.load('a.mp3')
    expect(played.mock.calls.map(([blob]) => (blob as Blob).type)).toEqual(['audio/wav'])
  })

  test('a touch before the recording is ready still counts, and never plays anything else', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Blob(['x'])))
    const play = vi.spyOn(FakeAudio.last, 'play').mockImplementation(() => Promise.reject(new DOMException('', 'AbortError')))
    player.unlock('a.mp3')
    expect(play).toHaveBeenCalledTimes(1)
    expect(FakeAudio.last.paused).toBe(true)
    await player.load('a.mp3')
    player.unlock('a.mp3') // ready: starting it here would play a moment of another sound
    expect(play).toHaveBeenCalledTimes(1)
    player.unlock('b.mp3') // the page was just turned, its recording is not asked for yet
    expect(play).toHaveBeenCalledTimes(2)
    void player.load('b.mp3')
    player.unlock('b.mp3')
    expect(play).toHaveBeenCalledTimes(3)
    expect(heard).toEqual([])
    expect(ends).toEqual([])
  })

  test('a recording ready too late does not replace the one of the page opened meanwhile', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Blob(['x'])))
    let ready = (_: Blob): void => {}
    vi.mocked(exactRecording).mockImplementationOnce(() => new Promise((done) => (ready = done)))
    const played = vi.spyOn(URL, 'createObjectURL')
    const late = player.load('a.mp3')
    await vi.waitFor(() => expect(exactRecording).toHaveBeenCalledTimes(1))
    const next = player.load('b.mp3')
    ready(new Blob(['old']))
    await Promise.all([late, next])
    expect(played).toHaveBeenCalledTimes(1)
    expect((played.mock.calls[0][0] as Blob).size).toBeGreaterThan(3)
  })

  test('decodes one recording at a time, and only the last one when pages are turned quickly', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(new Blob([url])))
    let ready = (_: Blob): void => {}
    vi.mocked(exactRecording).mockImplementationOnce(() => new Promise((done) => (ready = done)))
    const first = player.load('a.mp3')
    await vi.waitFor(() => expect(exactRecording).toHaveBeenCalledTimes(1))
    const wanted = vi.mocked(exactRecording).mock.calls[0][1]
    expect(wanted()).toBe(true)
    const others = ['b.mp3', 'c.mp3', 'a.mp3'].map((url) => player.load(url))
    expect(wanted()).toBe(false)
    await vi.advanceTimersByTimeAsync(100)
    expect(exactRecording).toHaveBeenCalledTimes(1)
    ready(new Blob(['old']))
    await Promise.all([first, ...others])
    expect(exactRecording).toHaveBeenCalledTimes(2)
  })
})
