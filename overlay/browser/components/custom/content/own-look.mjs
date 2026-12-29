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
    works: 'Φαίνεται τώρα στο παράθυρο.',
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
    works: 'It shows in the window now.',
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
  let pieces = piecesNow()
  let at = pieces.length ? 0 : -1
  let waiting

  const list = make('div', { className: 'look-list', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': words.pieces })
  const name = make('input', { type: 'text', 'aria-label': words.name, maxlength: '60', spellcheck: 'false' })
  const field = make('textarea', { 'aria-label': words.css, spellcheck: 'false', rows: '10' })
  const told = make('p', { className: 'look-told', role: 'status' })
  const count = make('span', { role: 'timer' })
  const { element: onOff, show: showOn } = switchRow(make('strong', {}, words.works), value => change({ isOn: value }))
  const foot = make('footer', { hidden: true }, count, wordButton(asking.no, back), wordButton(asking.yes, keep, { className: 'glass-button primary' }))
  const editor = make('div', { className: 'look-editor' }, make('div', { className: 'look-head' }, make('label', { className: 'glass-search' }, icon('pencil'), name), pictureButton('trash-2', words.remove, remove)), field, told, make('div', { className: 'set-panel' }, onOff), foot)
  const empty = make(
    'div',
    { className: 'look-editor' },
    make('h4', {}, words.examples),
    make('div', { className: 'look-samples' }, ...Object.entries(SAMPLES).map(([sample, css]) => wordButton(words.samples[sample], () => add({ name: words.samples[sample], css, isOn: true })))),
  )

  const timer = countDown(left => (count.textContent = asking.back(left)), back)

  /* ---- Trying out, keeping, and going back */

  function attempt() {
    lazy.beginTrial([PIECES])
    write(pieces.map(({ draft: _draft, ...one }) => one))
    foot.hidden = false
    timer.again()
  }
  function keep() {
    timer.stop()
    foot.hidden = true
    lazy.endTrial({ isKept: true })
    pieces = piecesNow()
    show()
  }
  /** The window looks as before. What was written stays here, and can be mended. */
  function back() {
    timer.stop()
    foot.hidden = true
    const written = pieces
    lazy.endTrial()
    const kept = piecesNow()
    pieces = written.map((one, index) => (kept[index]?.css === one.css && kept[index]?.isOn === one.isOn ? one : { ...one, css: kept[index]?.css ?? '', isOn: kept[index]?.isOn ?? false, draft: one.css }))
    write(pieces)
    show()
  }

  function change(what) {
    pieces = pieces.map((one, index) => (index === at ? { ...one, ...what, draft: undefined } : one))
    clearTimeout(waiting)
    const problem = whatIsWrong(pieces[at].css)
    tell(problem)
    if (problem) return
    waiting = setTimeout(attempt, PAUSE)
  }

  function add(piece) {
    pieces = [...pieces, piece]
    at = pieces.length - 1
    show()
    if (piece.css) change({})
    else write(pieces)
    ;(piece.css ? field : name).focus()
  }
  function remove() {
    if (lazy.isTrial()) keep()
    pieces = pieces.filter((_one, index) => index !== at)
    at = Math.min(at, pieces.length - 1)
    write(pieces)
    show()
  }

  /* ---- */

  function tell(problem) {
    const { isOn, draft } = pieces[at] ?? {}
    told.toggleAttribute('wrong', Boolean(problem))
    told.textContent = problem ? words.wrong[problem.kind](problem.what) : draft === undefined ? (isOn ? words.works : words.off) : words.draft
  }

  function show() {
    list.replaceChildren(
      ...pieces.map((one, index) =>
        make('button', { type: 'button', role: 'tab', 'aria-selected': String(index === at), on: { click: () => ((at = index), show()) } }, icon(one.isOn ? 'check' : 'minus'), make('span', {}, one.name || words.fresh)),
      ),
      wordButton(words.add, () => add({ name: '', css: '', isOn: true })),
    )
    editor.hidden = at < 0
    empty.hidden = at >= 0
    if (at < 0) return
    const { name: called, css, draft, isOn } = pieces[at]
    if (document.activeElement !== name) name.value = called
    if (field.value !== (draft ?? css)) field.value = draft ?? css
    showOn(isOn)
    tell(css || draft ? whatIsWrong(draft ?? css) : null)
  }

  field.addEventListener('input', () => change({ css: field.value, isOn: true }))
  name.addEventListener('change', () => {
    pieces = pieces.map((one, index) => (index === at ? { ...one, name: name.value.trim() } : one))
    if (!lazy.isTrial()) write(pieces)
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

  win.body.classList.add('look-body')
  win.body.append(make('p', { className: 'set-hint' }, words.about), make('div', { className: 'look-parts' }, list, editor, empty))
  signal.addEventListener('abort', () => {
    clearTimeout(waiting)
    if (lazy.isTrial()) back()
    timer.stop()
  })
  show()
}

export const openOwnLook = () => openWindow({ id: 'own-look', title: words.title, icon: 'file-code', size: { width: 780, height: 560 }, place: inTheMiddle, fill })
