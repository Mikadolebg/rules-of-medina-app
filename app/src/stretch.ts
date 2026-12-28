import { RATE } from './recording'

/** Pieces of 20 ms, laid down every 10 ms so that each one fades into the next. */
const PIECE = 0.02 * RATE
const HOP = PIECE / 2
/** How far a piece may move, 15 ms, to continue the wave of the one before: more than a period of the lowest voice. */
const REACH = 0.015 * RATE
/** The search is first made on a sound with eight times fewer samples, then finished on the real one. */
const COARSE = 8
/** Below this, the two waves have nothing in common: the start of a consonant stays where it is instead of moving onto a vowel. */
const ALIKE = 0.5
/** An attack, like the burst of a ق or a ت, is a block of 5 ms much louder than the 15 ms before it. */
const BLOCK = 0.005 * RATE
const LOUDER = 6
const AUDIBLE = 1e-5 * BLOCK
/** An attack is over after 15 ms. */
const BURST = 3 * BLOCK
/** How far behind or ahead the voice may get, 60 ms, to say an attack at its natural speed. The vowels make up for it. */
const DRIFT = 0.06 * RATE
/** Silence added around the voice, so that no piece reaches outside of it. */
const MARGIN = 2 * (PIECE + REACH + DRIFT)

const FADE = Float32Array.from({ length: PIECE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / PIECE))

interface Voice {
  readonly samples: Float32Array
  /** sum of the squares of all the samples before each one: gives the power of any piece at once */
  readonly power: Float64Array
}

function withPower(samples: Float32Array): Voice {
  const power = new Float64Array(samples.length + 1)
  for (let i = 0; i < samples.length; i++) power[i + 1] = power[i] + samples[i] ** 2
  return { samples, power }
}

function coarser(samples: Float32Array): Float32Array {
  const fewer = new Float32Array(Math.floor(samples.length / COARSE))
  for (let i = 0; i < fewer.length; i++) for (let j = 0; j < COARSE; j++) fewer[i] += samples[i * COARSE + j] / COARSE
  return fewer
}

/** The place between `from` and `to` that continues the piece at `wave`, or `ideal` when none does. */
function closest({ samples, power }: Voice, wave: number, ideal: number, from: number, to: number, length: number): number {
  const own = power[wave + length] - power[wave]
  let best = ideal
  let score = ALIKE
  for (let at = from; at <= to; at++) {
    const energy = power[at + length] - power[at]
    if (energy * own < 1e-12) continue
    let product = 0
    for (let i = 0; i < length; i++) product += samples[wave + i] * samples[at + i]
    const likeness = product / Math.sqrt(energy * own)
    if (likeness > score) [best, score] = [at, likeness]
  }
  return best
}

/** For each block, where the next attack starts, itself included. */
function attacksOf({ power }: Voice): Float64Array {
  const next = new Float64Array(Math.floor((power.length - 1) / BLOCK) + 1).fill(Infinity)
  for (let block = next.length - 2; block >= 3; block--) {
    const at = block * BLOCK
    const now = power[at + BLOCK] - power[at]
    const before = (power[at] - power[at - 3 * BLOCK]) / 3
    next[block] = now > AUDIBLE && now > LOUDER * before ? at : next[block + 1]
  }
  return next.fill(next[3], 0, 3)
}

/**
 * The same voice, slower or faster, at the same pitch (the method is called WSOLA). Only the vowels and the silences
 * change: an attack is never skipped, and never said twice.
 */
export function stretch(voice: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  const padded = new Float32Array(voice.length + 2 * MARGIN)
  padded.set(voice, MARGIN)
  const fine = withPower(padded)
  const coarse = withPower(coarser(padded))
  const attacks = attacksOf(fine)
  const result = new Float32Array(Math.round(voice.length / rate))
  let taken = MARGIN
  /** end of the last attack that was said */
  let said = 0
  for (let at = 0; at < result.length; at += HOP) {
    if (at) {
      const wave = taken + HOP
      const ideal = MARGIN + Math.round((at + HOP) * rate) - HOP // the middle of the piece falls at the right moment
      const attack = attacks[Math.floor((wave - BURST) / BLOCK)]
      const patient = Math.abs(ideal - wave) < DRIFT
      const last = patient ? attack - HOP : Infinity // just before the next attack
      if (patient && attack < wave + PIECE) {
        taken = wave // during an attack, go on as recorded
        said = attack + BURST
      } else if (last <= said) taken = wave
      else {
        const goal = Math.min(Math.max(ideal, said), last)
        const from = Math.max(goal - REACH, said)
        const to = Math.min(goal + REACH, last)
        const near = COARSE * closest(coarse, Math.round(wave / COARSE), Math.round(goal / COARSE), Math.ceil(from / COARSE), Math.floor(to / COARSE), PIECE / COARSE)
        taken = closest(fine, wave, near, Math.max(near - COARSE, from), Math.min(near + COARSE, to), PIECE)
      }
    }
    const length = Math.min(PIECE, result.length - at)
    // nothing comes before the first piece: it does not fade in
    for (let i = 0; i < length; i++) result[at + i] += padded[taken + i] * (at + i < HOP ? 1 : FADE[i])
  }
  return result
}
