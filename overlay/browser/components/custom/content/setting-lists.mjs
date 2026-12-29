/* The lists inside the settings: saved passwords, and what each site may do. */

import { icon, make, pictureButton, siteOf, wordButton } from './make.mjs'
import { brand, text } from './texts.mjs'
import { matches } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
})

const nothing = (picture, title, hint) =>
  make('div', { className: 'glass-empty' }, icon(picture), make('strong', {}, title), make('p', {}, hint))

const group = (title, ...parts) => make('section', { className: 'set-group' }, title ? make('h4', {}, title) : null, ...parts)

/** Shows for a moment that a button did its work. */
function nod(button) {
  const before = [...button.childNodes]
  button.replaceChildren(icon('check'))
  setTimeout(() => button.replaceChildren(...before), 1500)
}

/* ---- Passwords */

const ASK_AGAIN = 5 * 60 * 1000
let trustedUntil = 0

/** Windows asks who is sitting here before a password is shown or copied. */
async function isOwner() {
  // The engine switches this question off in every new profile (BrowserGlue.sys.mjs).
  lazy.LoginHelper.setOSAuthEnabled(true)
  const { isAuthorized } = await lazy.LoginHelper.requestReauth(
    gBrowser.selectedBrowser,
    trustedUntil,
    text.whoAreYou,
    brand,
    'copy_logins',
  )
  if (isAuthorized) trustedUntil = Date.now() + ASK_AGAIN
  return isAuthorized
}

/** For passwords the clipboard does not keep a history and does not travel to other devices. */
function copySecret(words) {
  Cc['@mozilla.org/widget/clipboardhelper;1']
    .getService(Ci.nsIClipboardHelper)
    .copyString(words, null, Ci.nsIClipboardHelper.Sensitive)
}

/** `gone` holds the rows of those that were deleted. Each stays where it is, so that it can be taken back. */
function passwordRow(login, gone) {
  const secret = make('span', { className: 'set-secret' }, '••••••••')
  const showButton = pictureButton('eye', text.showPassword, async () => {
    const hidden = !showButton.hasAttribute('shown')
    if (hidden && !(await isOwner())) return
    showButton.toggleAttribute('shown', hidden)
    showButton.replaceChildren(icon(hidden ? 'eye-off' : 'eye'))
    showButton.title = showButton.ariaLabel = hidden ? text.hidePassword : text.showPassword
    secret.textContent = hidden ? login.password : '••••••••'
  })
  const copyButton = pictureButton('copy', text.copyPassword, async () => {
    if (!(await isOwner())) return
    copySecret(login.password)
    nod(copyButton)
  })
  const element = make(
    'li',
    { className: 'glass-row' },
    make('img', { src: `page-icon:${login.origin}`, alt: '', width: 20, height: 20 }),
    make(
      'div',
      { className: 'glass-text' },
      make('span', { className: 'glass-title' }, siteOf(login.origin) || login.origin),
      make('span', { className: 'glass-note' }, login.username || text.noUsername, '  ·  ', secret),
    ),
    make(
      'div',
      { className: 'glass-actions' },
      showButton,
      copyButton,
      pictureButton('trash-2', text.forgetPassword, async () => {
        await Services.logins.removeLoginAsync(login)
        gone.add(element)
        // Taken back with one press, as long as the list is open.
        element.replaceChildren(
          make('div', { className: 'glass-text' }, make('span', { className: 'glass-note' }, `${text.passwordForgotten}: ${siteOf(login.origin)}`)),
          wordButton(text.undo, async () => {
            await Services.logins.addLoginAsync(login)
            gone.delete(element)
            element.replaceWith(passwordRow(login, gone))
          }),
        )
      }),
    ),
  )
  return element
}

