/* The menu behind our name: what opens something new on top, the switches that people use most in the
 * middle, and the ways out at the bottom. */

import { words as arranging } from './arrange-words.mjs'
import { lastClosed, leave, newWindow, privateWindow, reopen } from './commands.mjs'
import { goHome } from './home.mjs'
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
      return [
        update ? make('div', { className: 'set-panel' }, line(update.picture, update.label, after(update.press))) : null,
        othersRow(after),
        make(
          'div',
          { className: 'tiles' },
          tile('plus', text.newPage, after(open.newPage), keysOf('key_newNavigatorTab')),
          tile('app-window', text.newWindow, after(newWindow), keysOf('key_newNavigator')),
          tile('eye-off', text.privateWindow, after(privateWindow), keysOf('key_privatebrowsing')),
        ),
        make('div', { className: 'set-panel' }, ...['theme', 'colours', 'textSize', 'easy'].map(id => settingRow(SETTINGS[id], signal, { small: true }))),
        make(
          'div',
          { className: 'menu-lines' },
          line('house', text.home, after(goHome), keysOf('goHome')),
          closed ? line('undo-2', `${text.reopen}: ${closed}`, after(() => reopen()), keysOf('key_restoreLastClosedTabOrWindowOrSession')) : null,
          canPhone() ? line('smartphone', phoneWords.title, after(openPhone)) : null,
          canPeople() ? line('users', peopleWords.title, after(openPeople)) : null,
          line('key-round', text.passwords, after(() => (hasVault() ? openVault() : open.settings('passwords')))),
          line('puzzle', text.addons, after(() => open.settings('addons'))),
          canArrange() ? line('layout-grid', arranging.title, after(arrangeByHand)) : null,
          line('settings', text.settings, after(() => open.settings())),
          line('circle-help', text.help, after(() => open.settings('help'))),
          line('power', text.exit, after(leave)),
        ),
      ].filter(Boolean)
    },
  })
