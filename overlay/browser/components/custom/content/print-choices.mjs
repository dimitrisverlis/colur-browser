/* What can be chosen in the window for printing. The engine's print.js works with lists and fields. Here each of its lists
 * becomes a few choices next to each other, and each number gets a smaller and a larger. The list still does the work, and
 * is not to be seen. */

import { make } from './make.mjs'
import { all, byId, change, PDF, printers, sheets, work } from './print-engine.mjs'
import { PAPERS, usualPaper } from './print-printers.mjs'
import { words } from './print-words.mjs'

const { nsIPrintSettings: SETTINGS } = Ci

/* ---- Lists */

/** The choices in the place of each of them, by its id. */
export const lists = {}
const EVERY_SECOND = ['odd', 'even']

/** `place` is where the choices go. It names the list. */
function choicesOf(place) {
  const list = byId(place.dataset.list)
  const names = words.choices[list.id]
  const choices = [...list.options]
    .filter(({ value }) => names[value])
    .map(option => {
      const name = make('span', {}, names[option.value])
      const radio = make('input', { type: 'radio', name: `${list.id}-choice`, value: option.value })
      radio.addEventListener('input', event => event.stopPropagation())
      radio.addEventListener('click', () => change(list, option.value))
      return { option, name, radio, element: make('label', { className: 'set-choice' }, radio, name) }
    })
  const choice = value => choices.find(({ option }) => option.value === value)
  place.append(...choices.map(({ element }) => element))
  lists[list.id] = {
    name: (value, name) => (choice(value).name.textContent = name),
    press: value => choice(value).radio.click(),
    /** Puts these at the end, in this order. What has the keyboard would lose it, so nothing moves without need. */
    order(values) {
      const wanted = values.map(value => choice(value).element)
      if (wanted.some((element, at) => element !== [...place.children].slice(-wanted.length)[at])) place.append(...wanted)
    },
  }
  return () => {
    // Every second page is one of the ways to choose some.
    const now = EVERY_SECOND.includes(list.value) ? 'custom' : list.value
    for (const { option, radio, element } of choices) {
      radio.checked = option.value === now
      radio.disabled = list.disabled
      element.hidden = option.hidden
    }
  }
}

/** A button for every second page, for printers that people have to turn the paper for. Pressed once more it goes away
 * again. The engine keeps count itself, also when a change makes more pages. */
function everySecond(button) {
  const { every } = button.dataset
  const list = byId('range-picker')
  button.addEventListener('click', () => change(list, list.value === every ? 'custom' : every))
  const show = () => {
    button.ariaPressed = String(list.value === every)
    if (list.value === every) byId('every-second').textContent = words.every[every]
  }
  list.addEventListener('input', show)
  return show
}

/** Fewer and more, smaller and bigger. */
function step(button) {
  const field = button.parentElement.querySelector('input')
  const by = Number(button.dataset.step)
  button.addEventListener('click', () => change(field, Math.min(Math.max((field.valueAsNumber || 0) + by, field.min), field.max)))
  return () => {
    const isAtEnd = by < 0 ? field.valueAsNumber <= Number(field.min) : field.valueAsNumber >= Number(field.max)
    // print.js switches everything on again, but not what is marked like this.
    button.toggleAttribute('disallowed', isAtEnd)
    button.disabled = isAtEnd || field.disabled
  }
}

/** Makes all of them, and gives back what shows how things stand. */
export function buildChoices() {
  const shown = [...all('[data-list]').map(choicesOf), ...all('[data-every]').map(everySecond), ...all('[data-step]').map(step)]
  byId('reset').addEventListener('click', () => {
    for (const [, , putBack] of changes(work.viewSettings)) putBack()
    byId('more-settings').querySelector('summary').focus()
  })
  return view => {
    nameSides(view)
    drawMargins(view)
    keepEdgesFree(view)
    for (const show of shown) show()
    sayChanges(view)
  }
}

/* ---- Paper that lies sideways is turned over its other edge to be read like a book. */

function nameSides({ orientation }) {
  const { 'long-edge': book, 'short-edge': calendar } = words.choices['duplex-select']
  const edges = ['long-edge', 'short-edge']
  if (orientation !== SETTINGS.kPortraitOrientation) edges.reverse()
  const sides = lists['duplex-select']
  sides.name(edges[0], book)
  sides.name(edges[1], calendar)
  sides.order(edges)
}

