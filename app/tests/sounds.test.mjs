import { expect, test } from 'vitest'
import { leftOut } from '../scripts/sounds.mjs'

const RATE = 24_000
/** A recording with a tone as loud as a voice between the given moments, and silence elsewhere. */
const recording = (seconds, ...tones) =>
  Int16Array.from({ length: seconds * RATE }, (_, i) => (tones.some(([from, to]) => i >= from * RATE && i < to * RATE) ? 3000 * Math.sin(i / 4) : 0))

test('sounds that are complete leave nothing out', () => {
  expect(leftOut(recording(3, [0.5, 1], [1.5, 2]), [[0.5, 1], [1.5, 2]])).toEqual([])
})

test.each([
  ['a consonant cut at the start', [[0.52, 1], [1.5, 2]], 0.5, 0.52],
  ['a letter cut at the end', [[0.5, 1], [1.5, 1.98]], 1.98, 2],
  ['a word that belongs to nothing', [[0.5, 1]], 1.5, 2],
])('finds %s', (_, spans, from, to) => {
  const [noise, ...others] = leftOut(recording(3, [0.5, 1], [1.5, 2]), spans)
  expect(others).toEqual([])
  expect(noise.from).toBeCloseTo(from, 1.9)
  expect(noise.to).toBeCloseTo(to, 1.9)
  expect(noise.db).toBeGreaterThan(-40)
})

test('a consonant cut next to a stray noise is still found', () => {
  const noises = leftOut(recording(3, [0.2, 0.3], [1, 2]), [[1.02, 2]])
  expect(noises.map(({ from }) => Math.round(from * 10) / 10)).toEqual([0.2, 1])
})

test('the low hum of a room is not a sound', () => {
  const hum = Int16Array.from({ length: 2 * RATE }, (_, i) => 300 * Math.sin((2 * Math.PI * 60 * i) / RATE))
  expect(leftOut(hum, [[0.5, 1]])).toEqual([])
})
