/* The keys as they stand beside what they do: «Ctrl Shift N». Somebody can have chosen others (setting-shortcuts.mjs), so nobody writes them
 * down anywhere else. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { ShortcutUtils: 'resource://gre/modules/ShortcutUtils.sys.mjs' })

/** Whoever shows some hears here that they have changed. */
export const KEYS_CHANGED = 'custom-keys-changed'

/** "Ctrl+Shift+N" as somebody reads it. The plus between two keys goes, and the one that is a key itself stays. */
export const inWords = keys => keys.replace(/\+(?=.)/g, ' ')

/** The keys of the engine's own key with this name, or nothing. */
export function keysOf(id) {
  const key = document.getElementById(id)
  if (!key?.getAttribute('key') && !key?.getAttribute('keycode')) return ''
  return inWords(lazy.ShortcutUtils.prettifyShortcut(key))
}
