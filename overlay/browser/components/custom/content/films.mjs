/* Says that films have lost pictures here, and opens the page once more, because only then do they come in the form that costs least
 * (weak-computer.sys.mjs). */

import { language } from './texts.mjs'
import { say } from './toast.mjs'

const WORDS = {
  el: { lost: 'Το βίντεο έχανε εικόνες. Από εδώ και πέρα ζητάμε ελαφρύτερα, που τα προλαβαίνει αυτός ο υπολογιστής.', again: 'Άνοιγμα ξανά' },
  en: { lost: 'The video was losing pictures. From now on we ask for lighter ones, which this computer can keep up with.', again: 'Open it again' },
}

const text = WORDS[language]

export function buildFilms() {
  document.getElementById('tabbrowser-tabbox').addEventListener('custom:films', ({ target: browser }) => {
    say(text.lost, { picture: 'film', button: [text.again, () => browser.reload()], isUnasked: true })
  })
}
