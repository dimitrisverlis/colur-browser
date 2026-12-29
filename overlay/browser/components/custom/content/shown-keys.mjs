/* The keys as they stand beside what they do: «Ctrl Shift N». Somebody can have chosen others (setting-shortcuts.mjs), so nobody writes them
 * down anywhere else. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { ShortcutUtils: 'resource://gre/modules/ShortcutUtils.sys.mjs' })

/** Whoever shows some hears here that they have changed. */
export const KEYS_CHANGED = 'custom-keys-changed'

/** A Mac has the command key for what Ctrl does elsewhere, and signs for these keys, without room between them. */
export const isMac = Services.appinfo.OS === 'Darwin'
const SIGNS = { Command: '⌘', MacCtrl: '⌃', Ctrl: '⌘', Alt: '⌥', Shift: '⇧' }
/** «Ctrl Shift N», as it stands on the keyboard here. */
export const keysHere = keys => (isMac ? keys.split(' ').map(one => SIGNS[one] ?? one).join('') : keys)

/** Whether this key deletes something. The one that says so on a Mac is what is called Backspace elsewhere. */
export const isDelete = ({ key }) => key === 'Delete' || (isMac && key === 'Backspace')

/** "Ctrl+Shift+N" as somebody reads it. The plus between two keys goes, and the one that is a key itself stays. */
export const inWords = keys => keys.replace(/\+(?=.)/g, ' ')

/** The keys of the engine's own key with this name, or nothing. */
export function keysOf(id) {
  const key = document.getElementById(id)
  if (!key?.getAttribute('key') && !key?.getAttribute('keycode')) return ''
  return inWords(lazy.ShortcutUtils.prettifyShortcut(key))
}
