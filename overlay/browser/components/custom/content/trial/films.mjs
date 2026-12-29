/* Films in the three forms in which sites send them, small and large. */

import { costOf, wait } from './measure.mjs'
import { addressOf } from './stage.mjs'

const FORMS = { h264: 'mp4', vp9: 'webm', av1: 'webm' }
export const FILMS = [360, 1080].flatMap(size => Object.entries(FORMS).map(([form, ending]) => ({ name: `${form} ${size}`, file: `${form}-${size}.${ending}` })))

export async function playFilm(stage, { name, file }) {
  await stage.play(addressOf(file))
  // At the beginning every film stumbles a little.
  await wait(1800)
  const before = await stage.counted()
  const cost = await costOf(4500)
  const after = await stage.counted()
  const [all, lost] = [after.all - before.all, after.lost - before.lost]
  return { ...cost, name, perSecond: Math.round((all - lost) / cost.lasted), lost: Math.round((lost / Math.max(1, all)) * 100), ...(await stage.decoder()) }
}
