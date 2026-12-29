/* The keys are those of Chrome, because most people know them. Where Firefox does the same thing with another key, that was changed in
 * the engine. The ones here do what Firefox has no key for, or uses for something else. They stand in the window as `chromeKeyset`
 * (patches/keys.patch), so nobody gives them to an extension by mistake (setting-keys.mjs), and lead.mjs hears of them by their names. */

import { openBox } from './box.mjs'
import { has } from './features.mjs'
import { topmost } from './floating.mjs'
import { setShape, shapeOf } from './pages.mjs'
import { canPeople, openPeople } from './people.mjs'
import { pressMenu } from './rail.mjs'
import { canReport, openReport } from './report.mjs'
import { canArrange } from './setting-arrange.mjs'
import { change, SETTINGS, settingWords } from './setting-list.mjs'
import { openSettings } from './settings.mjs'
import { say } from './toast.mjs'

const isSeen = one => one.checkVisibility({ visibilityProperty: true })

/** The first button of the bar that can be pressed. From there the arrows and Tab go on. Without a bar it is the first one of all edges. */
function goToBar() {
  const buttons = ['#nav-bar', '[data-edge]'].flatMap(place => [...document.querySelectorAll(`${place} :is(toolbarbutton, button):not([disabled], [disabled="true"])`)])
  const first = buttons.find(isSeen)
  first?.setAttribute('tabindex', '-1')
  first?.focus({ focusVisible: true })
}

/** What may wait for an answer: a question, a card, a message, the card for a new version. Without any of them it is the window of ours
 * on top. */
const WAITING = ['#notification-popup popupnotification', 'notification-message', '#toast', '#update']

function goToWaiting() {
  const buttons = WAITING.flatMap(place => [...document.querySelectorAll(`${place} button:not([disabled])`)])
  const first = buttons.find(isSeen)
  if (first) first.focus({ focusVisible: true })
  else topmost()?.takeKeyboard()
}

/** The page stands in the left half, beside the one that was used before. With the same key it has the whole space again. */
function toggleBeside() {
  const { selectedTab: tab } = gBrowser
  setShape(tab, shapeOf(tab) === 'full' ? 'left' : 'full')
}

/** Everything around the page goes, or comes back. Whoever has pressed this by mistake hears where it is. */
async function toggleOnly() {
  const { onlyPage } = SETTINGS
  const isOn = !onlyPage.read()
  await change(onlyPage, isOn)
  if (isOn) say(settingWords.onlyPage.hint, { picture: 'maximize', undo: () => change(onlyPage, false) })
}

const BY_SYSTEM = 'print.prefer_system_dialog'

/** Prints with the window of the system, without ours before it. The engine looks at this setting only in the moment when it begins. */
function printBySystem() {
  if (document.getElementById('cmd_print').getAttribute('disabled') === 'true') return
  const { prefs } = Services
  prefs.setBoolPref(BY_SYSTEM, true)
  try {
    PrintUtils.startPrintWindow(gBrowser.selectedBrowser.browsingContext)
  } finally {
    prefs.clearUserPref(BY_SYSTEM)
  }
}

export const chromeKeys = {
  key_menu: pressMenu,
  key_menu2: pressMenu,
  key_help: () => openSettings('help'),
  key_people: () => has('people') && canPeople() && openPeople(),
  // It begins with the pages that are open, and finds them by a part of their name.
  key_openPages: () => openBox(),
  key_printBySystem: printBySystem,
  key_beside: () => has('windows') && toggleBeside(),
  key_bar: goToBar,
  key_waiting: goToWaiting,
  key_report: () => canReport() && openReport(),
  key_page: () => gBrowser.selectedBrowser.focus(),
  key_only: () => canArrange() && toggleOnly(),
}
