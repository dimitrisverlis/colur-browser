/* How names stand in the middle of our sentences: those of other browsers, and whatever somebody else has written. */

import { language } from './texts.mjs'

/** In Greek some browsers are a «he», Google is a «she», and the others are an «it». */
const articleOf = name => (/^(Edge|Firefox|Floorp|LibreWolf|Waterfox|Zen)\b/.test(name) ? 'τον' : name === 'Google' ? 'την' : 'το')

/** «από το Chrome», «από τον Edge», "from Chrome" */
export const named = name => (language === 'el' ? `${articleOf(name)} ${name}` : name)

/** «στο Chrome», «στον Edge», "in Chrome" */
export const inside = name => (language === 'el' ? `σ${articleOf(name)} ${name}` : `in ${name}`)

/** The name of a file or of a favourite can hold whole sentences, and quotation marks to end ours. So it stands in marks of its
 * own, has none itself, and only so many letters. Of a file the end stays in sight too. */
export function quoted(words, { most = 40, isFile = false } = {}) {
  const plain = words.replace(/\s+/g, ' ').replace(/[«»“”„"]/g, "'").trim()
  const end = isFile ? 14 : 0
  const short = plain.length > most ? `${plain.slice(0, most - end)}…${end ? plain.slice(-end) : ''}` : plain
  return language === 'el' ? `«${short}»` : `“${short}”`
}
