/* The row for a theme: a small window in the colours of each one, and two rules to pull for a colour of one's own. Where there is little room, in the
 * menu and in the box, there are only dots. */

import { make, wordButton } from './make.mjs'
import { drawingsOf } from './theme-art.mjs'
import { coloursOf, ownTheme, THEMES, usual } from './theme-colours.mjs'

const NAMES = Object.keys(THEMES)
const both = ([day, night]) => `light-dark(${day}, ${night})`

/** Those that are ready never change, and to work one out takes a while. The menu shows all of them each time it opens. */
const known = { colours: new Map(), drawings: new Map() }
function once(all, name, make) {
  if (name === 'own') return make()
  if (!all.has(name)) all.set(name, make())
  return all.get(name)
}

/** What the small window is drawn with (settings.css). A dot has no room for the drawing behind the home page. */
export function dress(element, name, own, isDot = false) {
  const theme = name === 'own' ? ownTheme(own) : THEMES[name]
  const colours = once(known.colours, name, () => (theme ? coloursOf(theme) : usual))
  const all = { page: 'canvas', side: 'side-solid', bar: 'bar-solid', line: 'rule-strong', mark: 'mark', deep: 'primary' }
  for (const [part, from] of Object.entries(all)) element.style.setProperty(`--${part}`, both(colours[from]))
  if (isDot) return
  const drawings = once(known.drawings, name, () => drawingsOf(name, theme))
  ;['--drawing-day', '--drawing-night'].forEach((part, at) => element.style.setProperty(part, drawings[at]))
}

/** All hues beside each other, as strong as somebody has them now. */
export const rainbow = much => `linear-gradient(to right, ${Array.from({ length: 13 }, (_, at) => coloursOf(ownTheme(`${at * 30} ${Math.max(35, much)}`)).primary[0]).join(', ')})`

/** `set(value)` gets the name of a theme, or "own" with a hue and how strong it is, and perhaps the same once more for what stands around the page.
 * `lastOwn()` is the one that somebody had made last. */
export function themeRow(parts, { title, options, rules }, set, { small, lastOwn }) {
  let own = lastOwn()
  const name = value => value.split(' ')[0]
  const valueOf = one => (one === 'own' ? `own ${own}` : one)
  const cards = [...NAMES, 'own'].map(one =>
    make(
      'button',
      { type: 'button', role: 'radio', className: small ? 'set-choice set-dot' : 'set-choice', dataset: { value: one }, on: { click: () => set(valueOf(one)) }, ...(small && { title: options[one], 'aria-label': options[one] }) },
      make('span', { className: 'set-picture', dataset: { picture: 'theme' } }),
      small ? null : make('span', {}, options[one]),
    ),
  )
  const paint = one => dress(one.firstElementChild, one.dataset.value, own, small)
  cards.forEach(paint)
  const choices = make('span', { className: 'set-choices', role: 'radiogroup', 'aria-label': title }, ...cards)
  const element = make('div', { className: 'set-row', dataset: { look: small ? 'dots' : 'themes' } }, parts, choices)

  // The keyboard goes to the chosen one, and from there the arrows lead on.
  choices.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    cards.at((cards.indexOf(event.target.closest('.set-choice')) + step) % cards.length).focus()
  })

  const rule = (id, max) => make('input', { type: 'range', min: 0, max, step: 1, 'aria-label': rules[id] })
  const [hue, much] = [rule('hue', 359), rule('much', 100)]
  const [aroundHue, aroundMuch] = [rule('aroundHue', 359), rule('aroundMuch', 100)]
  let hasAround = false
  const valueNow = () => `own ${hue.value} ${much.value}${hasAround ? ` ${aroundHue.value} ${aroundMuch.value}` : ''}`
  let isWaiting = false
  const pull = () => {
    if (isWaiting) return
    isWaiting = true
    requestAnimationFrame(() => {
      isWaiting = false
      set(valueNow())
    })
  }
  const line = (id, field) => make('label', {}, make('span', {}, rules[id]), field)
  /** Another colour around the page begins across from the first one, or goes again. */
  const other = wordButton(rules.around, () => {
    hasAround = !hasAround
    if (hasAround) [aroundHue.value, aroundMuch.value] = [(Number(hue.value) + 160) % 360, Math.max(40, Number(much.value))]
    set(valueNow())
  })
  const around = [line('aroundHue', aroundHue), line('aroundMuch', aroundMuch)]
  const mixer = make('div', { className: 'set-mixer', on: { input: pull } }, line('hue', hue), line('much', much), other)

  return {
    element,
    show(value) {
      const now = name(value)
      for (const card of cards) {
        const isChosen = card.dataset.value === now
        card.ariaChecked = String(isChosen)
        card.tabIndex = isChosen ? 0 : -1
      }
      if (now !== 'own') return mixer.remove()
      own = value.slice(4)
      paint(cards.at(-1))
      if (small) return
      const [h, m, otherH, otherM] = own.split(' ')
      hasAround = otherH !== undefined
      // Whoever pulls one of them now is ahead of this.
      if (!document.activeElement?.matches('.set-mixer input') || !mixer.contains(document.activeElement)) {
        hue.value = h
        much.value = m
        if (hasAround) [aroundHue.value, aroundMuch.value] = [otherH, otherM]
      }
      const strengths = at => `linear-gradient(to right, ${[0, 50, 100].map(much => coloursOf(ownTheme(`${at} ${much}`)).primary[0]).join(', ')})`
      hue.style.setProperty('--all', rainbow(Number(m)))
      much.style.setProperty('--all', strengths(h))
      other.textContent = hasAround ? rules.oneColour : rules.around
      if (!hasAround) for (const one of around) one.remove()
      else {
        if (!around[0].isConnected) mixer.append(...around)
        aroundHue.style.setProperty('--all', rainbow(Number(otherM)))
        aroundMuch.style.setProperty('--all', strengths(otherH))
      }
      if (!mixer.isConnected) element.append(mixer)
    },
  }
}
