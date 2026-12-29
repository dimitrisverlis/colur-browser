/* Films in the three forms in which sites send them, small and large. */

import { costOf, wait } from './measure.mjs'

export const FORMS = ['h264', 'vp9', 'av1']
export const SIZES = [360, 1080]
const BEGINS = 1800
const COUNTS = 4500

/** They lie beside the program, and only in the version for trials. */
const placeOf = (form, size) => PathUtils.join(Services.dirsvc.get('GreD', Ci.nsIFile).path, 'trial', `${form}-${size}.${form === 'h264' ? 'mp4' : 'webm'}`)

export async function playFilm(stage, form, size) {
  const film = Object.assign(document.createElement('video'), { muted: true, loop: true, src: PathUtils.toFileURI(placeOf(form, size)) })
  stage.replaceChildren(film)
  try {
    await film.play()
    await wait(BEGINS)
    const before = film.getVideoPlaybackQuality()
    const { all, parts, lasted } = await costOf(COUNTS)
    const after = film.getVideoPlaybackQuality()
    const { decoder } = await film.mozRequestDebugInfo()
    const pictures = after.totalVideoFrames - before.totalVideoFrames
    const lost = after.droppedVideoFrames - before.droppedVideoFrames
    return { form, size, perSecond: Math.round((pictures - lost) / lasted), lost: Math.round((lost / Math.max(1, pictures)) * 100), cost: all, parts, isHelped: decoder.reader.videoHardwareAccelerated, by: decoder.reader.videoDecoderName }
  } catch (error) {
    return { form, size, error: error.name }
  } finally {
    film.pause()
    film.removeAttribute('src')
    film.load()
    stage.replaceChildren()
  }
}
