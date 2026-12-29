/* The window for somebody's own styles. Whatever they write shows at once in the browser behind it, and stays only when they say so: a style can hide
 * the very button that would take it back (keep-this.mjs). */

import { inTheMiddle } from './geometry.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { countDown, words as asking } from './keep-this.mjs'
import { whatIsWrong } from './own-look-check.mjs'
import { PIECES, piecesNow } from './own-look-sheet.mjs'
import { switchRow } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { beginTrial: 'resource://custom/trial.sys.mjs', endTrial: 'resource://custom/trial.sys.mjs', isTrial: 'resource://custom/trial.sys.mjs' })

const WORDS = {
  el: {
    title: 'Δικό σας CSS',
    about: 'Για όσους ξέρουν από CSS. Αλλάζει μόνο το παράθυρο του browser, ποτέ τις σελίδες. Βάλτε μόνο ό,τι καταλαβαίνετε, γιατί μπορεί να κρύψει κάτι που χρειάζεστε.',
    pieces: 'Τα κομμάτια σας',
    add: 'Νέο κομμάτι',
    fresh: 'Χωρίς όνομα',
    name: 'Όνομα',
    css: 'Οι κανόνες',
    remove: 'Διαγραφή',
    examples: 'Ξεκινήστε από ένα παράδειγμα',
    draft: 'Δεν το έχετε κρατήσει ακόμη.',
    again: 'Δοκιμή ξανά',
    works: 'Φαίνεται τώρα στο παράθυρο.',
    shows: 'Να φαίνεται στο παράθυρο',
    off: 'Είναι κλειστό.',
    wrong: {
      asks: what => `Ζητά κάτι από το διαδίκτυο, και δεν γίνεται δεκτό: ${what}`,
      nothing: () => 'Δεν έχει κανέναν κανόνα ακόμη.',
      long: () => 'Είναι πολύ μεγάλο.',
    },
    samples: { quiet: 'Χωρίς γραμμές', big: 'Πιο μεγάλο όνομα σελίδας', tint: 'Άλλο χρώμα στη στήλη' },
  },
  en: {
    title: 'Your own CSS',
    about: 'For whoever knows CSS. It changes only the window of the browser, never the pages. Put in only what you understand, because it can hide something that you need.',
    pieces: 'Your pieces',
    add: 'New piece',
    fresh: 'Without a name',
    name: 'Name',
    css: 'The rules',
    remove: 'Delete',
    examples: 'Begin with an example',
    draft: 'You have not kept this yet.',
    again: 'Try it again',
    works: 'It shows in the window now.',
    shows: 'Show it in the window',
    off: 'It is off.',
    wrong: {
      asks: what => `It asks for something on the internet, and is refused: ${what}`,
      nothing: () => 'It has no rule yet.',
      long: () => 'It is much too long.',
    },
    samples: { quiet: 'Without lines', big: 'A larger name of the page', tint: 'Another colour in the column' },
  },
}
export const words = WORDS[language]

const SAMPLES = {
  quiet: '/* All thin lines around the page */\n:root {\n  --look-rule: transparent;\n  --look-rule-hair: transparent;\n}',
  big: '#page-name strong {\n  font-size: 17px;\n}',
  tint: '[data-edge="left"] {\n  background: light-dark(#dfe9ff, #101b33);\n}',
}

const { prefs } = Services
const write = pieces => prefs.setStringPref(PIECES, JSON.stringify(pieces))
/** Somebody has written the last letter so long ago that it can be tried. */
const PAUSE = 450

