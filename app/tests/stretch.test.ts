import { describe, expect, test } from 'vitest'
import { RATE } from '../src/recording'
import { stretch } from '../src/stretch'

const tone = (seconds: number, hertz: number) => Float32Array.from({ length: seconds * RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hertz * i) / RATE))
/** a tone crosses zero upwards once per period */
const pitch = (samples: Float32Array) => {
  let periods = 0
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] < 0 && samples[i] >= 0) periods++
  return (periods * RATE) / samples.length
}
const loudness = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length)

describe('speed of the voice', () => {
  test.each([0.5, 0.75, 1.25, 1.5, 2])('×%d changes the length, not the pitch nor the loudness', (rate) => {
    for (const hertz of [90, 150, 700]) {
      const voice = tone(1, hertz)
      const changed = stretch(voice, rate)
      expect(changed.length).toBe(Math.round(voice.length / rate))
      expect(Math.abs(pitch(changed) - hertz), `${hertz} Hz`).toBeLessThan(hertz * 0.03)
      expect(loudness(changed) / loudness(voice), `${hertz} Hz`).toBeCloseTo(1, 1)
    }
  })

  test('keeps the very start of the sound', () => {
    const voice = tone(0.5, 300).map((x) => x + 0.2)
    const changed = stretch(voice, 0.5)
    expect([...changed.slice(0, 200)]).toEqual([...voice.slice(0, 200)])
  })

  /** How many times something loud is heard, 6 ms apart or more. */
  const bursts = (samples: Float32Array): number => {
    let count = 0
    let last = -Infinity
    samples.forEach((x, i) => {
      if (Math.abs(x) < 0.12) return
      if (i - last > 0.006 * RATE) count++
      last = i
    })
    return count
  }

  test.each([0.5, 0.75, 1.25, 1.5, 2, 3])('×%d says the burst of a consonant once, wherever it falls', (rate) => {
    for (const after of [0, 0.05]) {
      for (let start = 0.2; start < 0.22; start += 0.0011) {
        // 8 ms of noise in a silence, or before a quiet vowel
        const voice = Float32Array.from({ length: 0.5 * RATE }, (_, i) => {
          const time = i / RATE - start
          if (time >= 0 && time < 0.008) return 0.3 * Math.sin(i * i)
          return time < 0 ? 0 : after * Math.sin(2 * Math.PI * 130 * time)
        })
        const changed = stretch(voice, rate)
        const where = `burst at ${start.toFixed(4)}, then ${after}`
        expect(Math.max(...changed), where).toBeGreaterThan(0.25)
        expect(bursts(changed), where).toBe(1)
      }
    }
  })

  test('a silence stays silent', () => {
    expect(stretch(new Float32Array(RATE), 0.75).every((x) => x === 0)).toBe(true)
  })
})
