/* Looks whether films lose pictures, only on computers where they can (weak-computer.sys.mjs). It counts while one plays in a page that somebody sees, and says nothing
 * about which film it is. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { setTimeout: 'resource://gre/modules/Timer.sys.mjs' })

/** At the beginning a film always stumbles a little. */
const SETTLES = 4000
const COUNTS = 8000
/** Fewer than this say nothing, for example when it stood still in between. */
const LEAST = 90
/** With one of seven gone everybody sees it. */
const TOO_MANY = 1 / 7

const usualWait = ms => new Promise(resolve => lazy.setTimeout(resolve, ms))

/** Whether it loses pictures, and comes in a form that can be exchanged for one that costs less. Null when nothing can be said about it. */
export async function isLosing(film, isSeen, wait = usualWait) {
  await wait(SETTLES)
  const before = film.getVideoPlaybackQuality()
  await wait(COUNTS)
  // Faster than usual, no screen can show all of its pictures.
  if (!isSeen() || film.paused || film.playbackRate > 1) return null
  const after = film.getVideoPlaybackQuality()
  const all = after.totalVideoFrames - before.totalVideoFrames
  if (all < LEAST) return null
  if ((after.droppedVideoFrames - before.droppedVideoFrames) / all < TOO_MANY) return false
  const { decoder } = await film.mozRequestDebugInfo()
  return decoder.reader.videoType.includes('vp9') && !decoder.reader.videoHardwareAccelerated
}

export class CustomFilmsChild extends JSWindowActorChild {
  #seen = new WeakSet()

  async handleEvent({ target: film }) {
    if (!this.contentWindow?.HTMLVideoElement.isInstance(film) || this.#seen.has(film)) return
    this.#seen.add(film)
    const answer = await isLosing(film, () => this.contentWindow && this.document.visibilityState === 'visible').catch(() => null)
    // It was too short to say anything. The next time it begins it counts again.
    if (answer === null) this.#seen.delete(film)
    if (answer) this.sendAsyncMessage('lost')
  }
}
