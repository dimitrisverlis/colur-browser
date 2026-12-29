/* The window with everything that somebody keeps in the locked file: passwords for pages and programs, cards, addresses and notes. On the left what kind,
 * in the middle the list, and beside it one thing with all that belongs to it. Whatever is secret is fetched only when somebody wants to see
 * it, and what is copied never comes here at all. */

import { inTheMiddle } from './geometry.mjs'
import { icon, iconTile, make, pictureButton, siteOf, wordButton } from './make.mjs'
import { sureButton } from './setting-rows.mjs'
import { openUnder, part } from './list.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { countryName } from './vault-countries.mjs'
import { fillEdit } from './vault-edit.mjs'
import { askToOpen, openBegin } from './vault-open.mjs'
import { placeBar, sayRenewed, sayTrouble, sayTwins } from './vault-place.mjs'
import { why, words } from './vault-words.mjs'
import { hearLate, isUsedLast, openWindow } from './windows.mjs'
import { matches } from './words.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  BIN: 'resource://custom/vault-logins.sys.mjs',
  howItGoes: 'resource://custom/vault-logins.sys.mjs',
  originOf: 'resource://custom/vault-logins.sys.mjs',
  changePage: 'resource://custom/vault-watch.sys.mjs',
  keepQuiet: 'resource://custom/vault-watch.sys.mjs',
  waiting: 'resource://custom/vault-move.sys.mjs',
  watchOver: 'resource://custom/vault-watch.sys.mjs',
})

const GROUPS = { all: 'layout-grid', star: 'star', login: 'globe', card: 'credit-card', address: 'map-pin', note: 'file-text', ssh: 'file-lock', watch: 'triangle-alert', gone: 'trash-2' }
const KINDS = { login: 'key-round', card: 'credit-card', address: 'map-pin', note: 'file-text', ssh: 'file-lock' }
const day = new Intl.DateTimeFormat(language, { dateStyle: 'long' })

const showSettings = async () => (await import('./settings.mjs')).openSettings('passwords')

/** What was not kept, because nobody has opened the file, as long as the message about it stands there. */
const unkept = new Set()

/** The engine says that a password was saved before it is true. Somebody hears it when it is, and otherwise that it was not, with a way to try it once
 * more. Has to be called at once, before the engine goes on. */
export async function sayWhenKept(sentence) {
  const { isKept, whose, again } = await lazy.howItGoes()
  const one = { again, sentence: await sentence }
  if (isKept) return sayKept(one.sentence, whose)
  unkept.add(one)
  return sayUnkept()
}

/** The page did not say for which name it is, and only the person knows whether it is for this one (vault-logins.sys.mjs). */
function sayKept(sentence, whose) {
  if (!whose) return say(sentence, { picture: 'key-round' })
  const take = () => whose.take().then(() => say(sentence, { picture: 'key-round' }), failed)
  // It comes right after somebody has typed their main password, just where they may be pressing something else.
  return say(words.whose(whose.name), { picture: 'key-round', stays: true, isUnasked: true, button: [words.isTheirs(whose.name), take] })
}

/** Several can have waited for the same main password. One press tries all of them, and one that cannot be kept does not hold up the others. */
function sayUnkept() {
  const { isMissing, isOpen } = lazy.vault
  const all = [...unkept]
  const keepAll = async () => {
    unkept.clear()
    let last = null
    for (const [at, one] of all.entries()) {
      try {
        const { whose } = await one.again()
        last = [one.sentence, whose]
      } catch (error) {
        console.error(error)
        unkept.add(one)
        // They have closed the window for the main password again, and are not asked once more for each of the others.
        if (isOpen()) continue
        for (const other of all.slice(at + 1)) unkept.add(other)
        break
      }
    }
    return unkept.size ? sayUnkept() : sayKept(...last)
  }
  const isThing = all.every(one => one.isThing)
  const sentence = isMissing() ? words.missing.title : isOpen() ? (isThing ? words.notWrittenThing : words.notWritten(all.length)) : isThing ? words.notKeptThing : words.notKept(all.length)
  say(sentence, { picture: 'triangle-alert', stays: true, button: [words.keepAgain, keepAll], gone: () => unkept.clear() })
  // This message has taken the place of the one before.
  for (const one of all) unkept.add(one)
}

/** Says what went wrong, in a sentence that somebody can do something with. */
export const failed = error => {
  console.error(error)
  if (error.wrong === 'locked') return askToOpen()
  return say(why(error.wrong), { picture: 'triangle-alert' })
}

