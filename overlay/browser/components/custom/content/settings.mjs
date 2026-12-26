/* The settings window. It lies over the page, so that every change shows at once behind it. */

import { accountWords, canAccount, openAccount } from './account.mjs'
import { inTheMiddle } from './geometry.mjs'
import { openGuide } from './guide.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { movingWords, openMoving } from './moving.mjs'
import { canPeople, openPeople, peopleWords } from './people.mjs'
import { canPhone, openPhone, phoneWords } from './phone.mjs'
import { canReport, openReport } from './report.mjs'
import { fillAddons } from './setting-addons.mjs'
import { fillFiles, fillPasswords, fillSites } from './setting-lists.mjs'
import { change, recentChanges, SECTIONS, SETTINGS, takeBack } from './setting-list.mjs'
import { about, findSettings, settingRow, watch, words } from './setting-rows.mjs'
import { chooseBrowser, opensLinks } from './system.mjs'
import { brand, text, version } from './texts.mjs'
import { versionHead } from './updates.mjs'
import { openWindow, windowOf } from './windows.mjs'

const LOG = 'custom.settings.changes'

const group = (title, ...rows) =>
  make('section', { className: 'set-group' }, title ? make('h4', {}, title) : null, make('div', { className: 'set-panel' }, ...rows))

/** What is good, what deserves a look, and what was changed lately. */
function overview({ signal }, go) {
  const facts = make('div', { className: 'set-panel' })
  const headline = make('header', { className: 'set-headline' })
  const recent = make('div', { className: 'set-panel' })
  const recentGroup = make('section', { className: 'set-group' }, make('h4', {}, text.changedLately), recent)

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
  watch([LOG], showRecent, signal)
  check()
  showRecent()

  return [
    headline,
    make('section', { className: 'set-group' }, facts),
    group(text.usedMost, settingRow(SETTINGS.colours, signal), settingRow(SETTINGS.textSize, signal)),
    recentGroup,
  ]
}

function fillSettings(win) {
  const pane = make('div', { className: 'set-pane', tabindex: '-1' })
  const search = make('input', { type: 'text', placeholder: text.searchSettings, 'aria-label': text.searchSettings })
  let shown = new AbortController()

  const rowsOf = section =>
    Object.values(SETTINGS)
      .filter(setting => setting.section === section)
      .map(setting => settingRow(setting, shown.signal))

  const contents = {
    overview: () => overview(shown, go),
    passwords: () => [
      group(null, ...rowsOf('passwords'), make('div', { className: 'set-row' }, about('folder-open', movingWords.bringPasswords), wordButton(text.open, openMoving))),
      fillPasswords(shown.signal),
    ],
    sites: () => [group(null, ...rowsOf('sites')), fillSites(shown.signal)],
    downloads: () => [group(null, ...rowsOf('downloads')), fillFiles()],
    addons: first => [fillAddons(shown.signal, first)],
    help: () => [
      versionHead(shown.signal),
      group(
        null,
        canReport() ? make('div', { className: 'set-row' }, about('message-square-warning', text.report.row, text.report.rowHint), wordButton(text.open, () => openReport())) : null,
        ...rowsOf('help'),
        make('div', { className: 'set-row' }, about('folder-open', movingWords.title, movingWords.about), wordButton(text.open, openMoving)),
        canPhone() ? make('div', { className: 'set-row' }, about('smartphone', phoneWords.title, phoneWords.about), wordButton(text.open, openPhone)) : null,
        canPeople() ? make('div', { className: 'set-row' }, about('users', peopleWords.title, peopleWords.about), wordButton(text.open, openPeople)) : null,
        canAccount() ? make('div', { className: 'set-row' }, about('user-round', accountWords.title, accountWords.about), wordButton(text.open, ({ currentTarget }) => openAccount(windowOf(currentTarget)))) : null,
        make('div', { className: 'set-row' }, about('compass', text.guide.title, text.guide.about), wordButton(text.open, openGuide)),
      ),
    ],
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
    search.value = ''
    clear()
    show(section, [
      make('h3', { className: 'set-title', hidden: section === 'overview' }, words.sections[section]),
      ...(contents[section]?.(first) ?? [group(null, ...rowsOf(section))]),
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
    const found = findSettings(wanted)
    const groups = SECTIONS.map(({ id }) => [id, found.filter(({ section }) => section === id)]).filter(([, rows]) => rows.length)
    show(
      null,
      found.length
        ? groups.map(([id, rows]) => group(words.sections[id], ...rows.map(setting => settingRow(setting, shown.signal))))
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
      ...SECTIONS.map(({ id, icon: picture }) =>
        make(
          'button',
          { type: 'button', role: 'tab', title: words.sections[id], dataset: { section: id }, on: { click: () => go(id) } },
          iconTile(picture),
          make('span', {}, words.sections[id]),
        ),
      ),
    ),
  )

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
  size: { width: 960, height: 660 },
  place: inTheMiddle,
  fill: fillSettings,
}

/** Opens the settings, at a section or at one setting when it is named. */
export function openSettings(place, first) {
  const win = openWindow(settings)
  if (place) win.go(place, first)
}
