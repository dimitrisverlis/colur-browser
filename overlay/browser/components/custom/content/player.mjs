/* Reads a page aloud, from a small bar with large buttons. The bar also shows the sentence it is at, unless the page
 * does that itself: in the reading view the words are marked where they stand. */

import { icon, make, pictureButton } from './make.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { uriOf } from './uri.mjs'
import { chooseVoice, nextSpeed, speed, voiceOf, voicesFor, words as voiceWords } from './voices.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  LanguageDetector: 'resource://gre/modules/translations/LanguageDetector.sys.mjs',
})

const TOLD = 'custom.aloud.told'

let current
/** Finding the words and the voices takes a moment. Whoever presses once more meanwhile wants only one voice. */
let turn = 0
/** What speaks now, if anything does. */
export const player = () => current

async function languageOf(parts, lang) {
  const found = await lazy.LanguageDetector.detectLanguage(parts.join(' ').slice(0, 2000)).catch(() => null)
  return found?.confident ? found.language : lang?.split('-')[0] || found?.language || language
}

class Player {
  #at = 0
  #left = new AbortController()

  /** `sentences` holds { words, part, from }, `page` is the actor of a page that marks what is said. */
  constructor({ sentences, first, tongue, voices, browser, page }) {
    Object.assign(this, { sentences, tongue, voices, browser, page, voice: voiceOf(tongue, voices) })
    this.#at = Math.max(0, sentences.findIndex(({ part }) => part >= first))
    this.words = make('p')
    this.pauseButton = pictureButton('pause', text.pause, () => this.toggle(), { className: 'glass-control aloud-main' })
    this.speed = make('span')
    const speedButton = make('button', { type: 'button', className: 'glass-button', title: text.speed, on: { click: () => this.nextSpeed() } }, make('span', { className: 'aloud-word' }, `${text.speed} `), this.speed)
    this.bar = make(
      'section',
      { id: 'aloud', className: 'own', role: 'region', 'aria-label': text.work.aloud },
      pictureButton('skip-back', text.sentenceBack, () => this.go(-1)),
      this.pauseButton,
      pictureButton('skip-forward', text.sentenceOn, () => this.go(1)),
      this.words,
      speedButton,
      voices.length > 1 ? pictureButton('user-round', voiceWords.voice, event => this.#chooseVoice(event)) : null,
      pictureButton('x', text.close, () => this.close()),
    )
    document.getElementById('tabbrowser-tabbox').append(this.bar)
    this.#listen()
    this.#showSpeed()
    this.#showPlace()
  }

  #listen() {
    const { signal } = this.#left
    window.addEventListener('unload', () => this.close(), { signal })
    if (!this.browser) return
    const { tabContainer } = gBrowser
    tabContainer.addEventListener('TabSelect', () => this.#showPlace(), { signal })
    tabContainer.addEventListener('TabClose', ({ target }) => target.linkedBrowser === this.browser && this.close(), { signal })
    // Whoever goes to another page does not want to hear this one any more. Between a page and its text it goes on.
    const address = uriOf(this.browser).specIgnoringRef
    const listener = { onLocationChange: (browser, progress) => progress.isTopLevel && browser === this.browser && this.#moved(address) }
    gBrowser.addTabsProgressListener(listener)
    signal.addEventListener('abort', () => gBrowser.removeTabsProgressListener(listener))
  }

  #moved(address) {
    if (uriOf(this.browser).specIgnoringRef !== address) this.close()
    else if (this.page?.manager !== this.browser.browsingContext.currentWindowGlobal) {
      this.page = null
      this.#showPlace()
    }
  }

  /** The bar is small while the page in front shows the words itself. */
  #showPlace() {
    this.bar.toggleAttribute('small', Boolean(this.page) && this.browser === gBrowser.selectedBrowser)
  }

  #mark(more) {
    if (!this.page?.manager?.isCurrentGlobal) return
    const { part, from, words } = this.sentences[this.#at] ?? {}
    this.page.sendAsyncMessage('mark', words ? { part, from, to: from + words.length, ...more } : null)
  }