const nothing = (picture, [title, hint]) => make('div', { className: 'glass-empty' }, icon(picture), make('strong', {}, title), make('p', {}, hint))

/** The picture of its page, and before that is there one for its kind. */
function pictureOf({ kind, sites }) {
  const origin = kind === 'login' && sites.length ? lazy.originOf(sites[0]) : null
  return origin ? make('img', { className: 'vault-picture', src: `page-icon:${origin}`, alt: '', width: 22, height: 22 }) : iconTile(KINDS[kind])
}

export const nameOf = ({ title, sites }) => title || siteOf(sites[0] ?? '') || sites[0] || words.unnamed

const isStar = item => Boolean(item.ours?.isStar)

const bring = async () => (await import('./vault-bring.mjs')).openBring()

const openSsh = async () => (await import('./vault-ssh.mjs')).openSsh()
const openCopies = async () => (await import('./vault-past.mjs')).openPast()
const openExport = async () => (await import('./vault-give.mjs')).openExport()
const openShare = async item => (await import('./vault-give.mjs')).openShare(item)
/** What somebody can add. Keys for ssh are of no use where nothing gives them to it, and their files would go from where it looks for them. */
const kindsHere = () => Object.entries(words.kinds).filter(([kind]) => kind !== 'ssh' || lazy.vault.stays)
const sayCopied = () => say(lazy.vault.reachesOnlyInFront() ? words.copiedHere : words.copied, { picture: 'copy' })

/** In a narrow window one thing takes the place of the list. */
const backButton = leave => pictureButton('arrow-left', words.back, leave, { className: 'glass-control vault-back' })

/* ---- One thing with everything that belongs to it */

/** Fields that this window has a name for. All others show under the name that somebody has given them. */
const ORDER = ['UserName', 'Password', 'otp', 'Number', 'Expiry', 'CVV', 'PIN', 'Organization', 'Street', 'District', 'PostalCode', 'City', 'State', 'Country', 'Phone', 'Email']
const HIDDEN = '••••••••••'
/** All of it is written anew with each change, and goes to a phone, too. */
const LARGEST = 5 * 1024 * 1024
/** The name of a field, for a kind of thing in which it means something else. */
export const labelOf = (name, kind) => words.fields[name === 'UserName' ? ({ card: 'holder', address: 'person' }[kind] ?? name) : name] ?? name

/** What hardly anybody ever needs: only its name, until somebody opens it. */
function folded(label, lines, hint) {
  const inside = make('div', { className: 'vault-earlier', hidden: true }, hint ? make('p', { className: 'set-hint' }, hint) : null, make('div', { className: 'set-panel vault-lines' }, ...lines))
  const turn = () => {
    inside.hidden = !inside.hidden
    more.ariaExpanded = String(!inside.hidden)
  }
  const more = make('button', { type: 'button', className: 'set-rarer', 'aria-expanded': 'false', on: { click: turn } }, icon('chevron-down'), label)
  return [more, inside]
}

/** Why a password wants a look, and what somebody can do about it. */
function watchRow(item, { same, isWeak, stolen }, nameById) {
  const { watch } = words
  const [site] = item.sites
  const others = same.filter(id => id !== item.id)
  const names = others.slice(0, 3).map(nameById).filter(Boolean)
  const list = names.join(', ') + (others.length > 3 ? watch.others(others.length - 3) : '')
  const month = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' })
  const reasons = [stolen ? watch.stolen(siteOf(site), month.format(stolen)) : null, names.length ? watch.same(list) : null, isWeak ? watch.weak : null].filter(Boolean)
  const origin = item.sites.map(lazy.originOf).find(Boolean)
  const toPage = async ({ currentTarget: button }) => {
    button.disabled = true
    try {
      openTrustedLinkIn(await lazy.changePage(origin), 'tab')
    } finally {
      button.disabled = false
    }
  }
  return make(
    'div',
    { className: 'set-panel vault-watch' },
    make('div', { className: 'set-row' }, icon('triangle-alert'), make('div', { className: 'set-words' }, ...reasons.map(reason => make('span', {}, reason))), make('span', { className: 'set-actions' }, wordButton(words.watch.quiet, () => lazy.keepQuiet(item.id).catch(failed)), origin ? wordButton(watch.change, toPage) : null)),
  )
}

