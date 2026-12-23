/* How the article looks: size, letters, paper, width and space, and the card where they are chosen. The settings
 * keep the names that Firefox gave them (reader.*), so nothing that somebody chose is lost with a new version. Every
 * open article follows them, whoever changes them. */

import { AsyncPrefs } from 'resource://gre/modules/AsyncPrefs.sys.mjs'
import { maker, text } from './reading-make.sys.mjs'

const { prefs } = Services

/** The steps of reader.font_size, from 1 on. */
const SIZES = [12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 40, 56, 72, 96, 128]
const NORMAL_SIZE = 20

/** What can be chosen. Firefox has nine steps where three are enough to see a difference; whoever has another one
 * keeps it until they choose. */
const CHOICES = {
  letters: { pref: 'reader.font_type', values: ['sans-serif', 'serif', 'Verdana', 'monospace'] },
  paper: { pref: 'reader.color_scheme', values: ['auto', 'light', 'sepia', 'gray', 'dark', 'black', 'contrast', 'custom'] },
  width: { pref: 'reader.content_width', values: [2, 3, 6] },
  lines: { pref: 'reader.line_height', values: [3, 4, 6] },
  weight: { pref: 'reader.font_weight', values: ['light', 'regular', 'bold'] },
  letterSpace: { pref: 'reader.character_spacing', values: [1, 2, 4] },
  wordSpace: { pref: 'reader.word_spacing', values: [1, 3, 5] },
  align: { pref: 'reader.text_alignment', values: ['left', 'center', 'right', 'justify'] },
}
const SIZE = 'reader.font_size'
const COLOURS = {
  background: '#ffffff',
  foreground: '#14151a',
  'unvisited-links': '#0060df',
  'visited-links': '#321c64',
  'selection-highlight': '#ffffcc',
}
/** The same for a dark paper, so that everything can be read as soon as somebody has chosen one. */
const COLOURS_ON_DARK = { ...COLOURS, foreground: '#e6e3dc', 'unvisited-links': '#8ab4ff', 'visited-links': '#c9b1ff', 'selection-highlight': '#5c5730' }
const colourPref = name => `reader.custom_colors.${name}`

const between = (least, value, most) => Math.min(most, Math.max(least, value))
const nearest = (values, now) => values.reduce((near, value) => (Math.abs(value - now) < Math.abs(near - now) ? value : near))
const isBright = colour => {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 140
}

export class Look {
  #root
  #rows = {}
  /** What was chosen just now and is still on its way to the settings, which are kept in another process. */
  #chosen = new Map()

  constructor(document) {
    this.#root = document.documentElement
    this.card = this.#build(maker(document))
    prefs.addObserver('reader.', this)
    this.show()
  }

  end() {
    prefs.removeObserver('reader.', this)
  }

  observe(_, __, name) {
    if (this.#chosen.get(name) === this.#kept(name)) this.#chosen.delete(name)
    this.show()
  }

  #kept(name) {
    return prefs.getPrefType(name) === prefs.PREF_INT ? prefs.getIntPref(name) : prefs.getStringPref(name, '')
  }

