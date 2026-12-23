/* A part of a page that stopped. Its page may not run anything itself, so its words, its colours and its button come
 * from here. */

const WORDS = {
  el: {
    stopped: 'Αυτό το κομμάτι σταμάτησε',
    rest: 'Η υπόλοιπη σελίδα δουλεύει κανονικά.',
    again: 'Δοκιμή ξανά',
  },
  en: {
    stopped: 'This part stopped',
    rest: 'The rest of the page works as before.',
    again: 'Try again',
  },
}

const language = Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en'

/** Whether the page around it is dark at this place. The part has to fit in there, not to the rest of the browser. */
function isOnDark(frame) {
  for (let element = frame; element; element = element.parentElement) {
    const { r, g, b, a } = InspectorUtils.colorToRGBA(element.documentGlobal.getComputedStyle(element).backgroundColor)
    if (a > 0.5) return (r * 0.299 + g * 0.587 + b * 0.114) / 255 < 0.5
  }
  return frame.documentGlobal.getComputedStyle(frame).colorScheme.startsWith('dark')
}

export class CustomCrashedPartChild extends JSWindowActorChild {
  handleEvent({ type, target }) {
    if (type === 'DOMContentLoaded') this.#speak()
    else if (target.closest('button')) this.#tryAgain()
  }

  #speak() {
    const { document } = this
    const root = document.documentElement
    const words = WORDS[language]
    root.lang = language
    root.title = words.stopped
    for (const element of document.querySelectorAll('[data-word]')) element.textContent = words[element.dataset.word]
    const button = document.querySelector('button')
    button.ariaLabel = words.again
    const frame = this.browsingContext.embedderElement
    // A few parts are filled by the page around them and have nothing of their own to load.
    button.hidden = !frame?.hasAttribute('src') && !frame?.hasAttribute('srcdoc')
    root.toggleAttribute('dark', Boolean(frame) && isOnDark(frame))
  }

  /** Only this part is loaded again. Whatever was typed around it stays. */
  #tryAgain() {
    const frame = this.browsingContext.embedderElement
    if (frame.hasAttribute('srcdoc')) frame.srcdoc = frame.getAttribute('srcdoc')
    else frame.src = frame.getAttribute('src')
  }
}