function fillThing(place, item, { signal, change, leave, watched, nameById, find }) {
  const { ask, copySecret } = lazy.vault
  const copy = async field => ((await copySecret({ id: item.id, field })) ? sayCopied() : null)
  const line = (label, value, ...buttons) => make('div', { className: 'vault-line' }, make('span', { className: 'vault-label' }, label), value, make('span', { className: 'glass-actions' }, ...buttons.filter(Boolean)))
  const copyButton = (name, label) => pictureButton('copy', `${words.copy}: ${label}`, () => copy(name).catch(failed))

  function plainLine(name, value) {
    const label = labelOf(name, item.kind)
    return line(label, make('span', { className: 'vault-value' }, item.kind === 'address' && name === 'Country' ? countryName(value) : value), copyButton(name, label))
  }

  function secretLine(name) {
    const label = labelOf(name, item.kind)
    const value = make('span', { className: 'vault-value vault-secret' }, HIDDEN)
    const eye = pictureButton('eye', `${words.show}: ${label}`, async () => {
      const isShown = eye.hasAttribute('shown')
      const { [name]: field } = isShown ? {} : await ask('fields', { id: item.id }).catch(error => (failed(error), {}))
      if (!isShown && !field) return
      eye.toggleAttribute('shown', !isShown)
      eye.replaceChildren(icon(isShown ? 'eye' : 'eye-off'))
      eye.title = eye.ariaLabel = `${isShown ? words.show : words.hide}: ${label}`
      value.textContent = isShown ? HIDDEN : field.value
    })
    return line(label, value, eye, copyButton(name, label))
  }

  /** Six digits that change every half a minute, and for how much longer these count. */
  function codeLine() {
    const [digits, left] = [make('span', { className: 'vault-value vault-code' }), make('small', { className: 'set-hint' })]
    const turn = async () => {
      if (signal.aborted) return
      try {
        const { code, left: seconds } = await ask('code', { id: item.id })
        digits.textContent = code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
        left.textContent = words.left(seconds)
        setTimeout(turn, 1000)
      } catch {
        digits.textContent = words.otpWrong
      }
    }
    turn()
    return line(words.fields.otp, make('span', {}, digits, left), copyButton('otp', words.fields.otp))
  }

  const siteLine = (site, at) => {
    const origin = lazy.originOf(site)
    const open = () => openTrustedLinkIn(/^[a-z][\w+.-]*:/i.test(site) ? site : `https://${site}`, 'tab')
    return line(at ? '' : words.fields.URL, make('span', { className: 'vault-value' }, site.replace(/^https:\/\/(www\.)?/, '')), origin ? pictureButton('external-link', `${words.openSite}: ${site}`, open) : null)
  }

  /** Into which program it was typed before. Without this one somebody is asked again. */
  function programLine(program, at) {
    const { name, publisher, page } = program
    const forget = () => ask('change', { all: [[item.id, { ours: { ...item.ours, programs: item.ours.programs.toSpliced(at, 1) } }]] }).catch(failed)
    return line(at ? '' : words.programs, make('span', { className: 'vault-value' }, publisher ? `${name} (${publisher})` : name, page ? make('small', { className: 'set-hint' }, ` ${siteOf(page)}`) : null), item.isGone ? null : pictureButton('x', words.forgetProgram(name), forget))
  }

  /** Its secret part never comes here (keys/src/passkey.rs). */
  function passkeyLine({ KPEX_PASSKEY_RELYING_PARTY: site, KPEX_PASSKEY_USERNAME: user }) {
    const remove = () => ask('passkeyRemove', { id: item.id, bin: lazy.BIN() }).catch(failed)
    const value = make('span', { className: 'vault-value' }, site.value, user?.value ? make('small', { className: 'set-hint' }, ` ${user.value}`) : null)
    return line('Passkey', value, item.isGone ? null : sureButton(words.remove, words.passkey.removeSure, remove))
  }

  /** One that a newer one has taken the place of. A site that did not take the newer one still knows this one. */
  function earlierPasskey({ credential, user, until }) {
    const again = () =>
      ask('passkeyBack', { id: item.id, credential })
        .then(() => say(words.passkey.isBack, { picture: 'fingerprint' }))
        .catch(failed)
    return line(day.format(until * 1000), make('span', { className: 'vault-value' }, user), item.isGone ? null : wordButton(words.passkey.bringBack, again))
  }

  /** A file that belongs to it, such as a letter with codes. */
  async function addFile() {
    const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
    picker.init(window.browsingContext, words.addFile, Ci.nsIFilePicker.modeOpen)
    if ((await new Promise(resolve => picker.open(resolve))) !== Ci.nsIFilePicker.returnOK) return
    const { path } = picker.file
    if ((await IOUtils.stat(path)).size > LARGEST) return say(words.fileTooLarge, { picture: 'triangle-alert' })
    await ask('attach', { id: item.id, name: PathUtils.filename(path), bytes: (await IOUtils.read(path)).toBase64() })
  }

  async function saveFile(name) {
    const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
    picker.init(window.browsingContext, words.saveFile, Ci.nsIFilePicker.modeSave)
    picker.defaultString = name
    if ((await new Promise(resolve => picker.open(resolve))) === Ci.nsIFilePicker.returnCancel) return
    await IOUtils.write(picker.file.path, Uint8Array.fromBase64(await ask('file', { id: item.id, name })))
  }

  const star = () => ask('change', { all: [[item.id, { ours: { ...item.ours, isStar: !isStar(item) } }]] }).catch(failed)
  const top = make(
    'header',
    { className: 'vault-head' },
    backButton(leave),
    pictureOf(item),
    make('h3', { tabindex: '-1' }, nameOf(item)),
    item.isGone ? null : pictureButton(isStar(item) ? 'star-full' : 'star', isStar(item) ? words.unstar : words.star, star, { className: 'glass-control vault-star', 'aria-pressed': String(isStar(item)) }),
    item.isGone
      ? wordButton(words.bringBack, () => ask('bringBack', { ids: [item.id] }).catch(failed))
      : wordButton(words.edit, () => change(item)),
  )
  const lines = make('div', { className: 'set-panel vault-lines' })
  const earlier = make('div', { className: 'vault-earlier' })
  const foot = make(
    'div',
    { className: 'vault-foot' },
    make('span', { className: 'set-hint' }, words.changedOn(day.format(item.changed * 1000))),
    item.isGone ? '' : wordButton(words.addFile, () => addFile().catch(failed)),
    item.isGone ? '' : wordButton(words.share, () => openShare(item).catch(failed)),
    item.isGone
      ? sureButton(words.erase, words.eraseSure, () => ask('erase', { ids: [item.id] }))
      : wordButton(words.remove, async () => {
          try {
            await ask('remove', { ids: [item.id], bin: lazy.BIN() })
            say(words.removed(nameOf(item)), { picture: 'trash-2', undo: () => ask('bringBack', { ids: [item.id] }).catch(failed) })
          } catch (error) {
            failed(error)
          }
        }),
  )
  const notice = make('div', { className: 'vault-notice' })
  /** What there is to say about its password comes a moment later, and nothing else here is touched by that. */
  const setWatched = now => notice.replaceChildren(...(now ? [watchRow(item, now, nameById)] : []))
  setWatched(watched)
  place.replaceChildren(top, notice, lines, earlier, foot)

  const show = async () => {
    const [fields, before, passkeys] = await Promise.all([ask('fields', { id: item.id }), ask('earlier', { id: item.id }), ask('passkeysBefore', { id: item.id })])
    if (signal.aborted) return
    const rest = Object.keys(fields).filter(name => !ORDER.includes(name) && !['Title', 'URL', 'Notes'].includes(name) && !/^(KP2A_URL|KP.._PASSKEY_)/.test(name))
    const has = name => fields[name]?.value
    const lineOf = name => (name === 'otp' ? codeLine() : fields[name].isSecret ? secretLine(name) : plainLine(name, fields[name].value))
    lines.replaceChildren(
      ...[...ORDER, ...rest].filter(has).map(lineOf),
      ...(has('KPEX_PASSKEY_RELYING_PARTY') ? [passkeyLine(fields)] : []),
      ...item.sites.map(siteLine),
      ...(item.ours.programs ?? []).map(programLine),
      ...(has('Notes') ? [make('div', { className: 'vault-line vault-notes' }, make('span', { className: 'vault-label' }, words.fields.Notes), make('span', { className: 'vault-value' }, fields.Notes.value))] : []),
      // Only for other programs.
      ...item.files.filter(name => name !== 'KeeAgent.settings').map((name, at) => {
        const remove = item.isGone ? null : sureButton(words.remove, words.eraseSure, () => ask('detach', { id: item.id, name }))
        return line(at ? '' : words.files, make('span', { className: 'vault-value' }, name), pictureButton('download', `${words.saveFile}: ${name}`, () => saveFile(name).catch(failed)), remove)
      }),
      ...(item.tags.length ? [line(words.tags, make('span', { className: 'vault-value vault-tags' }, ...item.tags.map(tag => make('button', { type: 'button', title: words.withTag(tag), on: { click: () => find(tag) } }, tag))))] : []),
      // Only for whoever has made folders in another program.
      ...(item.folder.length && !item.isGone ? [line(words.folder, make('span', { className: 'vault-value' }, item.folder.join(' › ')))] : []),
    )
    const old = before.map(({ when, fields: then }, at) => ({ when, at, password: then.Password?.value })).filter(({ password }, at, all) => password && password !== has('Password') && all.findIndex(one => one.password === password) === at)
    const oldLine = ({ when, at, password }) => {
      const value = make('span', { className: 'vault-value vault-secret' }, HIDDEN)
      const eye = pictureButton('eye', words.show, () => (value.textContent = value.textContent === HIDDEN ? password : HIDDEN))
      const copyIt = async () => ((await copySecret({ id: item.id, field: 'Password', at, when })) ? sayCopied() : null)
      return line(day.format(when * 1000), value, eye, pictureButton('copy', `${words.copy}: ${day.format(when * 1000)}`, () => copyIt().catch(failed)))
    }
    earlier.replaceChildren(
      ...(old.length ? folded(words.earlier, old.map(oldLine)) : []),
      ...(passkeys.length ? folded(words.passkey.earlier, passkeys.map(earlierPasskey), words.passkey.earlierHint) : []),
    )
  }
  show().catch(error => signal.aborted || failed(error))
  return { setWatched }
}

