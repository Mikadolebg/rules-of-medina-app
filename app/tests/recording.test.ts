import { afterEach, describe, expect, test, vi } from 'vitest'
import { exactRecording } from '../src/recording'

const decoder = (samples: Float32Array) =>
  vi.fn(function (this: object, channels: number, length: number, rate: number) {
    return Object.assign(this, { channels, length, rate, decodeAudioData: async () => ({ getChannelData: () => samples }) })
  })

const read = async (blob: Blob) => new DataView(await blob.arrayBuffer())
const converted = async (wanted = () => true) => (await exactRecording(new Blob(['mp3']), wanted))!
const text = (view: DataView, at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)))

describe('recording', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  test('becomes an uncompressed sound where every place is exact', async () => {
    const context = decoder(Float32Array.of(0, 0.5, -0.5, 1, -1))
    vi.stubGlobal('OfflineAudioContext', context)
    const blob = await converted()
    const view = await read(blob)
    expect(blob.type).toBe('audio/wav')
    expect(context.mock.calls[0]).toEqual([1, 1, 24_000])
    expect([text(view, 0), text(view, 8), text(view, 12), text(view, 36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
    expect(view.byteLength).toBe(44 + 5 * 2)
    expect(view.getUint32(4, true)).toBe(view.byteLength - 8)
    expect([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(32, true), view.getUint16(34, true)]).toEqual([1, 1, 24_000, 48_000, 2, 16])
    expect(view.getUint32(40, true)).toBe(10)
    expect([0, 1, 2, 3, 4].map((i) => view.getInt16(44 + i * 2, true))).toEqual([0, 16383, -16383, 32767, -32767])
  })

  test('sounds louder than the maximum are limited, not turned upside down', async () => {
    vi.stubGlobal('OfflineAudioContext', decoder(Float32Array.of(1.3, -1.3)))
    const view = await read(await converted())
    expect([view.getInt16(44, true), view.getInt16(46, true)]).toEqual([32767, -32767])
  })

  test('a long recording is converted in several parts without losing a sample', async () => {
    const samples = Float32Array.from({ length: 1_100_003 }, (_, i) => (i % 997) / 1000)
    vi.stubGlobal('OfflineAudioContext', decoder(samples))
    const view = await read(await converted())
    expect(view.byteLength).toBe(44 + samples.length * 2)
    for (const i of [0, 499_999, 500_000, 500_001, 999_999, 1_000_000, 1_100_002]) expect(view.getInt16(44 + i * 2, true), `${i}`).toBe(Math.trunc(samples[i] * 32767))
  })

  test('stops as soon as another page is opened', async () => {
    vi.stubGlobal('OfflineAudioContext', decoder(new Float32Array(2_000_000)))
    let asked = 0
    expect(await exactRecording(new Blob(['mp3']), () => ++asked < 3)).toBeUndefined()
    expect(asked).toBe(3)
  })

  test('never waits in a hidden page, where browsers slow such waits down a lot', async () => {
    vi.stubGlobal('OfflineAudioContext', decoder(new Float32Array(2_000_000)))
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const breaks = () => wait.mock.calls.filter(([, ms]) => !ms).length
    const wait = vi.spyOn(globalThis, 'setTimeout')
    expect((await converted()).size).toBe(44 + 4_000_000)
    expect(breaks()).toBe(0)
    hidden.mockReturnValue(false)
    await converted()
    expect(breaks()).toBe(4)
  })

  test('a browser that cannot decode it plays the original', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('OfflineAudioContext', undefined)
    const original = new Blob(['mp3'])
    const kept = (await exactRecording(original, () => true))!
    expect(kept.type).toBe('audio/mpeg')
    expect(await kept.text()).toBe('mp3')
    expect(warn).toHaveBeenCalled()
  })

  test('a decoder that never answers does not keep the page silent', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.useFakeTimers()
    const never = decoder(new Float32Array(1)).getMockImplementation()!
    vi.stubGlobal('OfflineAudioContext', vi.fn(function (this: object, ...size: [number, number, number]) {
      return Object.assign(never.apply(this, size), { decodeAudioData: () => new Promise(() => {}) })
    }))
    const kept = converted()
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1))
    await vi.advanceTimersByTimeAsync(20_000)
    expect((await kept).type).toBe('audio/mpeg')
    vi.useRealTimers()
  })
})
