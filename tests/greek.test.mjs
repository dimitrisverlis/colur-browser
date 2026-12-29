// The two things a Greek reader needs most from the engine: reading aloud and translation.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { launch } from './lib/browser.mjs'
import { site } from './lib/site.mjs'

// The voices are those of the system. Linux has none by itself.
test('a Greek voice reads text aloud', { skip: process.platform === 'linux' }, async t => {
  const web = await site({ '/': '<!doctype html><html lang="el"><title>φωνή</title><p>Καλημέρα' })
  const browser = await launch()
  t.after(async () => {
    await browser.close()
    await web.close()
  })
  await browser.goto(web.url)
  const result = await browser.page(`
    const greek = () => speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('el'))
    for (let i = 0; i < 50 && !greek().length; i++) await new Promise(r => setTimeout(r, 100))
    const [voice] = greek()
    if (!voice) return { voices: speechSynthesis.getVoices().map(v => v.name + ' ' + v.lang) }
    const speech = new SpeechSynthesisUtterance('Καλημέρα. Αυτή είναι μια δοκιμή ανάγνωσης.')
    speech.voice = voice
    speech.lang = voice.lang
    speech.volume = 0
    const started = performance.now()
    const end = await new Promise(resolve => {
      speech.onend = () => resolve('end')
      speech.onerror = event => resolve('error: ' + event.error)
      speechSynthesis.speak(speech)
    })
    return { voice: voice.name, end, seconds: (performance.now() - started) / 1000 }`)
  t.diagnostic(JSON.stringify(result))
  assert.equal(result.end, 'end')
  assert.ok(result.seconds > 1, 'it spoke for a believable time')
})

test('an English page is translated into Greek on this computer', { timeout: 180_000 }, async t => {
  const web = await site({
    '/': `<!doctype html><html lang="en"><title>Weather</title>
      <h1>The weather today</h1>
      <p>It will be sunny in the morning, with some clouds in the afternoon. Take a warm jacket with you tonight.</p>
      <p>The boats to the islands leave the harbour every day at eight o'clock.</p>`,
  })
  const browser = await launch()
  t.after(async () => {
    await browser.close()
    await web.close()
  })
  await browser.goto(web.url)
  const greek = await browser.chrome(`
    const { TranslationsParent } = ChromeUtils.importESModule('resource://gre/actors/TranslationsParent.sys.mjs')
    const { languagePairs, targetLanguages } = await TranslationsParent.getSupportedLanguages()
    const actor = gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('Translations')
    actor.translate({ sourceLanguage: 'en', targetLanguage: 'el' }, false)
    return targetLanguages.some(l => l.langTag === 'el')`)
  assert.ok(greek, 'Greek is offered as a target language')
  const text = await browser.page(`
    for (let i = 0; i < 250; i++) {
      const text = document.querySelector('p').textContent
      if (/[\\u0370-\\u03ff]{3}/.test(text)) return document.body.innerText
      await new Promise(r => setTimeout(r, 100))
    }
    return document.body.innerText`)
  t.diagnostic(text.replaceAll('\n', ' | '))
  assert.match(text, /[\u0370-\u03ff]{4}/)
})