/* ---- The window */

function fillVault(win, wanted) {
  const { ask, CHANGED, isOpen, items } = lazy.vault
  const { signal } = win.closed
  const search = make('input', { type: 'text', placeholder: text.search, 'aria-label': words.search, autofocus: true })
  const list = make('ul', { className: 'glass-list vault-list', role: 'listbox', 'aria-label': words.title })
  const place = make('section', { className: 'vault-thing' })
  let group = wanted in GROUPS ? wanted : 'all'
  let chosen = null
  let all = []
  /** Those in whose notes, files and own fields the program has found what somebody looks for. */
  let inside = new Set()
  let watched = new Map()
  let shown = new AbortController()
  signal.addEventListener('abort', () => shown.abort())
  /** The form that stands there now, if somebody is changing something. */
  let form = null
  /** Whatever they have written and not kept is asked about first. Only locking does not wait: whoever presses that and leaves relies on it, and finds what
   * they wrote when they come back. */
  const whenFree = go => (form ? form.askFirst(go) : go())
  win.beforeClose = go => {
    if (!form?.isChanged()) return false
    form.askFirst(go)
    return true
  }

  const add = pictureButton('plus', words.add, () =>
    openUnder(add, [
      part({ id: 'choices', lines: kindsHere().map(([kind, title]) => ({ icon: KINDS[kind], words: title, press: () => (kind === 'ssh' ? openSsh() : whenFree(() => change({ kind }))) })) }),
      part({ id: 'elsewhere', lines: [{ icon: 'download', words: words.bring, press: bring }] }),
    ]),
  )
  const more = pictureButton('ellipsis', words.more, () =>
    openUnder(more, [
      part({
        id: 'more',
        lines: [
          { icon: 'history', words: words.copies, press: openCopies },
          { icon: 'file-output', words: words.export, press: openExport },
          { icon: 'settings', words: text.settings, press: showSettings },
        ],
      }),
    ]),
  )
  /** Everything that lies in the bin goes for good. */
  const emptying = make('div', { className: 'vault-emptying', hidden: true }, sureButton(words.emptyBin, words.emptyBinSure, () => ask('erase', { ids: all.filter(item => item.isGone).map(({ id }) => id) }).catch(failed)))
  const nav = make(
    'nav',
    { className: 'set-nav' },
    make(
      'div',
      { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': words.title },
      ...Object.entries(GROUPS).map(([id, picture]) => make('button', { type: 'button', role: 'tab', title: words.groups[id], dataset: { group: id }, on: { click: () => whenFree(() => go(id)) } }, iconTile(picture), make('span', {}, words.groups[id]))),
    ),
    make('button', { type: 'button', className: 'glass-button vault-lock', title: words.lock, on: { click: () => ask('lock').catch(failed) } }, icon('lock'), make('span', {}, words.lock)),
  )
  const board = make('div', { className: 'vault-board' }, make('div', { className: 'vault-side' }, make('div', { className: 'vault-find' }, make('label', { className: 'glass-search' }, icon('search'), search), add, more), emptying, list), place)
  win.body.classList.add('set-body', 'vault-body')
  win.body.append(nav, make('div', { className: 'vault-main' }, placeBar(signal), board))

  /** Leaves what was there, with its clock and its secrets. */
  function fresh() {
    form = null
    shown.abort()
    shown = new AbortController()
    return shown.signal
  }

  const isIn = item => (group === 'gone' ? item.isGone : !item.isGone && (group === 'all' || item.kind === group || (group === 'star' && isStar(item)) || (group === 'watch' && watched.has(item.id))))
  const isFound = item => matches(search.value, [item.title, item.user, ...item.sites, ...item.tags].join(' ')) || inside.has(item.id)

  /** Notes and the like never come here, so the program looks through them. */
  let asked = 0
  async function lookInside() {
    const words_ = search.value.trim()
    const mine = ++asked
    const found = new Set(words_.length > 1 ? await ask('search', { words: words_ }).catch(() => []) : [])
    if (mine !== asked || signal.aborted) return
    const isSame = found.size === inside.size && [...found].every(id => inside.has(id))
    inside = found
    if (!isSame) draw()
  }

  /** Somebody has pressed on a tag. */
  function findTag(tag) {
    search.value = tag
    group = 'all'
    draw()
    search.focus()
  }

  function draw() {
    const found = all.filter(isIn).filter(isFound)
    found.sort((a, b) => Number(isStar(b)) - Number(isStar(a)) || nameOf(a).localeCompare(nameOf(b), language))
    for (const tab of nav.querySelectorAll('[role="tab"]')) {
      const { group: id } = tab.dataset
      tab.ariaSelected = String(id === group)
      // Whoever has no key and nothing in the bin does not have to see these.
      const living = which => () => all.filter(item => !item.isGone && which(item)).length
      const count = { gone: () => all.filter(item => item.isGone).length, star: living(isStar), ssh: living(({ kind }) => kind === 'ssh'), address: living(({ kind }) => kind === 'address'), watch: () => watched.size }[id]?.()
      tab.hidden = count === 0 && id !== group
      if (id === 'watch') tab.dataset.count = count || ''
    }
    emptying.hidden = group !== 'gone' || !all.some(item => item.isGone)
    list.replaceChildren(
      ...found.map(item =>
        make(
          'li',
          { className: 'glass-row vault-row', role: 'option', tabindex: item.id === (chosen ?? found[0].id) ? '0' : '-1', 'aria-selected': String(item.id === chosen), dataset: { id: item.id }, on: { click: () => whenFree(() => choose(item.id)) } },
          pictureOf(item),
          make('div', { className: 'glass-text' }, make('span', { className: 'glass-title' }, nameOf(item)), make('span', { className: 'glass-note' }, item.user || (item.kind === 'login' ? siteOf(item.sites[0] ?? '') : words.kinds[item.kind] ?? words.groups[item.kind]))),
          isStar(item) ? icon('star-full') : null,
        ),
      ),
    )
    if (found.length) return
    const empty = nothing(search.value ? 'search' : GROUPS[group], words.nothing[search.value ? 'found' : group === 'all' || group === 'gone' ? group : 'other'])
    // Most people have theirs somewhere already.
    if (!search.value && group === 'all') empty.append(wordButton(words.bringThem, bring))
    list.append(empty)
  }

  function choose(id) {
    chosen = id
    draw()
    showThing()
  }

  /** Which one stands there now, and `undefined` before the first one. */
  let shows
  let thing = null
  function showThing() {
    const mine = fresh()
    const item = all.find(one => one.id === chosen)
    shows = chosen
    board.toggleAttribute('open', Boolean(item))
    const nameById = id => {
      const other = all.find(one => one.id === id)
      return other && nameOf(other)
    }
    thing = null
    if (item) thing = fillThing(place, item, { signal: mine, change, leave: () => choose(null), watched: watched.get(item.id), nameById, find: tag => whenFree(() => findTag(tag)) })
    else place.replaceChildren(nothing('key-round', words.choose))
  }

  /** The same place holds the fields for changing it, or for something new. */
  function change(item, draft) {
    const mine = fresh()
    shows = undefined
    board.setAttribute('open', '')
    form = fillEdit(place, item, {
      signal: mine,
      draft,
      done(id) {
        form = null
        if (id) chosen = id
        if (id && !isIn({ ...item, isGone: false })) group = 'all'
        load().catch(failed)
      },
    })
  }

  function go(id) {
    group = id
    chosen = null
    draw()
    showThing()
  }

  async function load() {
    const faceOf = () => JSON.stringify(all.find(({ id }) => id === chosen))
    const before = faceOf()
    all = await items()
    if (signal.aborted) return
    if (chosen && !all.some(item => item.id === chosen)) chosen = null
    draw()
    // Somebody can have begun to write something in the meantime. And whoever is looking at a password goes on seeing it, as long as nothing about that
    // thing is different.
    const isSame = shows === chosen && faceOf() === before
    if (!form && !isSame) showThing()
    watch().catch(console.error)
  }

  /** It takes a moment more, and what somebody is looking at changes only when it is about that. */
  async function watch() {
    const before = JSON.stringify(watched.get(chosen))
    const now = await lazy.watchOver()
    if (signal.aborted || form) return
    watched = now
    draw()
    if (JSON.stringify(watched.get(chosen)) !== before) thing?.setWatched(watched.get(chosen))
  }

  list.addEventListener('keydown', event => {
    const rows = [...list.querySelectorAll('.vault-row')]
    const at = rows.indexOf(event.target)
    const next = { ArrowDown: rows[at + 1], ArrowUp: rows[at - 1], Home: rows[0], End: rows.at(-1) }[event.key]
    if (at < 0 || !next) return
    event.preventDefault()
    whenFree(() => {
      choose(next.dataset.id)
      list.querySelector(`[data-id="${next.dataset.id}"]`)?.focus()
    })
  })
  search.addEventListener('input', () => {
    draw()
    lookInside().catch(console.error)
  })
  search.addEventListener('keydown', ({ key }) => {
    const first = list.querySelector('.vault-row')
    if (key === 'ArrowDown' && first) list.querySelector('[tabindex="0"]')?.focus()
    if (key === 'Enter' && first) whenFree(() => choose(first.dataset.id))
  })

  // Somebody who is just writing something keeps it, whatever changes elsewhere.
  let isLoading = false
  const hear = async () => {
    if (!isOpen()) {
      // Somebody was in the middle of something when it locked by itself. That comes back as soon as it is open again.
      if (form?.isChanged()) {
        left = { ...form.draft(), endMessage: say(words.leftOff, { picture: 'lock', stays: true, button: [words.unlock.go, openVault] }) }
      }
      return win.close({ isSure: true })
    }
    if (isLoading || form) return
    isLoading = true
    await load().catch(failed)
    isLoading = false
  }
  Services.obs.addObserver(hear, CHANGED)
  signal.addEventListener('abort', () => Services.obs.removeObserver(hear, CHANGED))
  load()
    .then(() => {
      if (!left || signal.aborted) return
      const draft = left
      left = null
      const item = draft.item.id ? all.find(({ id }) => id === draft.item.id) : draft.item
      if (!item) return
      if (item.id) choose(item.id)
      change(item, draft)
    })
    .catch(failed)
}

/** What somebody had written, and not kept, when the file locked. */
let left = null
/** It belongs to that file, and nobody who begins with another one here gets to see it. */
function forgetLeft() {
  if (lazy.vault.isOn()) return
  left?.endMessage()
  left = null
}

/** Each window can ask for the main password, and the first one asks how things are. */
export function buildVault() {
  if (!lazy.vault.isThere() && !lazy.vault.isOn()) return
  lazy.vault.setAsker(window, askToOpen)
  Services.prefs.addObserver(lazy.vault.ON, forgetLeft)
  window.addEventListener('unload', () => Services.prefs.removeObserver(lazy.vault.ON, forgetLeft))
  hearOfForms()
  delayedStartupPromise.then(() => {
    lazy.vault.wake()
    buildPasskeys()
    hearLate('custom-cloud-news', async () => (await import('./vault-cloud.mjs')).sayEnded())
    sayWhatIsWrong()
    // A copy of everything has brought a locked file along (copies.sys.mjs). Somebody is asked for its password once by itself.
    if (Services.prefs.prefHasUserValue(WAITS) && !lazy.waiting().isAsked && isUsedLast()) openBegin()
  })
}

/** What the forms of pages have to say (vault-forms.sys.mjs): a card or an address that was not kept after all, and that those of the browser lie here now. */
function hearOfForms() {
  const hearUnkept = ({ wrappedJSObject: { kind, again } }) => {
    if (!isUsedLast()) return
    unkept.add({ again: async () => (await again(), {}), sentence: words.kept[kind], isThing: true })
    sayUnkept()
  }
  const hearCarried = ({ wrappedJSObject: { count } }) => count && isUsedLast() && say(words.carried, { picture: 'file-lock', stays: true, isUnasked: true, button: [words.look, openVault] })
  const topics = { 'custom-vault-unkept': hearUnkept, 'custom-vault-carried': hearCarried }
  for (const [topic, hear] of Object.entries(topics)) Services.obs.addObserver(hear, topic)
  window.addEventListener('unload', () => Object.entries(topics).forEach(([topic, hear]) => Services.obs.removeObserver(hear, topic)))
}

/** Something has happened to the file. Only the window that was used last says it, and only once for each opening. When it is over nobody has to read
 * it any more. */
const told = { mended: '', trouble: '', opening: '', twins: '' }
let takeBack = null
/** For so many seconds each opening says that the main password was changed without the old one. Afterwards only the window with the passwords does. */
const WEEK = 7 * 24 * 60 * 60
function sayWhatIsWrong() {
  const { CHANGED, state } = lazy.vault
  const hear = () => {
    const { isMended, isOpen, opening, renewed, trouble, twins = [] } = state() ?? {}
    const now = { twins: twins.join(), mended: isMended ? opening : '', trouble: trouble ? `${trouble} ${opening}` : '', opening: isOpen ? opening : told.opening }
    const isNew = name => now[name] && now[name] !== told[name]
    const [wasMended, isWrong, isOpened, hasTwins] = [isNew('mended'), isNew('trouble'), isNew('opening'), isNew('twins')]
    if (now.trouble !== told.trouble) takeBack?.()
    Object.assign(told, now)
    if (!isUsedLast()) return
    if (isOpened && renewed && Date.now() / 1000 - renewed < WEEK) sayRenewed(renewed, openVault)
    if (wasMended) say(words.unlock.mended, { picture: 'file-lock', stays: true })
    if (hasTwins && !document.getElementById('vault')) sayTwins(openVault)
    // The window with the passwords says it by itself, and opens a moment after they were unlocked.
    if (isWrong) setTimeout(() => (takeBack = state()?.trouble === trouble && !document.getElementById('vault') ? sayTrouble(trouble, openVault) : null), 1200)
  }
  Services.obs.addObserver(hear, CHANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(hear, CHANGED))
}

/** Pages can ask for passkeys as soon as somebody has the locked file, and before that nothing of it is needed. */
function buildPasskeys() {
  const { prefs } = Services
  const build = async () => {
    if (!isVaultOn()) return
    leave()
    ;(await import('./vault-passkey.mjs')).buildPasskeys()
  }
  const leave = () => prefs.removeObserver(lazy.vault.ON, build)
  prefs.addObserver(lazy.vault.ON, build)
  window.addEventListener('unload', leave)
  build()
}

/** Whether passwords lie there at all, and not in the engine's own store. */
export const isVaultOn = () => lazy.vault.isOn() && lazy.vault.isThere()

/** Somebody could begin with it on this computer, and has not. */
export const canHaveVault = () => lazy.vault.isThere() && !lazy.vault.isOn()

const WAITS = 'custom.vault.waits'
/** They do, but the program that opens them is not on this computer any more. */
export const isVaultMissing = () => lazy.vault.isMissing()
/** The same, or a copy of everything has brought such a file along, and it only waits for its password. */
export const hasVault = () => isVaultOn() || (lazy.vault.isThere() && Services.prefs.prefHasUserValue(WAITS))

const vault = { id: 'vault', title: words.title, icon: 'key-round', size: { width: 1000, height: 660 }, place: inTheMiddle }

/** Whoever has no such file yet begins with one, and a locked one is opened first. */
export async function openVault({ group } = {}) {
  if (lazy.vault.isMissing()) return say(words.missing.title, { picture: 'triangle-alert', stays: true, button: [text.settings, showSettings] })
  if (!lazy.vault.isOn()) return openBegin()
  await lazy.vault.ask('state').catch(() => {})
  // Somebody can want another part of it than the one that is open.
  return (await lazy.vault.open()) ? openWindow({ ...vault, fill: win => fillVault(win, group) }, { anew: Boolean(group) }) : null
}
