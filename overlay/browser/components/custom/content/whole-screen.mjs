/* What is said when a page fills the whole screen or holds the mouse: whose page it is, and how one gets out again.
 * The engine decides when this comes, how long it stays and which name it has. That protects people from pages that
 * pretend to be something else, so all of it stays as it is. Ours are the words and the look. */

import { icon, iconTile, make } from './make.mjs'
import { safety } from './page-bar.mjs'
import { language } from './texts.mjs'

const WORDS = {
  el: {
    exit: 'Έξοδος',
    unsafe: 'Η σύνδεση δεν είναι ασφαλής.',
    'fullscreen-warning': {
      picture: 'maximize',
      page: ['Η σελίδα ', ' γέμισε όλη την οθόνη'],
      nameless: 'Αυτή η σελίδα γέμισε όλη την οθόνη',
      wayOut: 'Για έξοδο πατήστε',
      wayOutLocked: 'Για έξοδο κρατήστε πατημένο το',
    },
    'pointerlock-warning': {
      picture: 'mouse-pointer',
      page: ['Η σελίδα ', ' κρατά το βέλος του ποντικιού'],
      nameless: 'Αυτή η σελίδα κρατά το βέλος του ποντικιού',
      wayOut: 'Για να το πάρετε πίσω πατήστε',
    },
  },
  en: {
    exit: 'Leave',
    unsafe: 'The connection is not safe.',
    'fullscreen-warning': {
      picture: 'maximize',
      page: ['The page ', ' fills the whole screen'],
      nameless: 'This page fills the whole screen',
      wayOut: 'To leave, press',
      wayOutLocked: 'To leave, hold down',
    },
    'pointerlock-warning': {
      picture: 'mouse-pointer',
      page: ['The page ', ' is holding the mouse pointer'],
      nameless: 'This page is holding the mouse pointer',
      wayOut: 'To get it back, press',
    },
  },
}

const text = WORDS[language]
const ESCAPE = navigator.platform.startsWith('Mac') ? 'esc' : 'Esc'

/** The name that the engine wrote into its own sentence, or nothing for a page without one. */
function nameIn(notice) {
  const sentence = notice.querySelector('.pointerlockfswarning-domain-text')
  return sentence.hidden ? null : document.l10n.getAttributes(sentence).args?.domain
}

/** The name in its own letters, with the sign that our bar has for it when the connection is not safe. */
const named = name => [safety() === 'unsafe' && make('span', { className: 'notice-unsafe', role: 'img', 'aria-label': text.unsafe }, icon('triangle-alert')), make('strong', {}, name)].filter(Boolean)

function say(notice, isLocked) {
  const { picture, page, nameless, wayOut, wayOutLocked } = text[notice.id]
  const name = nameIn(notice)
  const card = [
    iconTile(picture),
    make(
      'div',
      { className: 'notice-words', role: 'alert' },
      make('span', {}, ...(name ? [page[0], ...named(name), page[1]] : [nameless])),
      make('small', {}, isLocked ? wayOutLocked : wayOut, ' ', make('kbd', {}, ESCAPE)),
    ),
  ]
  for (const old of notice.querySelectorAll('.icon-tile, .notice-words')) old.remove()
  notice.prepend(...card)

  const button = notice.querySelector('button')
  if (!button) return
  button.removeAttribute('data-l10n-id')
  button.textContent = text.exit
}

export function buildWholeScreen() {
  // The engine reads its script about this when somebody asks for a part of it, and the notice comes along.
  void FullScreen
  const { show } = PointerlockFsWarning
  PointerlockFsWarning.show = function (origin, id, timeout, delay, isLocked) {
    show.call(this, origin, id, timeout, delay, isLocked)
    say(document.getElementById(id), isLocked)
  }
}
