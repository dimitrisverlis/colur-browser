/* A picture of the article as large as the page allows, for whoever wants to see more of it. */

import { text } from './reading-make.sys.mjs'

const FILE = /\.(?:jpe?g|png|webp|avif|gif|svg)$/i

/** In an encyclopedia every picture is a link to a page about its file. Whoever presses it wants to see the picture. */
const leadsToPicture = link => FILE.test(URL.parse(link.href)?.pathname ?? '')

export function enlargePictures(content, { make, button }) {
  const image = make('img', { alt: '' })
  const words = make('figcaption')
  // A press anywhere closes it. The button says so, and has the keyboard meanwhile.
  const card = make('figure', { className: 'large', popover: 'auto', 'aria-label': text.larger }, button('x', text.close, () => {}, { autofocus: true }), image, words)
  content.ownerDocument.body.append(card)
  card.addEventListener('click', () => card.hidePopover())

  const show = picture => {
    image.src = picture.currentSrc || picture.src
    image.alt = picture.alt
    words.textContent = picture.closest('figure')?.querySelector('figcaption')?.textContent.trim() ?? ''
    words.hidden = !words.textContent
    card.showPopover()
  }
  /** The picture that was pressed, unless it leads somewhere else. */
  const pressed = ({ target }) => {
    const link = target.closest('a')
    if (link && !leadsToPicture(link)) return null
    return (link ?? target).matches('.picture') ? target : link?.querySelector('.picture')
  }
  content.addEventListener('click', event => {
    const picture = !event.button && !event.ctrlKey && !event.metaKey && !event.shiftKey && pressed(event)
    if (!picture) return
    event.preventDefault()
    show(picture)
  })
  content.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || !event.target.matches('.picture')) return
    event.preventDefault()
    show(event.target)
  })
  /** The keyboard can stop at a picture that is not a link. */
  return picture => {
    const link = picture.closest('a')
    if (link && !leadsToPicture(link)) return
    picture.classList.add('grows')
    if (link) return
    picture.tabIndex = 0
    picture.role = 'button'
    picture.ariaLabel = `${text.larger}: ${picture.alt}`
  }
}