/* ---- Margins. The drawing between their fields has the shape and the margins of the sheet. */

function drawMargins(view) {
  const isInches = view.paperSizeUnit !== SETTINGS.kPaperSizeMillimeters
  const isUpright = view.orientation === SETTINGS.kPortraitOrientation
  const sides = [view.paperWidth, view.paperHeight].map(side => (isInches ? side : side / 25.4))
  const [width, height] = isUpright ? sides : sides.reverse()
  const longer = Math.max(width, height)
  const sheet = byId('margin-unit')
  sheet.textContent = isInches ? words.inches : words.millimetres
  // The empty sheet that is shown while the engine draws has this shape too.
  sheets.style.setProperty('--shape', width / height)
  const part = (margin, side) => `${(100 * margin) / side}%`
  sheet.style.cssText = `width: ${(9 * width) / longer}em; height: ${(9 * height) / longer}em; --margins: ${part(view.marginTop, height)} ${part(view.marginRight, width)} ${part(view.marginBottom, height)} ${part(view.marginLeft, width)}`
}

/** In inches: what printers leave free at the edge of the paper, and one line of small letters. */
const ROOM_FOR_EDGES = 0.33
let wasTight = null
let tookEdges = false

/** In narrow margins the title and the date would lie on the first line of the page. They go, and come back with the
 * room. Whoever switches them on again all the same has them. */
function keepEdgesFree(view) {
  const isTight = Math.min(view.marginTop, view.marginBottom) < ROOM_FOR_EDGES
  const isOn = view.printFootersHeaders
  const edges = byId('headers-footers-enabled')
  if (isTight && wasTight === false && isOn) {
    tookEdges = true
    edges.click()
  } else if (!isTight && tookEdges) {
    tookEdges = false
    if (!isOn) edges.click()
  }
  wasTight = isTight
  byId('edges-note').textContent = isTight ? words.noEdges : words.edgesHint
  byId('headers-footers').hidden = !canHaveEdges(view)
}

/** A PDF stays as it is, up to the edge of the paper, unless somebody gives it margins. The engine takes the row for the
 * background away when it prints one. */
const canHaveEdges = ({ margins }) => Boolean(byId('backgrounds')) || margins !== 'default'

/* ---- What is not as the printer has it by itself. The engine keeps such choices for the next time, and the next time
 * nobody remembers them. */

/** The values of the engine's list for what a printer does by itself. */
const DUPLEX = { [SETTINGS.kDuplexNone]: 'off', [SETTINGS.kDuplexFlipOnLongEdge]: 'long-edge', [SETTINGS.kDuplexFlipOnShortEdge]: 'short-edge' }

/** Each has its words, and what puts it back. */
function changes(view) {
  const { orientation, paperId, duplex } = work.defaultSettings
  const isUpright = view.orientation === SETTINGS.kPortraitOrientation
  const paper = view.printerName === PDF ? PAPERS[usualPaper].id : paperId
  const edges = byId('headers-footers-enabled')
  const background = byId('backgrounds-enabled')
  const { changes: names } = words
  return [
    [view.orientation !== orientation, isUpright ? names.upright : names.lying, () => byId(isUpright ? 'landscape' : 'portrait').click()],
    [printers.availablePaperSizes[paper] && view.paperId !== paper, names.paper(view.currentPaper?.name), () => change(byId('paper-size-picker'), paper)],
    [view.numPagesPerSheet > 1, names.perSheet(view.numPagesPerSheet), () => lists['pages-per-sheet-picker'].press('1')],
    [view.supportsDuplex && view.duplex !== duplex, view.duplex === SETTINGS.kDuplexNone ? names.oneSide : names.twoSides, () => change(byId('duplex-select'), DUPLEX[duplex])],
    [!view.shrinkToFit, names.size(Math.round(view.scaling * 100)), () => byId('fit-choice').click()],
    [view.margins !== 'default', names.margins[view.margins], () => lists['margins-picker'].press('default')],
    [!edges.checked && !wasTight && canHaveEdges(view), names.noEdges, () => edges.click()],
    [background?.checked, names.background, () => background.click()],
  ].filter(([isChanged]) => isChanged)
}

function sayChanges(view) {
  const found = changes(view)
  const note = byId('more-note')
  note.textContent = found.length ? words.changed(found.map(([, name]) => name).join(', ')) : words.moreHint
  note.toggleAttribute('changed', found.length > 0)
  byId('usually').hidden = !found.length
}
