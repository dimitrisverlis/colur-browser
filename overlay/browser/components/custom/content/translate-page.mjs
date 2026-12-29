/* A whole page in the language of the person: when they ask for it, and as an offer when a page is in another
 * language. The work happens on this computer: what the page says is sent nowhere. */

import { has } from './features.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  TranslationsParent: 'resource://gre/actors/TranslationsParent.sys.mjs',
})

const nameOf = tag => new Intl.DisplayNames(language, { type: 'language' }).of(tag)

const targetFor = from => lazy.TranslationsParent.getTopPreferredSupportedToLang({ excludeLangTags: [from] })

/** Into the language of the person, or back to how the page was. */
export async function translatePage() {
  const browser = gBrowser.selectedBrowser
  // The offer is answered, from wherever this was asked.
  gBrowser.readNotificationBox(browser)?.getNotificationWithValue('offer-translation')?.close()
  const actor = lazy.TranslationsParent.getTranslationsActor(browser)
  const { languageState } = actor
  if (languageState.requestedLanguagePair) {
    actor.restorePage()
    return
  }
  const found = await actor.getDetectedLanguages()
  const from = found?.docLangTag
  if (!from || !found.isDocLangTagSupported) {
    say(text.cannotTranslate, { picture: 'languages' })
    return
  }
  const to = await targetFor(from)
  const back = [text.originalPage, () => lazy.TranslationsParent.getTranslationsActor(browser).restorePage()]
  const listening = new AbortController()
  const { signal } = listening
  browser.addEventListener(
    'TranslationsParent:LanguageState',
    ({ detail }) => {
      const { hasVisibleChange, error } = detail.actor.languageState
      if (error) say(text.translationFailed, { picture: 'triangle-alert' })
      else if (hasVisibleChange) say(`${text.translatedInto} ${nameOf(to)}`, { picture: 'languages', button: back })
      if (error || hasVisibleChange) listening.abort()
    },
    { signal },
  )
  const end = say(`${text.translating} ${nameOf(from)}…`, { picture: 'languages', stays: true })
  // Whoever goes to another page meanwhile does not wait for this one any more. The engine says nothing about it.
  const leave = () => {
    listening.abort()
    end()
  }
  const gone = {
    onLocationChange(one, progress, request, address, flags) {
      const isSamePage = flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT
      if (one === browser && progress.isTopLevel && !isSamePage) leave()
    },
  }
  gBrowser.addTabsProgressListener(gone)
  signal.addEventListener('abort', () => gBrowser.removeTabsProgressListener(gone))
  gBrowser.tabContainer.addEventListener('TabClose', ({ target }) => target.linkedBrowser === browser && leave(), { signal })
  await actor.translate({ sourceLanguage: from, targetLanguage: to }, false)
}

/** The engine notices a page in another language and offers this once for every site. Its panel is not ours. */
export function buildTranslationOffer() {
  const offer = async event => {
    event.stopImmediatePropagation()
    if (!has('translation')) return
    const { target: browser } = event
    const languages = await lazy.TranslationsParent.getTranslationsActor(browser).getDetectedLanguages()
    const from = nameOf(languages.docLangTag)
    const to = nameOf(await targetFor(languages.docLangTag))
    const box = gBrowser.getNotificationBox(browser)
    box.appendNotification('offer-translation', { label: text.notes.inLanguage(from, to), priority: box.PRIORITY_INFO_LOW }, [
      { label: text.work.translate, callback: () => void translatePage() },
      {
        label: text.notes.alwaysFrom(from),
        callback() {
          lazy.TranslationsParent.toggleAlwaysTranslateLanguagePref(languages)
          translatePage()
        },
      },
      { label: text.notes.neverFrom(from), callback: () => void lazy.TranslationsParent.toggleNeverTranslateLanguagePref(languages.docLangTag) },
    ])
  }
  window.addEventListener('TranslationsParent:OfferTranslation', offer, true)
}
