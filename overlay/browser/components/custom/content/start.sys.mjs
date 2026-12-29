/* What happens once, before the first window opens (named in BrowserComponents.manifest). */

import { answerCookieQuestions } from './cookie-answers.sys.mjs'
import { handleCrashes } from './crashes.sys.mjs'
import { askAboutFiles } from './file-question.sys.mjs'
import { startShape } from './shape.sys.mjs'
import { startThemes } from './themes.sys.mjs'
import { endTrial } from './trial.sys.mjs'
import { countCores, sparePower } from './weak-computer.sys.mjs'
import { WebstorePackage } from './webstore-package.sys.mjs'
import { WebstoreWebsites } from './webstore-websites.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  COPIES: 'resource://custom/chrome-files.sys.mjs',
  FormAutofill: 'resource://autofill/FormAutofill.sys.mjs',
  forgetPages: 'resource://custom/moving-in.sys.mjs',
  forgetTraces: 'resource://custom/moving-in.sys.mjs',
  prepareAccount: 'resource://custom/account.sys.mjs',
  startAccount: 'resource://custom/account.sys.mjs',
  startBridge: 'resource://custom/bridge.sys.mjs',
  startFollowing: 'resource://custom/follow.sys.mjs',
  startLink: 'resource://custom/google-link.sys.mjs',
  startSleeping: 'resource://custom/page-sleep.sys.mjs',
  startSync: 'resource://custom/vault-cloud.sys.mjs',
  TabStateFlusher: 'resource:///modules/sessionstore/TabStateFlusher.sys.mjs',
  useVault: 'resource://custom/vault-logins.sys.mjs',
})

const GREEK = /^el\b/

/** Many computers in Greece run Windows in English. Whoever lives with Greek dates and numbers most
 * likely wants a Greek browser. The setup guide asks as well, and a choice made there or in the
 * settings always counts more. */
function chooseLanguage() {
  if (Services.prefs.prefHasUserValue('intl.locale.requested')) return
  const { regionalPrefsLocales, systemLocales } = Cc['@mozilla.org/intl/ospreferences;1'].getService(Ci.mozIOSPreferences)
  if ([...systemLocales, ...regionalPrefsLocales].some(name => GREEK.test(name))) Services.locale.requestedLocales = ['el', 'en-US']
}

/** Whoever writes Greek writes English too, and both are checked on every page (patches/spelling.patch). A choice in the settings counts
 * more. */
function spellBoth() {
  if (GREEK.test(Services.locale.appLocaleAsBCP47)) Services.prefs.getDefaultBranch('').setStringPref('spellchecker.dictionary', 'el,en-US')
}

/** What is open, and what somebody writes in it, is noted every fifteen seconds. Windows does not wait when it shuts down,
 * but it asks first, and so does our installer. That is the moment to note the last seconds too. */
function noteEverythingBeforeLeaving() {
  Services.obs.addObserver(() => {
    for (const window of Services.wm.getEnumerator('navigator:browser')) lazy.TabStateFlusher.flushWindow(window)
  }, 'quit-application-requested')
}

const ASKED_ABOUT_MAIL = 'custom.mail.asked'

/** Whoever presses an email address by mistake should not land in the first steps of a mail program. So the first time
 * they choose with what it opens (ask-program.mjs), and whoever says «always» there is not asked again. */
function askAboutMail() {
  if (Services.prefs.getBoolPref(ASKED_ABOUT_MAIL, false)) return
  Services.prefs.setBoolPref(ASKED_ABOUT_MAIL, true)
  const mail = Cc['@mozilla.org/uriloader/external-protocol-service;1'].getService(Ci.nsIExternalProtocolService).getProtocolHandlerInfo('mailto')
  if (mail.preferredApplicationHandler) return
  mail.alwaysAskBeforeHandling = true
  Cc['@mozilla.org/uriloader/handler-service;1'].getService(Ci.nsIHandlerService).store(mail)
}

/** What came from another browser is remembered so that it can be taken back (moving-in.sys.mjs). Whoever clears the
 * history does not want to find its times there either, nor to get back from elsewhere what they deleted here. And if the browser
 * ended while it was reading there, a copy of those files is still here. */
function tidyAfterMoving() {
  PlacesObservers.addListener(['history-cleared'], () => lazy.forgetTraces().catch(console.error))
  PlacesObservers.addListener(['page-removed'], events => {
    const deleted = events.filter(({ reason, isPartialVisistsRemoval: hasMore }) => reason === PlacesVisitRemoved.REASON_DELETED && !hasMore)
    lazy.forgetPages(deleted.map(({ url }) => url)).catch(console.error)
  })
  IOUtils.remove(lazy.COPIES, { recursive: true, ignoreAbsent: true }).catch(console.error)
}

