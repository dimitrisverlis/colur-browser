/* The settings window. It lies over the page, so that every change shows at once behind it. */

import { accountWords, canAccount, openAccount } from './account.mjs'
import { FEATURES, has, prefOf } from './features.mjs'
import { inTheMiddle } from './geometry.mjs'
import { openGuide } from './guide.mjs'
import { icon, iconTile, make, pictureButton, wordButton } from './make.mjs'
import { movingWords, openMoving } from './moving.mjs'
import { canPeople, openPeople, peopleWords } from './people.mjs'
import { canPhone, openPhone, phoneWords } from './phone.mjs'
import { canReport, openReport } from './report.mjs'
import { fillAddons } from './setting-addons.mjs'
import { fillFiles } from './setting-files.mjs'
import { fillPasswords, fillSites } from './setting-lists.mjs'
import { fillEngines } from './setting-engines.mjs'
import { change, changedSettings, isHere, putBack, recentChanges, SECTIONS, SETTINGS, takeBack } from './setting-list.mjs'
import { about, findSettings, fits, settingRow, watch, words } from './setting-rows.mjs'
import { fillMenus } from './setting-menus.mjs'
import { fillShortcuts } from './setting-shortcuts.mjs'
import { chooseBrowser, opensLinks } from './system.mjs'
import { brand, text, version } from './texts.mjs'
import { versionHead } from './updates.mjs'
import { hasVault, isVaultMissing, isVaultOn, openVault } from './vault.mjs'
import { words as vaultWords } from './vault-words.mjs'
import { openWindow, windowOf } from './windows.mjs'

const LOG = 'custom.settings.changes'

const group = (title, ...rows) =>
  make('section', { className: 'set-group' }, title ? make('h4', {}, title) : null, make('div', { className: 'set-panel' }, ...rows))

/** So many stand in a list at first. */
const FEW = 5

/** What has a window of its own, or a whole section, stands in the settings as one line, and the search finds it too. */
const DOORS = [
  { section: 'help', icon: 'message-square-warning', title: text.report.row, hint: text.report.rowHint, words: text.commandWords.report, isHere: canReport, open: () => openReport() },
  { section: 'help', icon: 'folder-open', title: movingWords.title, hint: movingWords.about, words: text.commandWords.moving, open: () => openMoving() },
  { section: 'help', icon: 'smartphone', title: phoneWords.title, hint: phoneWords.about, words: text.commandWords.phone, of: 'phone', isHere: canPhone, open: () => openPhone() },
  { section: 'help', icon: 'users', title: peopleWords.title, hint: peopleWords.about, words: text.commandWords.people, of: 'people', isHere: canPeople, open: () => openPeople() },
  { section: 'help', icon: 'user-round', title: accountWords.title, hint: accountWords.about, words: text.commandWords.account, of: 'account', isHere: canAccount, open: ({ currentTarget }) => openAccount(windowOf(currentTarget)) },
  { section: 'help', icon: 'compass', title: text.guide.title, hint: text.guide.about, words: text.commandWords.guide, open: () => openGuide() },
  // These have no settings of their own that the search could find.
  ...SECTIONS.filter(({ id }) => ['keys', 'addons'].includes(id)).map(({ id, icon: picture }) => ({ section: id, icon: picture, title: words.sections[id], words: text.commandWords[id] })),
].filter(({ isHere: isThere = () => true }) => isThere())
/** Those of a feature that is off are not among them. */
const doorsNow = () => DOORS.filter(({ of }) => has(of))

const doorRow = ({ icon: picture, title, hint, open }) => make('div', { className: 'set-row' }, about(picture, title, hint), wordButton(text.open, open, { 'aria-label': `${text.open}: ${title}` }))

/** One line that opens the rest. */
const rarerButton = (label, press, properties) => make('button', { type: 'button', className: 'set-rarer', on: { click: press }, ...properties }, icon('chevron-down'), label)

