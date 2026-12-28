import type { Clip } from './sequence'

export interface PlayOptions {
  /** leaves the student time to repeat after each reading */
  readonly echo: boolean
  readonly rate: number
  /** how many times each segment is read */
  readonly times: number
  /** length of the pauses: 1 = as recorded, 0 = almost none */
  readonly silence: number
}

/** A stretch of the recording played in one go. */
export interface Passage {
  /** in seconds of the recording */
  readonly from: number
  readonly to: number
  /** the sounds inside, in order: each one lights up when it is reached */
  readonly clips: readonly Clip[]
  /** seconds without a sound after it */
  readonly pause: number
  /** the pause is there for the student to repeat */
  readonly echo: boolean
}

const ECHO_FACTOR = 1.25
const ECHO_EXTRA_MS = 450

/** Silences longer than this are skipped. */
const MAX_NATURAL_GAP = 2.6

/** However short the pauses are, there is always time to repeat what was read. */
export function echoPause(clip: Clip, rate: number, silence: number): number {
  const reading = ((clip.end - clip.start) / rate) * 1000
  return Math.max(reading, (reading * ECHO_FACTOR + ECHO_EXTRA_MS) * silence)
}

export function flowsInto(current: Clip, next: Clip): boolean {
  const gap = next.start - current.end
  return next.order === current.order + 1 && gap >= -0.2 && gap <= MAX_NATURAL_GAP
}

/** Seconds of silence between two segments: none when they nearly touch, because their margins overlap. */
const silenceBetween = (current: Clip, next: Clip): number => Math.max(0, next.start - current.end)

/** Cuts a reading into passages. Sounds that touch are never separated; the others are when their pauses or their speed change. */
export function passagesOf(clips: readonly Clip[], { echo, rate, times, silence }: PlayOptions): readonly Passage[] {
  const asRecorded = rate === 1 && silence === 1
  const passages: Passage[] = []
  clips.forEach((clip, i) => {
    const last = passages.at(-1)
    const gap = i && flowsInto(clips[i - 1], clip) ? silenceBetween(clips[i - 1], clip) : undefined
    if (last && !echo && gap !== undefined) {
      if (times === 1 && (asRecorded || !gap)) {
        passages.splice(-1, 1, { ...last, to: Math.max(last.to, clip.end), clips: [...last.clips, clip] })
        return
      }
      passages.splice(-1, 1, { ...last, pause: (gap * silence) / rate })
    }
    const pause = echo ? echoPause(clip, rate, silence) / 1000 : 0
    for (let time = 0; time < times; time++) passages.push({ from: clip.start, to: clip.end, clips: [clip], pause, echo })
  })
  return passages
}
