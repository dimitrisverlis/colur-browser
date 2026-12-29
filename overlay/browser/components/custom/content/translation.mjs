/* A piece of text in another language, in a window of ours. The work happens on this computer: what
 * somebody translates is sent nowhere. */

import { has } from './features.mjs'
import { copy, icon, make, wordButton } from './make.mjs'
import { readAloud } from './player.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  LanguageDetector: 'resource://gre/modules/translations/LanguageDetector.sys.mjs',
  TranslationsParent: 'resource://gre/actors/TranslationsParent.sys.mjs',
})

const LONGEST = 20000

/** Which language it is in, out of those that can be translated. */
async function languageOf(words) {
  const { languages } = await lazy.LanguageDetector.detectLanguage(words.slice(0, 2000))
  for (const { languageCode } of languages) {
    const known = await lazy.TranslationsParent.findCompatibleSourceLangTag(languageCode)
    if (known) return known
  }
  return 'en'
}

const choice = (label, languages, chosen, change) =>
  make(
    'label',
    { className: 'language-choice' },
    make('span', {}, label),
    make(
      'select',
      { on: { change } },
      ...languages.map(({ langTag, displayName }) => make('option', { value: langTag, selected: langTag === chosen }, displayName)),
    ),
  )

async function fill({ body, closed }, words) {
  body.classList.add('translation-body')
  const answer = make('p', { className: 'translation-answer', 'aria-live': 'polite' }, text.wait)
  const copyButton = wordButton(text.click.copy, () => {
    copy(answer.textContent)
    say(text.click.copied)
  })
  const aloudButton = wordButton(text.click.aloud, () => readAloud({ words: answer.textContent }))
  const buttons = [copyButton, ...(has('reading') ? [aloudButton] : [])]
  const enable = can => {
    for (const button of buttons) button.disabled = !can
  }
  const bar = make('div', { className: 'translation-languages' })
  body.append(bar, make('p', { className: 'translation-source' }, words), answer, make('div', { className: 'translation-actions' }, ...buttons))
  enable(false)

  const { Translator } = await import('chrome://global/content/translations/Translator.mjs')
  const [{ sourceLanguages, targetLanguages }, from] = await Promise.all([lazy.TranslationsParent.getSupportedLanguages(), languageOf(words)])
  const to = await lazy.TranslationsParent.getTopPreferredSupportedToLang({ excludeLangTags: [from] })
  if (closed.signal.aborted) return

  let translator
  let turn = 0
  const translate = async () => {
    const mine = ++turn
    const [sourceLanguage, targetLanguage] = [...bar.querySelectorAll('select')].map(({ value }) => value)
    enable(false)
    answer.textContent = text.wait
    try {
      translator?.destroy()
      translator = await Translator.create({ languagePair: { sourceLanguage, targetLanguage }, requestTranslationsPort: pair => lazy.TranslationsParent.requestTranslationsPort(pair) })
      const found = await translator.translate(words)
      if (mine !== turn || found === null) return
      answer.textContent = found
      answer.lang = targetLanguage
      enable(true)
    } catch (error) {
      console.error(error)
      if (mine === turn) answer.textContent = text.translationFailed
    }
  }
  bar.append(choice(text.click.from, sourceLanguages, from, translate), icon('arrow-right'), choice(text.click.into, targetLanguages, to ?? language, translate))
  closed.signal.addEventListener('abort', () => translator?.destroy())
  await translate()
}

export const translateWords = words =>
  openWindow(
    { id: 'translation', title: text.work.translate, icon: 'languages', size: { width: 480, height: 420 }, fill: win => fill(win, words.trim().slice(0, LONGEST)) },
    { anew: true },
  )
