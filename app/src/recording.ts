/** Rate of the recordings of the book: at the same rate, decoding does not change the sound. */
export const RATE = 24_000
/** The longest recording, 17 minutes, takes a few seconds on a slow phone. After this long, the browser will never answer. */
const PATIENCE_MS = 60_000

/**
 * The sound of a page, ready in memory. Browsers can't start cleanly in the middle of an MP3: up to 70 ms are lost,
 * and that is the consonant of a letter. Once decoded, a sound starts exactly where it is asked to.
 */
export async function decodeRecording(mp3: Blob): Promise<AudioBuffer> {
  const bytes = await mp3.arrayBuffer()
  const context = new OfflineAudioContext(1, 1, RATE)
  return new Promise((done, fail) => {
    const late = setTimeout(() => fail(new Error('No answer from the decoder')), PATIENCE_MS)
    context.decodeAudioData(bytes).then(done, fail).finally(() => clearTimeout(late))
  })
}
