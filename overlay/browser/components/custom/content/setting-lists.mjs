/* The lists inside the settings: saved passwords, what each site may do, and files that nobody is asked about. */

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
      .sort((a, b) => siteOf(a.principal.originNoSuffix).localeCompare(siteOf(b.principal.originNoSuffix)))
    list.replaceChildren(
      ...given.map(permission => {
        const { principal, type, capability } = permission
        const [picture, name] = kindOf(type)
        const isAllowed = capability === Services.perms.ALLOW_ACTION
        return make(
          'li',
          { className: 'glass-row' },
          make('img', { src: `page-icon:${principal.originNoSuffix}`, alt: '', width: 20, height: 20 }),
          make(
            'div',
            { className: 'glass-text' },
            make('span', { className: 'glass-title' }, siteOf(principal.originNoSuffix)),
            make('span', { className: 'glass-note' }, icon(picture), `${name()}: ${isAllowed ? text.allowed : text.blocked}`),
          ),
          make('div', { className: 'glass-actions' }, wordButton(text.askAgain, () => Services.perms.removePermission(permission))),
        )
      }),
    )
    if (!given.length) list.append(nothing('hand', text.noSites, text.noSitesHint))
  }
  const observer = { observe: show, QueryInterface: ChromeUtils.generateQI(['nsIObserver']) }
  Services.obs.addObserver(observer, 'perm-changed')
  signal.addEventListener('abort', () => Services.obs.removeObserver(observer, 'perm-changed'))
  show()
  return group(text.alreadyAnswered, list)
}

/* ---- Files and links that open without a question. The engine knows links by the beginning of their address. */

export function fillFiles() {
  const known = Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService)
  const { handleInternally, saveToDisk } = Ci.nsIHandlerInfo
  const list = make('ul', { className: 'glass-list' })
  const whole = group(text.withoutAsking, list)

  const isFile = ({ type }) => type.includes('/')
  const nameOf = kind => {
    if (!isFile(kind)) return text.linksOf[kind.type] ?? `${text.links} ${kind.type}:`
    const { primaryExtension: ending } = kind.QueryInterface(Ci.nsIMIMEInfo)
    return ending ? `${text.files} .${ending}` : kind.description || kind.type
  }
  const whatOf = kind =>
    kind.preferredAction === saveToDisk ? text.savedAlways : `${text.openedWith} ${kind.preferredApplicationHandler?.name || kind.defaultDescription}`

  const show = () => {
    const kinds = [...known.enumerate()].filter(({ alwaysAskBeforeHandling: asks, preferredAction }) => !asks && preferredAction !== handleInternally)
    whole.hidden = !kinds.length
    list.replaceChildren(
      ...kinds.map(kind =>
        make(
          'li',
          { className: 'glass-row' },
          icon(isFile(kind) ? 'file' : 'link'),
          make('div', { className: 'glass-text' }, make('span', { className: 'glass-title' }, nameOf(kind)), make('span', { className: 'glass-note' }, whatOf(kind))),
          make(
            'div',
            { className: 'glass-actions' },
            wordButton(text.askAgain, () => {
              if (isFile(kind)) known.remove(kind)
              else {
                // Without an entry the engine would take the program of the computer, and not ask.
                kind.alwaysAskBeforeHandling = true
                known.store(kind)
              }
              show()
            }),
          ),
        ),
      ),
    )
  }
  show()
  return whole
}