/** What is good, what deserves a look, and what was changed lately. */
function overview({ signal }, go) {
  const facts = make('div', { className: 'set-panel' })
  const headline = make('header', { className: 'set-headline' })
  const recent = make('div', { className: 'set-panel' })
  const recentGroup = make('section', { className: 'set-group' }, make('h4', {}, text.changedLately), recent)
  const changed = make('div', { className: 'set-panel' })
  const changedGroup = make('section', { className: 'set-group', hidden: true }, make('h4', {}, text.changedAll), changed)
  let isWhole = false

  const fact = ({ good, words: sentence, label, press }) =>
    make(
      'div',
      { className: 'set-row', dataset: { good } },
      about(good ? 'circle-check' : 'circle-alert', sentence),
      press ? wordButton(label, press, { className: good ? 'glass-button' : 'glass-button primary' }) : null,
    )

  const check = async () => {
    const [adverts, links] = await Promise.all([SETTINGS.adverts.read(), opensLinks()])
    const list = [
      { good: true, words: SETTINGS.tracking.read() === 'strict' ? text.trackingStrong : text.trackingOn, label: text.change, press: () => go('safety') },
      adverts
        ? { good: true, words: text.advertsOff, label: text.change, press: () => go('safety') }
        : {
            good: false,
            words: text.advertsOn,
            label: text.blockAdverts,
            async press(event) {
              event.target.disabled = true
              event.target.textContent = text.wait
              await change(SETTINGS.adverts, true).catch(SETTINGS.adverts.failed)
              check()
            },
          },
    ]
    if (links === 'yes') list.push({ good: true, words: text.isDefault })
    if (links === 'no') list.push({ good: false, words: text.isNotDefault, label: text.makeDefault, press: chooseBrowser })
    const open = list.filter(({ good }) => !good).length
    headline.replaceChildren(
      make('span', { className: 'set-badge', dataset: { good: !open } }, icon(open ? 'circle-alert' : 'circle-check')),
      make('div', {}, make('h3', {}, open ? text.lookAt[open - 1] : text.allGood), make('p', {}, `${brand} ${version}  ·  ${text.engine} ${Services.appinfo.version}`)),
    )
    facts.replaceChildren(...list.map(fact))
  }

  const showRecent = () => {
    const changes = recentChanges()
    recentGroup.hidden = !changes.length
    recent.replaceChildren(
      ...changes.slice(0, 5).map(({ id }) =>
        make('div', { className: 'set-row' }, about(SETTINGS[id].icon, words[id].title), wordButton(text.undo, () => takeBack(id))),
      ),
    )
  }
  /** Also what was changed long ago. */
  const showChanged = async () => {
    const all = await changedSettings()
    if (signal.aborted) return
    changedGroup.hidden = !all.length
    const some = isWhole ? all : all.slice(0, FEW)
    changed.replaceChildren(
      ...some.map(setting =>
        make('div', { className: 'set-row' }, about(setting.icon, words[setting.id].title, words.sections[setting.section]), make('span', { className: 'set-actions' }, wordButton(text.asAtFirst, () => putBack(setting), { 'aria-label': `${text.asAtFirst}: ${words[setting.id].title}` }), pictureButton('chevron-right', `${text.open}: ${words[setting.id].title}`, () => go(setting.id)))),
      ),
      ...(all.length > some.length ? [rarerButton(text.changedMany(all.length), () => showChanged((isWhole = true)))] : []),
    )
  }
  watch([LOG], showRecent, signal)
  watch([LOG], showChanged, signal)
  check()
  showRecent()
  // It asks every setting, and some of them ask Windows. The window need not wait for that.
  requestIdleCallback(() => signal.aborted || showChanged().catch(console.error), { timeout: 600 })

  return [
    headline,
    make('section', { className: 'set-group' }, facts),
    group(text.usedMost, settingRow(SETTINGS.colours, signal), settingRow(SETTINGS.textSize, signal)),
    recentGroup,
    changedGroup,
  ]
}