  #showSpeed() {
    this.speed.textContent = `${new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(speed())}×`
  }

  nextSpeed() {
    nextSpeed()
    this.#showSpeed()
    if (!this.paused) this.play()
  }

  #chooseVoice(event) {
    chooseVoice(event, { tongue: this.tongue, voices: this.voices, now: this.voice }, voice => {
      this.voice = voice
      this.play()
    })
  }

  #showPause() {
    this.pauseButton.replaceChildren(icon(this.paused ? 'play' : 'pause'))
    this.pauseButton.title = this.pauseButton.ariaLabel = this.paused ? text.resume : text.pause
  }

  /** Always from the beginning of the sentence, so that nothing is heard by half. */
  play({ isPressed = true } = {}) {
    const sentence = this.sentences[this.#at]
    speechSynthesis.cancel()
    if (!sentence) {
      this.close()
      return
    }
    this.paused = false
    this.#showPause()
    this.words.textContent = sentence.words
    this.#mark({ isPressed })
    const speech = new SpeechSynthesisUtterance(sentence.words)
    speech.voice = this.voice
    speech.lang = this.voice.lang
    speech.rate = speed()
    speech.onboundary = ({ name, charIndex: at, charLength: length }) => {
      if (name === 'word' && length && this.speech === speech && !this.paused) this.#mark({ word: { at, length } })
    }
    speech.onend = () => {
      if (this.speech !== speech || this.paused) return
      this.#at += 1
      this.play({ isPressed: false })
    }
    this.speech = speech
    speechSynthesis.speak(speech)
  }

  pause() {
    this.paused = true
    this.#showPause()
    speechSynthesis.cancel()
  }

  toggle() {
    if (this.paused) this.play()
    else this.pause()
  }

  go(by) {
    this.#at = Math.max(0, Math.min(this.#at + by, this.sentences.length - 1))
    this.play()
  }

  /** To the sentence that has this letter of this paragraph. */
  goTo(part, at) {
    const found = this.sentences.findLastIndex(sentence => sentence.part === part && sentence.from <= at)
    if (found >= 0) this.go(found - this.#at)
  }

  close() {
    this.speech = null
    speechSynthesis.cancel()
    this.#at = this.sentences.length
    this.#mark()
    this.#left.abort()
    this.bar.remove()
    if (current === this) current = null
  }
}

/** What the page in front says, or what is selected in it. */
async function pageWords() {
  const browser = gBrowser.selectedBrowser
  const page = browser.browsingContext.currentWindowGlobal.getActor('CustomPage')
  const found = await page.sendQuery('read').catch(error => console.error(error))
  return { ...found, browser, page: found?.marks ? page : null }
}

/** One after the other, with the place of each in its paragraph. */
function sentencesOf(parts, tongue) {
  const splitter = new Intl.Segmenter(tongue, { granularity: 'sentence' })
  return parts.flatMap((words, part) =>
    [...splitter.segment(words)]
      .map(({ segment, index }) => ({ words: segment.trim(), part, from: index + segment.length - segment.trimStart().length }))
      .filter(sentence => sentence.words),
  )
}

/** Reads these words aloud, or the page in front. */
export async function readAloud({ words } = {}) {
  current?.close()
  const mine = ++turn
  const { parts = [], lang, first = 0, browser, page } = words ? { parts: words.split(/\n+/) } : await pageWords()
  if (mine !== turn) return
  if (!parts.length) {
    say(text.nothingToRead, { picture: 'volume-x' })
    return
  }
  const tongue = await languageOf(parts, lang)
  const voices = await voicesFor(tongue)
  if (mine !== turn) return
  if (!voices.length) {
    const name = new Intl.DisplayNames(language, { type: 'language' }).of(tongue)
    say(`${text.noVoice} ${name}`, { picture: 'volume-x' })
    return
  }
  current = new Player({ sentences: sentencesOf(parts, tongue), first, tongue, voices, browser, page })
  current.play()
  // Nobody would try this by themselves, so everybody hears of it once.
  if (page && !Services.prefs.getBoolPref(TOLD, false)) {
    Services.prefs.setBoolPref(TOLD, true)
    say(voiceWords.pressToo, { picture: 'hand' })
  }
}
