/* What the pages for bad moments are made of. How it looks is in recovery.css. */

import { icon, iconTile, make } from './make.mjs'

export const button = (label, click, properties) => make('button', { type: 'button', on: { click }, ...properties }, label)

/** A picture on its tile, in another colour than usual where it means something else. */
export function tile(picture, tone) {
  const element = iconTile(picture)
  if (tone) element.dataset.tone = tone
  return element
}

/** Puts the picture of a page in the place of the one before, once it can be seen. */
export function showPicture(element, source) {
  if (!source) return
  const image = make('img', { src: source, alt: '' })
  image.decode().then(
    () => {
      // A small picture would only look blurred if it were made larger.
      image.toggleAttribute('small', image.naturalWidth < 32)
      element.replaceChildren(image)
    },
    () => {},
  )
}

/** The picture of a page, or a globe for one that has none. */
export function badge(source) {
  const element = make('span', { className: 'badge' }, icon('globe'))
  showPicture(element, source)
  return element
}

export const words = (title, note) => make('span', { className: 'words' }, make('strong', {}, title), note ? make('span', { className: 'note' }, note) : null)

/** One thing in a panel: its picture, its name, a word about it, and what can be done. */
export function row(picture, title, note, ...buttons) {
  const all = buttons.filter(Boolean)
  return make('div', { className: 'row' }, picture, words(title, note), ...(all.length > 1 ? [make('span', { className: 'buttons' }, ...all)] : all))
}

/** Two short lists beside each other. Each is [its picture, { title, lines }]. */
export const two = (...lists) =>
  make(
    'div',
    { className: 'two' },
    ...lists.map(([picture, { title, lines }]) => make('section', {}, picture, make('div', {}, make('h2', {}, title), make('ul', {}, ...lines.map(line => make('li', {}, line)))))),
  )
