/* What the browser can do besides showing pages. The menu shows a few of these, and the box finds all
 * of them by their name or by other words for them. */

import { accountWords, canAccount, openAccount } from './account.mjs'
import { words as arranging } from './arrange-words.mjs'
import { bridgeWords, canBridge, openBridge } from './bridge.mjs'
import { has } from './features.mjs'
import { openGuide } from './guide.mjs'
import { goHome } from './home.mjs'
import { movingWords, openMoving } from './moving.mjs'
import { PAGE_WORK } from './page-work.mjs'
import { setShape, shapeOf } from './pages.mjs'
import { canPeople, openPeople, peopleWords } from './people.mjs'
import { canPhone, openPhone, phoneWords } from './phone.mjs'
import { canReport, openReport } from './report.mjs'
import { arrangeByHand, canArrange, canArrangeHome, keptOnes, NAMED } from './setting-arrange.mjs'
import { change, SETTINGS } from './setting-list.mjs'
import { SHAPES } from './shapes.mjs'
import { text } from './texts.mjs'
import { hasVault, openVault } from './vault.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  SessionStore: 'resource:///modules/sessionstore/SessionStore.sys.mjs',
})

export const newWindow = () => OpenBrowserWindow()
export const privateWindow = () => OpenBrowserWindow({ private: true })
export const leave = () => goQuitApplication(new CustomEvent('command'))

/** Opens the page again that was closed last. */
export const reopen = () => lazy.SessionStore.undoCloseTab(window, 0)

/** Opens everything again that was closed in one go at this time. The store writes each page down a moment after it has
 * closed, and until then older ones stand in their place. */
export async function reopenFrom(time, count) {
  const { SessionStore: store } = lazy
  const areThere = least => store.getClosedTabDataForWindow(window)[0]?.closedAt >= time && store.getLastClosedTabCount(window) >= least
  for (let tries = 0; tries < 60 && !areThere(count); tries++) await new Promise(resolve => setTimeout(resolve, 50))
  if (areThere(1)) SessionWindowUI.undoCloseTab(window)
}

/** The name of the page that was closed last. */
export const lastClosed = () => lazy.SessionStore.getClosedTabDataForWindow(window)[0]?.title

/** All of them, also those of a feature that is off (`of`). */
export function everyCommand({ windows, openWindow, openSettings }) {
  const named = (id, icon, title, press, can, of) => ({ id, of, icon, title, words: text.commandWords[id], press, can })
  return [
    ...PAGE_WORK.map(({ id, of, icon, can, press }) => ({ id, of, icon, title: text.work[id], words: text.workWords[id], note: text.here, can, press })),
    ...SHAPES.map(({ id, icon }) => ({
      of: 'windows',
      icon,
      title: text.shapes[id],
      words: text.shapeWords[id],
      note: text.here,
      can: () => shapeOf(gBrowser.selectedTab) !== id,
      press: () => setShape(gBrowser.selectedTab, id),
    })),
    ...windows.map(options => named(options.id, options.icon, options.title, () => openWindow(options))),
    { id: 'arrange', icon: 'layout-grid', title: arranging.title, words: arranging.words, can: canArrange, press: arrangeByHand },
    // The drawer has it anyway, so it needs no name under which it could stand there.
    { icon: 'layout-grid', title: arranging.openHome, words: arranging.words, can: canArrangeHome, press: () => arrangeByHand('home') },
    ...keptOnes().map(({ name }) => ({ icon: 'layout-grid', title: `${arranging.title}: ${name}`, can: canArrange, press: () => change(SETTINGS.arrangement, NAMED + name) })),
    named('home', 'house', text.home, goHome),
    named('passwords', 'key-round', text.passwords, () => (hasVault() ? openVault() : openSettings('passwords')), undefined, 'passwords'),
    named('addons', 'puzzle', text.addons, () => openSettings('addons')),
    named('newWindow', 'app-window', text.newWindow, newWindow),
    named('privateWindow', 'eye-off', text.privateWindow, privateWindow),
    named('reopen', 'undo-2', text.reopen, () => reopen(), lastClosed),
    // The page of the engine that says of each page and extension how much of the memory and of the processor it takes. Shift and Esc open it too.
    named('weight', 'gauge', text.weight, () => switchToTabHavingURI('about:processes', true)),
    named('moving', 'folder-open', movingWords.title, openMoving),
    named('phone', 'smartphone', phoneWords.title, openPhone, canPhone, 'phone'),
    named('people', 'users', peopleWords.title, openPeople, canPeople, 'people'),
    named('account', 'user-round', accountWords.title, openAccount, canAccount, 'account'),
    named('bridge', 'star', bridgeWords.title, openBridge, canBridge, 'bridge'),
    named('guide', 'compass', text.guide.title, openGuide),
    named('report', 'message-square-warning', text.report.title, () => openReport(), canReport),
    named('exit', 'power', text.exit, leave),
  ]
}

export const commandsFor = open => everyCommand(open).filter(({ of }) => has(of))
