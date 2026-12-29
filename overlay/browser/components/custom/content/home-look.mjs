/* What somebody wants behind their home page: a drawing (theme-art.mjs), their own photographs, new ones from the internet, or nothing, and everything
 * about it. It is kept in three settings of the engine. This knows neither windows nor pages. */

import { detailsOf } from './theme-art.mjs'

const { prefs } = Services
export const KIND = 'custom.home.picture'
export const DRAWING = 'custom.home.drawing'
export const PHOTOS = 'custom.home.photos'
export const LOOKS = [KIND, DRAWING, PHOTOS]

/** `theme` is a drawing, which can be the one of the theme or any other. */
export const KINDS = ['theme', 'net', 'own', 'none']
export const hasPhotos = kind => kind === 'net' || kind === 'own'

/** After how many minutes the next photograph comes. With `page` each new page has another one, and with 0 it stays. */
export const TIMES = ['page', 1, 10, 30, 60, 360, 1440, 0]
/** What the photographs from the internet can show (home-net.mjs). */
export const TOPICS = ['nature', 'sea', 'sky', 'greece', 'cities', 'animals', 'flowers', 'space']
const USUAL = { every: 60, topics: ['nature', 'sea', 'sky', 'greece'], much: 100, blur: 0 }
/** From and to: how much of the photograph shows, as a part of a hundred, and how far it is blurred, in points. */
export const PHOTO_MEASURES = { much: [10, 100], blur: [0, 40] }

export function photosOf(words) {
  let said
  try {
    said = Object(JSON.parse(words || '{}'))
  } catch {
    said = {}
  }
  const number = name => (Number.isFinite(said[name]) ? Math.min(PHOTO_MEASURES[name][1], Math.max(PHOTO_MEASURES[name][0], said[name])) : USUAL[name])
  const topics = Array.isArray(said.topics) ? TOPICS.filter(one => said.topics.includes(one)) : []
  return { every: TIMES.includes(said.every) ? said.every : USUAL.every, topics: topics.length ? topics : USUAL.topics, much: number('much'), blur: number('blur') }
}

export function lookNow() {
  const kind = prefs.getStringPref(KIND, 'theme')
  return { kind: KINDS.includes(kind) ? kind : 'theme', drawing: detailsOf(prefs.getStringPref(DRAWING, '')), photos: photosOf(prefs.getStringPref(PHOTOS, '')) }
}

/** Only what is not as at first is written down. */
function words(now, usual) {
  const others = Object.entries(now).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(usual[name]))
  return others.length ? JSON.stringify(Object.fromEntries(others)) : ''
}

/** All of it as one plain value, so that a change can be taken back as a whole (setting-look.mjs). With some of it, { kind, drawing, photos }, it is the
 * value for how things would be with that, and of the last two only what stands in them is different then. */
export function lookWords({ kind, drawing, photos } = {}) {
  const now = lookNow()
  return [kind ?? now.kind, words({ ...now.drawing, ...drawing }, detailsOf('')), words({ ...now.photos, ...photos }, photosOf(''))].join('\n')
}

const put = (name, value) => (value ? prefs.setStringPref(name, value) : prefs.clearUserPref(name))
export function setLookWords(value) {
  const [kind, drawing, photos] = value.split('\n')
  put(DRAWING, drawing)
  put(PHOTOS, photos)
  prefs.setStringPref(KIND, KINDS.includes(kind) ? kind : 'theme')
}
