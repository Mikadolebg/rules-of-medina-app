/** Rate of the recordings of the book: at the same rate, decoding does not change the sound. */
const RATE = 24_000
const HEADER_BYTES = 44
const SAMPLE_BYTES = 2
const LOUDEST = 32_767
/** Samples converted in one go, about 20 seconds of sound: a finger on the page never waits for more. */
const PART = 500_000
/** The longest recording takes a few seconds on a slow phone. After this long, the browser will never answer. */
const PATIENCE_MS = 20_000

/** Lets the page move. In a hidden page nothing moves, and browsers make such a wait last a second or more. */
const breathe = async (): Promise<void> => {
  if (!document.hidden) await new Promise((done) => setTimeout(done))
}

function header(samples: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(HEADER_BYTES))
  const text = (at: number, value: string): void => [...value].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)))
  const bytes = samples * SAMPLE_BYTES
  text(0, 'RIFF')
  view.setUint32(4, HEADER_BYTES - 8 + bytes, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true) // size of the description that follows
  view.setUint16(20, 1, true) // uncompressed
  view.setUint16(22, 1, true) // one channel
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * SAMPLE_BYTES, true)
  view.setUint16(32, SAMPLE_BYTES, true)
  view.setUint16(34, SAMPLE_BYTES * 8, true)
  text(36, 'data')
  view.setUint32(40, bytes, true)
  return view.buffer as ArrayBuffer
}

/** A plain loop: a recording has millions of samples, and `Int16Array.from` takes eighty times longer. */
function convert(samples: Float32Array): Int16Array<ArrayBuffer> {
  const converted = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) converted[i] = Math.max(-1, Math.min(1, samples[i])) * LOUDEST
  return converted
}

async function uncompressed(samples: Float32Array, wanted: () => boolean): Promise<Blob | undefined> {
  const parts: Int16Array<ArrayBuffer>[] = []
  for (let from = 0; from < samples.length; from += PART) {
    if (!wanted()) return undefined
    parts.push(convert(samples.subarray(from, from + PART)))
    await breathe()
  }
  return new Blob([header(samples.length), ...parts], { type: 'audio/wav' })
}

async function decode(mp3: Blob): Promise<Float32Array> {
  const bytes = await mp3.arrayBuffer()
  const context = new OfflineAudioContext(1, 1, RATE)
  const decoded = await new Promise<AudioBuffer>((done, fail) => {
    const late = setTimeout(() => fail(new Error('No answer from the decoder')), PATIENCE_MS)
    context.decodeAudioData(bytes).then(done, fail).finally(() => clearTimeout(late))
  })
  return decoded.getChannelData(0)
}

/**
 * Browsers can't start in the middle of an MP3 cleanly: up to 70 ms are lost, and that is the
 * consonant of a letter. In an uncompressed recording, the sound starts exactly where it is asked to.
 * Returns nothing when the recording is no longer wanted, because another page was opened meanwhile.
 */
export async function exactRecording(mp3: Blob, wanted: () => boolean): Promise<Blob | undefined> {
  try {
    return await uncompressed(await decode(mp3), wanted)
  } catch (error) {
    console.warn('Recording played as it is, not decoded', error)
    return new Blob([mp3], { type: 'audio/mpeg' })
  }
}
