/* A list whose lines somebody puts into another order, with the mouse or with two buttons on each, and each of which can be there or not. */

import { icon, iconTile, make, pictureButton } from './make.mjs'
import { language } from './texts.mjs'

const WORDS = {
  el: { up: name => `Πιο πάνω: ${name}`, down: name => `Πιο κάτω: ${name}` },
  en: { up: name => `Further up: ${name}`, down: name => `Further down: ${name}` },
}
const words = WORDS[language]

/** `changed({ order, hidden })` hears both as lists of names. `show(items, hidden)` draws { id, icon, title }. */
export function sorter(label, changed) {
  const element = make('ul', { className: 'sorter', 'aria-label': label })
  const say = () => changed({ order: [...element.children].map(({ dataset }) => dataset.id), hidden: [...element.children].filter(one => !one.hasAttribute('there')).map(({ dataset }) => dataset.id) })

  /** The line goes along with the mouse, past the others. */
  function pull(event) {
    const line = event.currentTarget
    if (event.button || event.target.closest('button')) return
    event.preventDefault()
    const listen = new AbortController()
    const how = { signal: listen.signal }
    const before = [...element.children]
    line.setPointerCapture(event.pointerId)
    line.toggleAttribute('pulled', true)
    line.addEventListener('pointermove', ({ clientY: y }) => {
      const next = [...element.children].filter(one => one !== line).find(one => {
        const { top, height } = one.getBoundingClientRect()
        return y < top + height / 2
      })
      if (line.nextElementSibling !== (next ?? null)) element.moveBefore(line, next ?? null)
    }, how)
    const stop = () => {
      listen.abort()
      line.removeAttribute('pulled')
      if ([...element.children].some((one, at) => one !== before[at])) say()
    }
    for (const type of ['pointerup', 'pointercancel']) line.addEventListener(type, stop, how)
  }

  function step(line, by) {
    const other = by < 0 ? line.previousElementSibling : line.nextElementSibling
    if (!other) return
    const { activeElement: used } = document
    element.moveBefore(line, by < 0 ? other : other.nextElementSibling)
    used?.focus()
    say()
  }

  return {
    element,
    show(items, hidden) {
      const { id: usedLine, what } = document.activeElement?.closest?.('.sorter') === element ? { id: document.activeElement.closest('li').dataset.id, what: document.activeElement.dataset.what } : {}
      element.replaceChildren(
        ...items.map(({ id, icon: picture, title }) => {
          const isThere = !hidden.includes(id)
          const button = (name, press, more) => pictureButton(name, more.label, press, { dataset: { what: more.what } })
          const line = make(
            'li',
            { dataset: { id }, there: isThere, on: { pointerdown: pull } },
            icon('ellipsis'),
            iconTile(picture),
            make('span', {}, title),
            button('chevron-up', () => step(line, -1), { label: words.up(title), what: 'up' }),
            button('chevron-down', () => step(line, 1), { label: words.down(title), what: 'down' }),
            make('button', { type: 'button', role: 'switch', className: 'set-switch', 'aria-checked': String(isThere), 'aria-label': title, dataset: { what: 'there' }, on: { click: () => (line.toggleAttribute('there'), say()) } }, make('span', { className: 'set-track', 'aria-hidden': 'true' })),
          )
          return line
        }),
      )
      if (usedLine) element.querySelector(`[data-id="${CSS.escape(usedLine)}"] [data-what="${what}"]`)?.focus()
    },
  }
}
