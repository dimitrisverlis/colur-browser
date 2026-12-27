/* Whoever types into a window of ours keeps the keyboard. A page can bring up a message, a question for a name, another page or a small window of its
 * own at any moment, and each of these takes the keyboard. The rest of a main password would go there, letter by letter. So only a hand takes it away
 * from a field of ours, and whatever comes by itself waits behind. */

const FIELDS = '.glass-window :is(input, textarea)'

/** So long after a press or one of the keys for going elsewhere it is that hand which has moved the keyboard. A whole window takes longer to come. */
const SOON = 300
const LATER = 1500
const LEADS = ['Tab', 'Enter', 'Escape']

let last = -Infinity
const isByHand = within => performance.now() - last < within

const isOurs = part => Boolean(part?.matches?.(FIELDS)) && part.checkVisibility()

/** Windows of the browser that have come without a hand. */
const uncalled = new WeakSet()

/** A page, or a message of one. */
const isPage = part => part?.localName === 'browser'

export function buildTyping() {
  const note = () => (last = performance.now())
  const how = { capture: true }
  window.addEventListener('pointerdown', note, how)
  window.addEventListener('keydown', ({ key, ctrlKey, altKey, metaKey }) => (LEADS.includes(key) || /^F\d/.test(key) || ctrlKey || altKey || metaKey ? note() : null), how)

  document.addEventListener(
    'blur',
    ({ target, relatedTarget: next }) => {
      if (!isOurs(target) || isByHand(SOON)) return
      // Whoever takes it back at this very moment keeps it, and no letter goes anywhere else. Before another page comes nobody has it for a moment.
      if (isPage(next) || (!next && Services.focus.activeWindow === window)) target.focus()
      // Some do it in more than one step, and then it is known only afterwards who has it.
      setTimeout(() => isOurs(target) && isPage(document.activeElement) && target.focus())
    },
    how,
  )
  window.addEventListener(
    'deactivate',
    () => {
      const field = document.activeElement
      if (!isOurs(field)) return
      setTimeout(() => {
        if (!uncalled.has(Services.focus.activeWindow) || !isOurs(field)) return
        window.focus()
        field.focus()
      })
    },
    how,
  )
  const hear = (opened, topic) => (topic === 'domwindowopened' && !isByHand(LATER) ? uncalled.add(opened) : null)
  Services.ww.registerNotification(hear)
  window.addEventListener('unload', () => Services.ww.unregisterNotification(hear))
}
