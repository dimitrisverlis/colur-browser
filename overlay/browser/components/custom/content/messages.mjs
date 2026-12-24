/* What a page says and asks in front of itself: its messages, its questions, and the name and password
 * that it needs to open. Firefox shows and closes them. From us come the card, who is speaking in plain
 * words, and a way out for whoever is not left in peace. */

import { icon, make, siteOf } from './make.mjs'
import { text } from './texts.mjs'

const MESSAGE = 'chrome://global/content/commonDialog.xhtml'
const STYLES = import.meta.resolve('./messages.css')
const { messages: words } = text

const ASKS = ['confirm', 'confirmCheck', 'confirmEx', 'prompt']
const SIGN_IN = ['promptUserAndPass', 'promptPassword']

/** The picture of a page. It is drawn once, because a message is not allowed to load pictures. */
function pictureOf(tab) {
  const image = tab?.iconImage
  if (!image?.naturalWidth) return icon('globe')
  const canvas = make('canvas', { width: 48, height: 48 })
  canvas.getContext('2d').drawImage(image, 0, 0, 48, 48)
  return canvas
}

/** Whose message this is: a picture and a title. */
function speaker({ promptType, promptPrincipal: from, inPermitUnload, authOrigin }, tab) {
  if (authOrigin) return { picture: icon('key-round'), title: `${words.signIn} ${authOrigin.replace(/^\w+:\/\//, '')}`, isSite: true }
  if (inPermitUnload) return { picture: icon('log-out'), title: words.leaveTitle }
  const says = ASKS.includes(promptType) ? words.asks : words.says
  if (from?.addonPolicy) return { picture: icon('puzzle'), title: `${from.addonPolicy.name} ${says}` }
  // A PDF file can have a script inside. The reader only passes on what it says.
  if (from?.originNoSuffix === 'resource://pdf.js') return { picture: icon('file-text'), title: `${words.file} ${says}` }
  const site = from?.isContentPrincipal ? siteOf(from.URI.displaySpec) : ''
  if (!site) return null
  const isPage = site === siteOf(tab?.linkedBrowser.currentURI.displaySpec)
  return { picture: isPage ? pictureOf(tab) : icon('globe'), title: `${site} ${says}`, isSite: true }
}

function sayInOurWords(win, tab) {
  const { document: message, args } = win
  const byId = id => message.getElementById(id)
  const dialog = byId('commonDialog')

  const who = speaker(args, tab)
  const head = byId('titleContainer')
  if (who) {
    message.title = who.title
    message.documentElement.setAttribute('headertitle', JSON.stringify({ raw: who.title, shouldUseMaskFade: who.isSite }))
    head.prepend(make('span', { className: 'speaker' }, who.picture))
  }

  if (args.inPermitUnload && !args.promptPrincipal?.originNoSuffix.startsWith('resource:')) {
    byId('infoBody').textContent = words.leaveHint
    dialog.getButton('accept').label = words.leave
    dialog.getButton('cancel').label = words.stay
  }
  if (SIGN_IN.includes(args.promptType)) {
    dialog.getButton('accept').label = words.enter
    if (args.isInsecureAuth) byId('dialogGrid').append(make('p', { className: 'unsafe' }, icon('triangle-alert'), words.unsafe))
  }

  // From its second message on, a page can be told to stop. Whoever is afraid of it can also just close it.
  const isAgain = Boolean(args.checkLabel) && !args.allowFocusCheckbox
  if (isAgain) byId('checkbox').label = words.noMore
  if (tab && !args.inPermitUnload && (isAgain || document.documentElement.hasAttribute('easy'))) {
    const close = () => gBrowser.removeTab(tab, { animate: false })
    dialog.shadowRoot.append(make('button', { type: 'button', part: 'way-out', on: { click: close } }, words.closePage))
  }
}

/** Every window that opens in front of a page or of the whole browser gets our letters and buttons. */
function dress(win) {
  const { document: inside, browsingContext } = win
  if (browsingContext.topChromeWindow !== window) return
  const root = inside.documentElement
  const frame = browsingContext.embedderElement
  inside.querySelector('link').parentNode.append(make('link', { rel: 'stylesheet', href: STYLES }))
  root.toggleAttribute('easy', document.documentElement.hasAttribute('easy'))
  root.style.setProperty('--room', `${frame.closest('.dialogOverlay').clientWidth - 32}px`)

  const dialog = inside.querySelector('dialog')
  if (dialog?.buttonBox) {
    dialog.buttonBox.setAttribute('part', 'button-row')
    const buttons = [...dialog.buttonBox.querySelectorAll('button')]
    for (const button of buttons) button.part.add(button.getAttribute('dlgtype'))
    dialog.toggleAttribute('many', buttons.filter(button => !button.hidden).length > 2)
  }
  if (win.location.href === MESSAGE) sayInOurWords(win, gBrowser.tabs.find(tab => document.getElementById(tab.linkedPanel)?.contains(frame)))
}

export function buildMessages() {
  Services.obs.addObserver(dress, 'subdialog-loaded')
  window.addEventListener('unload', () => Services.obs.removeObserver(dress, 'subdialog-loaded'))
}
