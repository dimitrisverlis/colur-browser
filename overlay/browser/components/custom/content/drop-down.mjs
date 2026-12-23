/* The list of a drop-down in a page. Firefox fills it and tells the page what was chosen. From us comes the finding:
 * in a long list letters that are typed stand above it, and only what fits them is left. */

import { fitTo } from './at-field.mjs'
import { make } from './make.mjs'
import { language } from './texts.mjs'
import { begins } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { SelectParentHelper: 'resource://gre/actors/SelectParent.sys.mjs' })

const WORDS = {
  el: { find: 'Γράψτε για να βρείτε', nothing: 'Δεν βρέθηκε τίποτα' },
  en: { find: 'Type to find', nothing: 'Nothing found' },
}
const words = WORDS[language]

/** So many are seen at once (fields.css). In a longer list it is worth looking for one. */
const SEEN = 12
/** A page often writes smaller than anybody likes to read. */
const smallest = () => (document.documentElement.hasAttribute('easy') ? 17 : 14.5)
/** A longer text goes on in a second line. */
const LONG = 64

/** What the engine paints a drop-down with when the page says nothing, light and dark. */
const PLAIN = ['rgb(233, 233, 237)', 'rgb(43, 42, 51)']

/** Firefox writes the letters and colours of the page into a style sheet of the list. The letters keep their size,
 * unless that is too small. When all entries have one and the same colour behind them, it is that of the list. */
function readable(list) {
  const { sheet } = list.parentNode.querySelector('#ContentSelectDropdownStylesheet')
  const rules = [...sheet.cssRules].filter(({ style }) => style)
  for (const { style } of rules) {
    if (style.fontSize) style.fontSize = `${Math.max(parseFloat(style.fontSize), smallest())}px`
  }

  if (list.hasAttribute('customoptionstyling')) return
  const painted = rules.filter(({ style }) => style.backgroundColor)
  for (const { style } of painted) if (PLAIN.includes(style.backgroundColor)) style.backgroundColor = ''
  const colours = new Set(painted.map(({ style }) => style.backgroundColor).filter(Boolean))
  const lines = [...list.children].filter(line => line.localName === 'menuitem')
  const isOnAll = lines.every(line => painted.some(rule => line.matches(rule.selectorText.replace(/:not\(.*$/, ''))))
  if (colours.size !== 1 || !isOnAll) return
  const [colour] = colours
  list.style.setProperty('--content-select-background-image', `linear-gradient(${colour}, ${colour})`)
  list.style.setProperty('--panel-text-color', painted[0].style.color)
  list.setAttribute('customoptionstyling', 'true')
  for (const { style } of painted) style.backgroundColor = ''
}

function wrapLong(list) {
  for (const line of list.children) {
    const label = line.getAttribute('label') ?? ''
    if (label.length < LONG) continue
    const text = line.querySelector('.menu-text')
    text.removeAttribute('value')
    text.textContent = label
    line.setAttribute('long', '')
  }
}

function finderOf(list) {
  const box = list.scrollBox
  const typedPart = make('span', { part: 'find-words' })
  const line = make('div', { part: 'find' }, make('span', { part: 'find-icon' }), typedPart)
  const nothing = make('div', { part: 'find-nothing', role: 'status' }, words.nothing)
  box.setAttribute('exportparts', `${box.getAttribute('exportparts')}, find, find-icon, find-words, find-typed, find-nothing`)
  box.shadowRoot.querySelector('scrollbox').before(line, nothing)
  let typed = ''
  // Styles from outside reach these parts, but not whether they are hidden.
  const showPart = (part, isShown) => part.style.setProperty('display', isShown ? '' : 'none', 'important')

  /** Leaves what fits, with the groups to which it belongs, and goes to the first of it. */
  function show() {
    typedPart.textContent = typed || words.find
    typedPart.part.toggle('find-typed', Boolean(typed))
    let first = null
    let group = null
    for (const line of list.children) {
      if (line.localName === 'menucaption') {
        group = line
        group.hidden = Boolean(typed) || line.hiddenByContent
      } else if (line.localName === 'menuitem') {
        line.hidden = line.hiddenByContent || (Boolean(typed) && !begins(typed, line.getAttribute('label')))
        if (line.hidden) continue
        if (group && line.hasAttribute('indented')) group.hidden = false
        if (!line.hasAttribute('disabled')) first ??= line
      } else {
        line.hidden = Boolean(typed)
      }
    }
    showPart(nothing, !first)
    list.parentNode.activeChild = typed ? first : list.parentNode.selectedItem
  }

  /** The list stays as large as it was. Otherwise it would jump with every letter. */
  function keepSize() {
    const { width, height } = box.scrollbox.getBoundingClientRect()
    Object.assign(box.scrollbox.style, { minWidth: `${width}px`, minHeight: `${height}px` })
  }

  function change(next) {
    if (!typed) keepSize()
    typed = next
    show()
  }

  return {
    /** Whether the key was a letter for us. All others do what they always do in a list. */
    letter(letter) {
      if (line.style.display === 'none' || (letter === ' ' && !typed)) return false
      change(typed + letter)
      return true
    },
    back() {
      if (!typed) return false
      change(typed.slice(0, -1))
      return true
    },
    refresh() {
      if (typed) show()
    },
    start() {
      typed = ''
      Object.assign(box.scrollbox.style, { minWidth: '', minHeight: '' })
      const count = [...list.children].filter(line => line.localName === 'menuitem' && !line.hidden).length
      showPart(line, count > SEEN)
      showPart(nothing, false)
      typedPart.textContent = words.find
      typedPart.part.remove('find-typed')
    },
  }
}

const finders = new WeakMap()

function open(list) {
  if (!finders.has(list)) finders.set(list, finderOf(list))
  const finder = finders.get(list)
  const dress = () => {
    readable(list)
    wrapLong(list)
  }
  dress()
  finder.start()
  fitTo(list, lazy.SelectParentHelper._selectRect)

  // A page may change the entries while the list is open. Firefox makes all of them anew then.
  const watcher = new MutationObserver(() => {
    dress()
    finder.refresh()
  })
  watcher.observe(list, { childList: true })

  const closed = new AbortController()
  const keys = event => {
    const { type, key, ctrlKey, altKey, metaKey } = event
    if (ctrlKey || altKey || metaKey) return
    const isOurs = type === 'keydown' ? key === 'Backspace' && finder.back() : [...key].length === 1 && finder.letter(key)
    if (!isOurs) return
    // Neither the list itself nor the page may do something with it as well.
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  for (const type of ['keydown', 'keypress']) window.addEventListener(type, keys, { capture: true, signal: closed.signal })
  list.addEventListener('popuphidden', () => (watcher.disconnect(), closed.abort()), { once: true })
}

export function buildDropDown() {
  document.addEventListener('popupshowing', ({ target: list }) => list.id === 'ContentSelectDropdownPopup' && open(list))
}