function fillSettings(win) {
  const pane = make('div', { className: 'set-pane', tabindex: '-1' })
  const search = make('input', { type: 'text', placeholder: text.searchSettings, 'aria-label': text.searchSettings })
  let shown = new AbortController()

  /** The sections in which the rarer settings stand open, as long as this window is there. */
  const opened = new Set()

  /** The settings of a section. Those that few people need wait behind one line. `others` stand among the usual ones. */
  function rowsOf(section, ...others) {
    const { usual = [], rare = [] } = Object.groupBy(Object.values(SETTINGS).filter(setting => setting.section === section && isHere(setting)), ({ isRare }) => (isRare ? 'rare' : 'usual'))
    const row = setting => settingRow(setting, shown.signal)
    const parts = [group(null, ...usual.map(row), ...others.filter(Boolean))]
    if (!rare.length) return parts
    const rest = group(null, ...rare.map(row))
    const button = rarerButton(text.rarer, () => open(rest.hidden), { 'aria-expanded': 'false' })
    const open = isOpen => {
      opened[isOpen ? 'add' : 'delete'](section)
      rest.hidden = !isOpen
      button.ariaExpanded = String(isOpen)
    }
    open(opened.has(section))
    return [...parts, button, rest]
  }

  const contents = {
    overview: () => overview(shown, go),
    start: () => [...rowsOf('start'), fillEngines(shown.signal)],
    keys: () => [fillShortcuts(shown.signal)],
    passwords: () => [
      hasVault() ? group(null, doorRow({ icon: 'key-round', title: vaultWords.title, hint: vaultWords.settings.open, open: openVault })) : '',
      ...rowsOf('passwords', make('div', { className: 'set-row' }, about('folder-open', movingWords.bringPasswords), wordButton(text.open, openMoving))),
      ...(isVaultOn() || isVaultMissing() ? [] : [fillPasswords(shown.signal)]),
    ],
    sites: () => [...rowsOf('sites'), fillSites(shown.signal)],
    downloads: () => [...rowsOf('downloads'), fillFiles()],
    addons: first => [fillAddons(shown.signal, first)],
    help: () => [versionHead(shown.signal), ...rowsOf('help', ...doorsNow().filter(({ section }) => section === 'help').map(doorRow))],
    has: () => [...rowsOf('has'), fillMenus(shown.signal)],
  }

  /** What was there before stops following its settings. */
  const clear = () => {
    shown.abort()
    shown = new AbortController()
  }

  function show(section, parts) {
    pane.replaceChildren(...parts)
    pane.scrollTop = 0
    for (const button of nav.querySelectorAll('[role="tab"]')) button.ariaSelected = String(button.dataset.section === section)
  }

  /** Goes to a section, or to one setting inside it and points at it. `first` is what comes first in a list. */
  function go(id, first) {
    const setting = SETTINGS[id]
    const section = setting?.section ?? id
    if (setting?.isRare) opened.add(section)
    search.value = ''
    clear()
    show(section, [
      make('h3', { className: 'set-title', hidden: section === 'overview' }, words.sections[section]),
      ...(contents[section]?.(first) ?? rowsOf(section)),
    ])
    if (!setting) return
    const row = pane.querySelector(`[data-setting="${id}"]`)
    row?.scrollIntoView({ block: 'center' })
    row?.setAttribute('found', '')
  }

  function find() {
    const wanted = search.value.trim()
    if (!wanted) {
      go('overview')
      return
    }
    clear()
    const settings = findSettings(wanted)
    const doors = doorsNow().filter(door => fits(wanted, door.section, door))
    const rowsIn = id => [...settings.filter(({ section }) => section === id).map(setting => settingRow(setting, shown.signal)), ...doors.filter(({ section }) => section === id).map(door => doorRow({ open: () => go(id), ...door }))]
    const groups = SECTIONS.map(({ id }) => [words.sections[id], rowsIn(id)]).filter(([, rows]) => rows.length)
    show(
      null,
      groups.length
        ? groups.map(([title, rows]) => group(title, ...rows))
        : [make('div', { className: 'glass-empty' }, icon('search'), make('strong', {}, text.nothingFound), make('p', {}, text.nothingFoundHint))],
    )
  }
  search.addEventListener('input', find)

  const nav = make(
    'nav',
    { className: 'set-nav' },
    make('label', { className: 'glass-search' }, icon('search'), search),
    make(
      'div',
      { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': text.settings },
      ...SECTIONS.map(({ id, icon: picture, of }) =>
        make(
          'button',
          { type: 'button', role: 'tab', title: words.sections[id], dataset: { section: id, of: of ?? '' }, on: { click: () => go(id) } },
          iconTile(picture),
          make('span', {}, words.sections[id]),
        ),
      ),
    ),
  )

  // The section of a feature that is off is not there, and comes back with it.
  const showSections = () => {
    for (const tab of nav.querySelectorAll('[role="tab"]')) tab.hidden = !has(tab.dataset.of)
  }
  watch(Object.keys(FEATURES).map(prefOf), showSections, win.closed.signal)
  showSections()

  win.body.classList.add('set-body')
  win.body.append(nav, pane)
  win.go = go
  win.closed.signal.addEventListener('abort', () => shown.abort())
  go('overview')
}

export const settings = {
  id: 'settings',
  title: text.settings,
  icon: 'settings',
  // So high that every section is in sight.
  size: { width: 960, height: 698 },
  place: inTheMiddle,
  fill: fillSettings,
}

/** Opens the settings, at a section or at one setting when it is named. */
export function openSettings(place, first) {
  const win = openWindow(settings)
  if (place) win.go(place, first)
}