export function fillPasswords(signal) {
  const list = make('ul', { className: 'glass-list' })
  const search = make('input', { type: 'text', placeholder: text.searchPasswords, 'aria-label': text.searchPasswords })
  const field = make('label', { className: 'glass-search' }, icon('search'), search)
  const gone = new Set()

  const show = async () => {
    const logins = (await Services.logins.getAllLogins()).filter(({ origin }) => !origin.startsWith('chrome://'))
    if (signal.aborted) return
    const found = logins
      .filter(({ origin, username }) => matches(search.value, `${origin} ${username}`))
      .sort((a, b) => siteOf(a.origin).localeCompare(siteOf(b.origin)))
    field.hidden = logins.length < 8 && !search.value
    list.replaceChildren(...gone, ...found.map(login => passwordRow(login, gone)))
    if (gone.size) return
    if (!logins.length) list.append(nothing('key-round', text.noPasswords, text.noPasswordsHint))
    else if (!found.length) list.append(nothing('search', text.nothingFound, text.nothingFoundHint))
  }
  search.addEventListener('input', show)
  show()
  return group(text.yourPasswords, field, list)
}

/* ---- What each site may do */

const KINDS = {
  geo: ['map-pin', () => text.location],
  camera: ['video', () => text.camera],
  microphone: ['mic', () => text.microphone],
  'desktop-notification': ['bell', () => text.notifications],
  'autoplay-media': ['volume-2', () => text.soundAtOnce],
  popup: ['external-link', () => text.newWindows],
  'local-network': ['router', () => text.homeDevices],
  'loopback-network': ['router', () => text.thisComputer],
  midi: ['music', () => text.instruments],
  xr: ['eye', () => text.realityGlasses],
  translations: ['languages', () => text.translations],
  // Somebody has said «never» to the question about a password.
  'login-saving': ['key-round', () => text.keepsPasswords],
}

/** A page may also open a program, a meeting for example, without asking each time. The engine has a kind for each. */
const PROGRAM = 'open-protocol-handler^'
const programOf = type =>
  Cc['@mozilla.org/uriloader/external-protocol-service;1'].getService(Ci.nsIExternalProtocolService).getProtocolHandlerInfo(type.slice(PROGRAM.length)).defaultDescription || type.slice(PROGRAM.length)
const kindOf = type => KINDS[type] ?? (type.startsWith(PROGRAM) ? ['external-link', () => `${text.opens} ${programOf(type)}`] : null)

export function fillSites(signal) {
  const list = make('ul', { className: 'glass-list' })
  // The answers given in private windows count only there, and those from other windows do not count there.
  const isPrivate = lazy.PrivateBrowsingUtils.isWindowPrivate(window)
  const show = () => {
    if (signal.aborted) return
    const given = Services.perms.all
      .filter(({ type, principal }) => kindOf(type) && /^https?:/.test(principal.origin) && Boolean(principal.privateBrowsingId) === isPrivate)
      .sort((a, b) => siteOf(a.principal.originNoSuffix).localeCompare(siteOf(b.principal.originNoSuffix)) || kindOf(a.type)[1]().localeCompare(kindOf(b.type)[1]()))
    const forget = permission => Services.perms.removePermission(permission)
    const answer = (permission, isAlone) => {
      const [picture, name] = kindOf(permission.type)
      const words = `${name()}: ${permission.capability === Services.perms.ALLOW_ACTION ? text.allowed : text.blocked}`
      return make('span', { className: 'glass-note' }, icon(picture), words, isAlone ? null : pictureButton('x', `${text.askAgain}: ${name()}`, () => forget(permission)))
    }
    // All that one site may do stands together.
    const sites = Map.groupBy(given, ({ principal }) => principal.originNoSuffix)
    list.replaceChildren(
      ...Array.from(sites, ([origin, all]) =>
        make(
          'li',
          { className: 'glass-row' },
          make('img', { src: `page-icon:${origin}`, alt: '', width: 20, height: 20 }),
          make('div', { className: 'glass-text' }, make('span', { className: 'glass-title' }, siteOf(origin)), make('div', { className: 'set-answers' }, ...all.map(one => answer(one, all.length === 1)))),
          make('div', { className: 'glass-actions' }, wordButton(text.askAgain, () => all.forEach(forget), { 'aria-label': `${text.askAgain}: ${siteOf(origin)}` })),
        ),
      ),
    )
    if (!given.length) list.append(nothing('hand', text.noSites, text.noSitesHint))
  }
  const observer = { observe: show, QueryInterface: ChromeUtils.generateQI(['nsIObserver']) }
  Services.obs.addObserver(observer, 'perm-changed')
  signal.addEventListener('abort', () => Services.obs.removeObserver(observer, 'perm-changed'))
  show()
  return group(text.alreadyAnswered, list)
}