  #read(name) {
    return this.#chosen.get(name) ?? this.#kept(name)
  }

  /** One of somebody's own colours, or one that fits their paper. */
  #own(name) {
    const paper = this.#read(colourPref('background')) || COLOURS.background
    return this.#read(colourPref(name)) || (isBright(paper) ? COLOURS : COLOURS_ON_DARK)[name]
  }

  #write(name, value) {
    this.#chosen.set(name, value)
    this.show()
    AsyncPrefs.set(name, value)
  }

  get #size() {
    return between(1, this.#read(SIZE), SIZES.length)
  }

  changeSize(by) {
    const size = between(1, this.#size + by, SIZES.length)
    if (size !== this.#size) this.#write(SIZE, size)
  }

  usualSize() {
    this.#chosen.delete(SIZE)
    AsyncPrefs.reset(SIZE)
  }

  #reset(names) {
    this.#chosen.clear()
    for (const name of names) AsyncPrefs.reset(name)
  }

  /** The styles find all of it on the page itself (reading.css). */
  show() {
    const { dataset, style } = this.#root
    const read = name => this.#read(CHOICES[name].pref)

    dataset.paper = read('paper')
    dataset.weight = read('weight')
    dataset.letters = read('letters')
    // Some other letters, by their name. Firefox can keep that too.
    if (CHOICES.letters.values.includes(read('letters'))) style.removeProperty('--letters')
    else style.setProperty('--letters', `"${read('letters').replaceAll(/["\\]/g, '')}"`)

    style.setProperty('--scale', SIZES[this.#size - 1] / NORMAL_SIZE)
    style.setProperty('--column', 20 + 5 * (between(1, read('width'), 9) - 1))
    style.setProperty('--line', (1 + 0.2 * (between(1, read('lines'), 9) - 1)).toFixed(2))
    style.setProperty('--letter-space', `${(0.03 * (between(1, read('letterSpace'), 9) - 1)).toFixed(2)}em`)
    style.setProperty('--word-space', `${(0.05 * (between(1, read('wordSpace'), 9) - 1)).toFixed(2)}em`)
    style.setProperty('--align', read('align'))

    for (const name of Object.keys(COLOURS)) style.setProperty(`--own-${name}`, this.#own(name))
    style.setProperty('--own-scheme', isBright(this.#own('background')) ? 'light' : 'dark')

    for (const row of Object.values(this.#rows)) row()
  }

  /* ---- The card */

  #build({ make, icon, button }) {
    const labelled = (name, role, ...parts) => make('div', { className: `choice ${name}`, role, 'aria-label': text[name] }, make('h3', { 'aria-hidden': 'true' }, text[name]), ...parts)

    /** One out of a few. `draw(value, at)` makes what shows the choice. */
    const choice = (name, draw, names) => {
      const { pref, values } = CHOICES[name]
      const options = values.map((value, at) =>
        make(
          'label',
          { title: names[value] ?? names[at] },
          make('input', { type: 'radio', name, value, 'aria-label': names[value] ?? names[at], on: { input: () => this.#write(pref, value) } }),
          draw(value, at),
        ),
      )
      this.#rows[name] = () => {
        const now = this.#read(pref)
        const shown = typeof now === 'number' ? nearest(values, now) : now
        for (const { control } of options) control.checked = control.value === String(shown)
      }
      return labelled(name, 'radiogroup', make('div', { className: 'options' }, ...options))
    }
    const word = (kind, names) => value => make('span', { [`data-${kind}`]: value }, value === 'custom' ? icon('palette') : null, make('b', {}, names[value]))
    const drawing = names => (value, at) => make('span', {}, make('i', { 'data-step': at }), make('small', {}, names[at]))

    const less = button('minus', text.smaller, () => this.changeSize(-1))
    const more = button('plus', text.bigger, () => this.changeSize(1))
    const size = make('output')
    this.#rows.size = () => {
      size.value = `${Math.round((SIZES[this.#size - 1] / NORMAL_SIZE) * 100)}%`
      less.disabled = this.#size === 1
      more.disabled = this.#size === SIZES.length
    }

    const wells = Object.keys(COLOURS).map(name =>
      make('label', { className: 'well' }, make('input', { type: 'color', name, on: { input: ({ target }) => this.#write(colourPref(name), target.value) } }), make('span', {}, text.colours[name])),
    )
    const own = make(
      'div',
      { className: 'own-paper' },
      ...wells,
      make('button', { type: 'button', className: 'line', on: { click: () => this.#reset(Object.keys(COLOURS).map(colourPref)) } }, icon('rotate-ccw'), text.reset),
    )
    this.#rows.own = () => {
      own.hidden = this.#read(CHOICES.paper.pref) !== 'custom'
      for (const { control } of wells) control.value = this.#own(control.name)
    }

    const align = choice('align', value => make('span', {}, icon(`text-align-${{ left: 'start', right: 'end' }[value] ?? value}`)), text.aligns)
    const showAlign = this.#rows.align
    this.#rows.align = () => {
      showAlign()
      // Where a line begins depends on the language. Nothing was chosen then, but one of them is true.
      if (this.#read(CHOICES.align.pref) === 'start') align.querySelector('[value="left"]').checked = true
    }

    const all = [SIZE, ...Object.values(CHOICES).map(({ pref }) => pref)]
    return make(
      'section',
      { className: 'card look-card', popover: 'auto', role: 'dialog', 'aria-label': text.look },
      labelled('size', 'group', make('div', { className: 'steps' }, less, size, more)),
      choice('letters', word('letters', text.kinds), text.kinds),
      choice('paper', word('paper', text.papers), text.papers),
      own,
      choice('width', drawing(text.widths), text.widths),
      choice('lines', drawing(text.lineSpaces), text.lineSpaces),
      make(
        'details',
        { on: { toggle: ({ target }) => target.open && target.scrollIntoView({ block: 'nearest' }) } },
        make('summary', {}, text.more, icon('chevron-down')),
        choice('weight', word('weight', text.weights), text.weights),
        choice('letterSpace', drawing(text.spaces), text.spaces),
        choice('wordSpace', drawing(text.spaces), text.spaces),
        align,
        make('button', { type: 'button', className: 'line', on: { click: () => this.#reset(all) } }, icon('rotate-ccw'), text.reset),
      ),
    )
  }
}