function fill(win) {
  const { signal } = win.closed
  /** As they are kept. What somebody has written into one of them and not kept is its `draft`, so nothing that they have written gets lost. */
  let pieces = piecesNow()
  let at = pieces.length ? 0 : -1
  /** What the window shows for a moment in the place of some of them, by their number: { css, isOn }. */
  const tried = new Map()
  let waiting

  const list = make('div', { className: 'css-list', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': words.pieces })
  const name = make('input', { type: 'text', 'aria-label': words.name, maxlength: '60', spellcheck: 'false' })
  const field = make('textarea', { 'aria-label': words.css, spellcheck: 'false', rows: '10' })
  const told = make('p', { className: 'css-told', role: 'status' })
  const count = make('span', { role: 'timer' })
  const { element: onOff, show: showOn } = switchRow(make('strong', {}, words.shows), value => change({ isOn: value }))
  const foot = make('footer', { hidden: true }, count, wordButton(asking.no, back), wordButton(asking.yes, keep, { className: 'glass-button primary' }))
  const again = make('footer', { hidden: true }, wordButton(words.again, () => change({ isOn: true })))
  const editor = make('div', { className: 'css-editor' }, make('div', { className: 'css-head' }, make('label', { className: 'glass-search' }, icon('pencil'), name), pictureButton('trash-2', words.remove, remove)), field, told, make('div', { className: 'set-panel' }, onOff), foot, again)
  const empty = make(
    'div',
    { className: 'css-editor' },
    make('h4', {}, words.examples),
    make('div', { className: 'css-samples' }, ...Object.entries(SAMPLES).map(([sample, css]) => wordButton(words.samples[sample], () => add(words.samples[sample], css)))),
  )

  const timer = countDown(left => (count.textContent = asking.back(left)), back)

  /* ---- Trying out, keeping, and going back */

  const isTrying = () => lazy.isTrial(win)
  /** What is kept, unless something is tried just now. That one says itself how it ends. */
  const save = () => isTrying() || keepWritten()
  /** What we write ourselves is no news for us. */
  let isOurs = false
  function ourselves(work) {
    isOurs = true
    work()
    isOurs = false
  }
  const keepWritten = () => ourselves(() => write(pieces))

  function attempt() {
    // A draft that is written down now is still there when the browser ends in the middle of this.
    save()
    if (!lazy.beginTrial(win, [PIECES])) {
      told.textContent = asking.first
      again.hidden = false
      return
    }
    write(pieces.map(({ draft: _draft, ...one }, index) => ({ ...one, ...tried.get(index) })))
    foot.hidden = false
    again.hidden = true
    timer.again()
  }
  function end(isKept) {
    clearTimeout(waiting)
    timer.stop()
    foot.hidden = true
    // Somebody can have gone on writing meanwhile, and then that is a draft.
    const kept = (one, now) => ({ name: one.name, ...now, ...(one.draft !== undefined && one.draft !== now.css && { draft: one.draft }) })
    if (isKept) pieces = pieces.map((one, index) => (tried.has(index) ? kept(one, tried.get(index)) : one))
    tried.clear()
    ourselves(() => lazy.endTrial(win, { isKept }))
    keepWritten()
    show()
  }
  function keep() {
    end(true)
  }
  /** The window looks as before. What was written stays here, and can be mended and tried again. */
  function back() {
    end(false)
  }

  /** Somebody has written something into the piece in front, or turned it on or off. */
  function change({ css = field.value, isOn }) {
    const one = pieces[at]
    const isSame = css === one.css
    pieces = pieces.with(at, { name: one.name, css: one.css, isOn: one.isOn, ...(!isSame && { draft: css }) })
    clearTimeout(waiting)
    const problem = whatIsWrong(css)
    if (!problem) {
      if (isSame && isOn === one.isOn) tried.delete(at)
      else tried.set(at, { css, isOn })
    }
    tell(problem)
    mark()
    again.hidden = true
    if (!problem && (tried.size || isTrying())) waiting = setTimeout(attempt, PAUSE)
    else save()
  }

  function add(called, css) {
    pieces = [...pieces, { name: called, css: '', isOn: false, ...(css && { draft: css }) }]
    at = pieces.length - 1
    show()
    if (css) change({ css, isOn: true })
    else save()
    ;(css ? field : name).focus()
  }
  function remove() {
    if (isTrying()) back()
    pieces = pieces.filter((_one, index) => index !== at)
    at = Math.min(at, pieces.length - 1)
    keepWritten()
    show()
  }

  /* ---- */

  function tell(problem) {
    const { isOn, draft } = pieces[at] ?? {}
    told.toggleAttribute('wrong', Boolean(problem))
    told.textContent = problem ? words.wrong[problem.kind](problem.what) : draft === undefined ? (isOn ? words.works : words.off) : words.draft
    again.hidden = Boolean(problem) || draft === undefined || isTrying()
  }

  /** Which of them the window shows just now, also those that are only tried. */
  const isShown = (one, index) => tried.get(index)?.isOn ?? one.isOn
  function mark() {
    pieces.forEach((one, index) => list.children[index].firstElementChild.replaceWith(icon(isShown(one, index) ? 'check' : 'minus')))
    showOn(isShown(pieces[at], at))
  }

  function show() {
    list.replaceChildren(
      ...pieces.map((one, index) => make('button', { type: 'button', role: 'tab', 'aria-selected': String(index === at), on: { click: () => ((at = index), show()) } }, icon('minus'), make('span', {}, one.name || words.fresh))),
      wordButton(words.add, () => add('', '')),
    )
    editor.hidden = at < 0
    empty.hidden = at >= 0
    if (at < 0) return
    const { name: called, css, draft } = pieces[at]
    if (document.activeElement !== name) name.value = called
    if (field.value !== (draft ?? css)) field.value = draft ?? css
    mark()
    tell(css || draft ? whatIsWrong(draft ?? css) : null)
  }

  field.addEventListener('input', () => change({ css: field.value, isOn: true }))
  name.addEventListener('change', () => {
    pieces = pieces.with(at, { ...pieces[at], name: name.value.trim() })
    save()
    show()
  })
  // Tab writes room at the beginning of a line, as in every editor. Escape first leaves the field.
  field.addEventListener('keydown', event => {
    if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey) {
      event.preventDefault()
      field.setRangeText('  ', field.selectionStart, field.selectionEnd, 'end')
      field.dispatchEvent(new Event('input'))
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      name.focus()
    }
  })

  win.body.classList.add('css-body')
  win.body.append(make('p', { className: 'set-hint' }, words.about), make('div', { className: 'css-parts' }, list, editor, empty))
  // The same window can be open in another window of the browser.
  const heard = () => {
    if (isOurs || lazy.isTrial()) return
    pieces = piecesNow()
    at = Math.min(at < 0 ? 0 : at, pieces.length - 1)
    show()
  }
  prefs.addObserver(PIECES, heard)
  signal.addEventListener('abort', () => {
    prefs.removeObserver(PIECES, heard)
    clearTimeout(waiting)
    timer.stop()
    lazy.endTrial(win)
    // Also what somebody has written in the very last moment.
    if (!lazy.isTrial()) write(pieces)
  })
  show()
}

export const openOwnLook = () => openWindow({ id: 'own-look', title: words.title, icon: 'file-code', size: { width: 780, height: 560 }, place: inTheMiddle, fill })