/** A form that does not ask for the country means the one in which somebody lives. The engine would take America, because it asks nobody where this
 * computer is. */
function noteCountry() {
  const { region } = new Intl.Locale(Services.locale.regionalPrefsLocales[0] ?? 'en')
  if (region) lazy.FormAutofill.DEFAULT_REGION = region
}

/** One of them that fails, for example because of a setting that makes no sense, does not take the others with it. */
function each(...all) {
  for (const begin of all) {
    try {
      begin()
    } catch (error) {
      console.error(error)
    }
  }
}

export const Start = {
  beforeWindows() {
    each(
      chooseLanguage,
      spellBoth,
      // The browser has ended while somebody was only trying something out.
      () => endTrial(),
      startThemes,
      startShape,
      sparePower,
      answerCookieQuestions,
      handleCrashes,
      askAboutFiles,
      noteEverythingBeforeLeaving,
      () => lazy.prepareAccount(),
      // Before the engine looks for the first password in its own store (vault.sys.mjs).
      () => Services.prefs.getBoolPref('custom.vault.on', false) && lazy.useVault(true),
    )

    ChromeUtils.registerWindowActor('CustomPage', {
      child: { esModuleURI: 'resource://custom/actors/PageChild.sys.mjs' },
      allFrames: true,
    })

    ChromeUtils.registerWindowActor('CustomFields', {
      child: { esModuleURI: 'resource://custom/actors/FieldsChild.sys.mjs' },
      allFrames: true,
    })

    ChromeUtils.registerWindowActor('CustomPicture', {
      parent: { esModuleURI: 'resource://custom/actors/PictureParent.sys.mjs' },
      child: { esModuleURI: 'resource://custom/actors/PictureChild.sys.mjs' },
      allFrames: true,
    })

    ChromeUtils.registerWindowActor('CustomHome', {
      parent: { esModuleURI: 'resource://custom/actors/HomeParent.sys.mjs' },
      child: {
        esModuleURI: 'resource://custom/actors/HomeChild.sys.mjs',
        events: { 'home:say': { wantUntrusted: true } },
      },
      matches: ['about:home*', 'about:newtab*', 'about:privatebrowsing*', 'about:welcome*'],
    })

    ChromeUtils.registerWindowActor('CustomError', {
      parent: { esModuleURI: 'resource://custom/actors/ErrorParent.sys.mjs' },
      child: {
        esModuleURI: 'resource://custom/actors/ErrorChild.sys.mjs',
        events: { DOMDocElementInserted: {}, 'error:say': { wantUntrusted: true } },
      },
      matches: ['about:neterror?*', 'about:certerror?*', 'about:httpsonlyerror?*', 'about:blocked?*', 'about:restricted?*'],
      allFrames: true,
    })

    ChromeUtils.registerWindowActor('CustomPdf', {
      parent: { esModuleURI: 'resource://custom/actors/PdfParent.sys.mjs' },
      child: {
        esModuleURI: 'resource://custom/actors/PdfChild.sys.mjs',
        events: { 'pdf:begins': { wantUntrusted: true }, 'pdf:find': { wantUntrusted: true }, 'pdf:saving': { wantUntrusted: true }, pageshow: { createActor: false } },
      },
      allFrames: true,
    })

    // A test has a small store of its own on this computer.
    const [, testHost] = /^http:\/\/([^:/]+)/.exec(WebstorePackage.forTests('page')) ?? []
    ChromeUtils.registerWindowActor('CustomWebstore', {
      parent: { esModuleURI: 'resource://custom/actors/WebstoreParent.sys.mjs' },
      child: { esModuleURI: 'resource://custom/actors/WebstoreChild.sys.mjs', events: { DOMDocElementInserted: {}, pageshow: {} } },
      matches: ['https://chromewebstore.google.com/*', ...(testHost ? [`http://${testHost}/*`] : [])],
    })

    WebstoreWebsites.watch()
  },

  /** Once the first window has had its time. */
  later() {
    askAboutMail()
    noteCountry()
    tidyAfterMoving()
    countCores().catch(console.error)
    lazy.startFollowing()
    lazy.startLink()
    if (Services.prefs.getBoolPref('custom.vault.on', false)) lazy.startSync().catch(console.error)
    lazy.startSleeping()
    lazy.startAccount().catch(console.error)
    lazy.startBridge().catch(console.error)
  },
}
