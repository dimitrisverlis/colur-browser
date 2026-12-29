/* The keys that press what an extension can do, each with a way to choose others. */

import { allAddons } from './addons.mjs'
import { make, pictureButton } from './make.mjs'
import { about } from './setting-rows.mjs'
import { isMac, keysHere } from './shown-keys.mjs'
import { text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  ExtensionShortcutKeyMap: 'resource://gre/modules/ExtensionShortcuts.sys.mjs',
  ShortcutUtils: 'resource://gre/modules/ShortcutUtils.sys.mjs',
})

const { keys: words } = text.addon

/** What the engine does by itself for every extension that wants a key for it. */
const KNOWN = { _execute_action: words.main, _execute_browser_action: words.main, _execute_page_action: words.main, _execute_sidebar_action: text.addon.panel }

/** Keys of ours that the engine does not know (box.mjs, rail.mjs). */
const OURS = ['F6', 'F10']

/** What was pressed, as the engine writes it: "Ctrl+Shift+Y", or "Command+Shift+Y". The same with Greek letters on the keyboard. */
export function written(event) {
  const letter = String.fromCharCode(event.keyCode)
  const key = /[A-Z\d]/.test(letter) ? letter : event.code.replace(/^(Digit|Numpad|Arrow)/, '')
  return [event.metaKey && 'Command', event.ctrlKey && (isMac ? 'MacCtrl' : 'Ctrl'), event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+')
}

/** The name of an extension that has these keys, if there is one. */
export async function addonWith(keys) {
  const map = new lazy.ExtensionShortcutKeyMap()
  await map.buildForAddonIds((await allAddons()).map(({ id }) => id))
  return map.has(keys) ? map.getFirstAddonName(keys) : null
}

/** Why these keys cannot be had, or nothing. */
async function problemWith(keys, event) {
  const { ShortcutUtils } = lazy
  if (ShortcutUtils.getSystemActionForEvent(event) || OURS.includes(keys)) return words.browser
  if (ShortcutUtils.validate(keys) !== ShortcutUtils.IS_VALID) return words.unfit
  if (ShortcutUtils.isSystem(window, keys)) return words.browser
  const addon = await addonWith(keys)
  return addon ? words.taken(addon) : null
}

function keyRow(shortcuts, { name, description, shortcut }) {
  let now = shortcut
  const parts = about('keyboard', description || KNOWN[name] || name, ' ')
  const note = parts.querySelector('.set-hint')
  note.setAttribute('role', 'status')

  const show = () => {
    field.textContent = now ? keysHere(now.replaceAll('+', ' ')) : words.none
    field.removeAttribute('listening')
    remove.disabled = !now
  }
  const save = async keys => {
    await shortcuts.updateCommand({ name, shortcut: keys })
    now = keys
    note.textContent = ''
    show()
  }
  const field = make('button', {
    type: 'button',
    className: 'glass-button set-keys',
    on: {
      click() {
        field.toggleAttribute('listening', true)
        field.textContent = words.press
      },
      blur: show,
      async keydown(event) {
        if (!field.hasAttribute('listening') || event.key === 'Tab') return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape') return show()
        // Only the first half has been pressed so far.
        if (['Control', 'Alt', 'Shift', 'AltGraph', 'Meta'].includes(event.key)) return undefined
        const keys = written(event)
        if (keys === now) return show()
        const problem = await problemWith(keys, event)
        if (!problem) return save(keys)
        note.textContent = problem
        return undefined
      },
    },
  })
  const remove = pictureButton('x', words.remove, () => save(''))
  show()
  return make('div', { className: 'set-row' }, parts, make('span', { className: 'set-actions' }, field, remove))
}

/** One row for each thing that this extension has a key for, or could have. */
export async function keyRows({ id }) {
  const { shortcuts } = WebExtensionPolicy.getByID(id)?.extension ?? {}
  const all = (await shortcuts?.allCommands()) ?? []
  return all.map(command => keyRow(shortcuts, command))
}
