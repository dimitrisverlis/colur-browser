/* What happens once, before the first window opens (named in BrowserComponents.manifest). */

import { answerCookieQuestions } from './cookie-answers.sys.mjs'
import { handleCrashes } from './crashes.sys.mjs'

const GREEK = /^el\b/

/** Many computers in Greece run Windows in English. Whoever lives with Greek dates and numbers most
 * likely wants a Greek browser. The setup guide asks as well, and a choice made there or in the
 * settings always counts more. */
function chooseLanguage() {
  if (Services.prefs.prefHasUserValue('intl.locale.requested')) return
  const { regionalPrefsLocales, systemLocales } = Cc['@mozilla.org/intl/ospreferences;1'].getService(Ci.mozIOSPreferences)
  if ([...systemLocales, ...regionalPrefsLocales].some(name => GREEK.test(name))) Services.locale.requestedLocales = ['el', 'en-US']
}

export const Start = {
  beforeWindows() {
    chooseLanguage()
    answerCookieQuestions()
    handleCrashes()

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
        events: { 'pdf:find': { wantUntrusted: true }, 'pdf:saving': { wantUntrusted: true } },
      },
      allFrames: true,
    })
  },
}
