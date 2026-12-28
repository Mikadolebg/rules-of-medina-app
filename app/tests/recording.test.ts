import { afterEach, describe, expect, test, vi } from 'vitest'
import { decodeRecording, RATE } from '../src/recording'

const decoder = (decodeAudioData: () => Promise<unknown>) =>
  vi.fn(function (this: object) {
    return Object.assign(this, { decodeAudioData })
  })

describe('recording', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  test('is decoded at its own rate, which leaves the sound as it is', async () => {
    const recording = {}
    const context = decoder(async () => recording)
    vi.stubGlobal('OfflineAudioContext', context)
    expect(await decodeRecording(new Blob(['mp3']))).toBe(recording)
    expect(context.mock.calls[0]).toEqual([1, 1, RATE])
  })

  test('a file that is not a sound is an error', async () => {
    vi.stubGlobal('OfflineAudioContext', decoder(() => Promise.reject(new DOMException('', 'EncodingError'))))
    await expect(decodeRecording(new Blob(['?']))).rejects.toThrow()
  })

  test('a decoder that never answers is an error too, so that the next touch can try again', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('OfflineAudioContext', decoder(() => new Promise(() => {})))
    const failed = expect(decodeRecording(new Blob(['mp3']))).rejects.toThrow('No answer')
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1))
    await vi.advanceTimersByTimeAsync(60_000)
    await failed
  })
})
