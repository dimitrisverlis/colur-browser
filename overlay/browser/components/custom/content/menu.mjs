/* The menu behind our name: what opens something new on top, the switches that people use most in the
 * middle, and the ways out at the bottom. */

import { words as arranging } from './arrange-words.mjs'
import { lastClosed, leave, newWindow, privateWindow, reopen } from './commands.mjs'
import { has } from './features.mjs'
import { goHome } from './home.mjs'
import { chosenLines } from './list-choice.mjs'
import { iconTile, make } from './make.mjs'
import { canPeople, openPeople, othersRow, peopleWords } from './people.mjs'
import { canPhone, openPhone, phoneWords } from './phone.mjs'
import { closePopup, togglePopup } from './popup.mjs'
import { arrangeByHand, canArrange } from './setting-arrange.mjs'
import { SETTINGS } from './setting-list.mjs'
import { settingRow } from './setting-rows.mjs'
import { keysOf } from './shown-keys.mjs'
import { brand, text } from './texts.mjs'
import { updateLine } from './updates.mjs'
import { hasVault, openVault } from './vault.mjs'

const tile = (picture, label, press, keys) => make('button', { type: 'button', className: 'tile', title: keys || undefined, on: { click: press } }, iconTile(picture), make('span', {}, label))

const line = (picture, label, press, keys) =>
  make(
    'button',
    { type: 'button', className: 'menu-line', on: { click: press } },
    iconTile(picture),
    make('span', {}, label),
    keys ? make('kbd', {}, keys) : null,
  )

const after = press => () => {
  closePopup()
  press()
}

/** Opens the menu under its button, or closes it. `open` has what the lines of the menu lead to. */
export const toggleMenu = (button, open) =>
  togglePopup(button, {
    id: 'menu',
    label: `${text.menu} ${brand}`,
    fill(signal) {
      // Alt F and then X closes many programs.
      const leaveByKey = event => {
        if (event.code !== 'KeyX' || event.repeat || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return
        event.preventDefault()
        after(leave)()
      }
      window.addEventListener('keydown', leaveByKey, { signal, capture: true })
      const closed = lastClosed()
      const update = updateLine()
      const chosen = lines => chosenLines('menu', lines)[0]
      const rows = chosen(['theme', 'colours', 'textSize', 'easy'].map(id => ({ id }))).map(({ id }) => settingRow(SETTINGS[id], signal, { small: true }))
      const lines = chosen([
        { id: 'home', icon: 'house', words: text.home, press: goHome, keys: keysOf('goHome') },
        closed && { id: 'reopen', icon: 'undo-2', words: `${text.reopen}: ${closed}`, press: () => reopen(), keys: keysOf('key_restoreLastClosedTabOrWindowOrSession') },
        has('phone') && canPhone() && { id: 'phone', icon: 'smartphone', words: phoneWords.title, press: openPhone },
        has('people') && canPeople() && { id: 'people', icon: 'users', words: peopleWords.title, press: openPeople },
        has('passwords') && { id: 'passwords', icon: 'key-round', words: text.passwords, press: () => (hasVault() ? openVault() : open.settings('passwords')) },
        { id: 'addons', icon: 'puzzle', words: text.addons, press: () => open.settings('addons') },
        canArrange() && { id: 'arrange', icon: 'layout-grid', words: arranging.title, press: arrangeByHand },
        { id: 'settings', icon: 'settings', words: text.settings, press: () => open.settings() },
        { id: 'help', icon: 'circle-help', words: text.help, press: () => open.settings('help') },
        { id: 'exit', icon: 'power', words: text.exit, press: leave },
      ])
      return [
        update ? make('div', { className: 'set-panel' }, line(update.picture, update.label, after(update.press))) : null,
        has('people') ? othersRow(after) : null,
        make(
          'div',
          { className: 'tiles' },
          tile('plus', text.newPage, after(open.newPage), keysOf('key_newNavigatorTab')),
          tile('app-window', text.newWindow, after(newWindow), keysOf('key_newNavigator')),
          tile('eye-off', text.privateWindow, after(privateWindow), keysOf('key_privatebrowsing')),
        ),
        rows.length ? make('div', { className: 'set-panel' }, ...rows) : null,
        make('div', { className: 'menu-lines' }, ...lines.map(({ icon: picture, words, press, keys }) => line(picture, words, after(press), keys))),
      ].filter(Boolean)
    },
  })
