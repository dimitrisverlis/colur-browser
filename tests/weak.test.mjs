// A computer that can do little: films and calls in the forms that cost it least, and windows without glass where no graphics card draws.
// Whatever somebody chooses counts more. Real old computers are not here: a test says what it runs on (weak-computer.sys.mjs).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { engine } from '../scripts/moz.mjs'
import { complaints, trial } from './lib/window.mjs'

const on = computer => ({ settings: { 'custom.computer.test': computer } })

/** Which forms a page is told that it can send. */
const FORMS = `
  const plays = type => MediaSource.isTypeSupported(type)
  const { codecs } = RTCRtpSender.getCapabilities('video')
  const makes = name => codecs.some(({ mimeType }) => mimeType === 'video/' + name)
  return { av1: plays('video/mp4; codecs="av01.0.05M.08"'), vp9: plays('video/webm; codecs="vp9"'), callAv1: makes('AV1'), callVp9: makes('VP9'), callVp8: makes('VP8'), glass: !matchMedia('(prefers-reduced-transparency)').matches }`
const ALL = { av1: true, vp9: true, callAv1: true, callVp9: true, callVp8: true, glass: true }
/** The engine as Mozilla has compiled it sends VP9 all the same where no graphics card decodes the other form (patches/films.patch). */
const isOurs = process.env.BUILD !== 'quick'
const sameForms = (seen, wanted) => assert.deepEqual(isOurs ? seen : { ...seen, vp9: wanted.vp9 }, wanted)

test('a strong computer gets everything', { timeout: 60_000 }, async t => {
  const browser = await trial(t, on('strong'))
  assert.deepEqual(await browser.page(FORMS), ALL)
  assert.equal(await browser.hands(`return document.documentElement.hasAttribute('solid')`), false)
})

test('an old one gets lighter films and calls, as long as nobody wants it otherwise', { timeout: 120_000 }, async t => {
  const browser = await trial(t, on('old'))
  const { hands: chrome, page } = browser
  const choose = (name, value) => chrome(`Services.prefs.setStringPref(args[0], args[1]); await wait(200)`, name, value)

  await t.test('without the two forms that cost most in calls, and without the one that costs most in films', async () => {
    assert.deepEqual(await page(FORMS), { ...ALL, av1: false, callAv1: false, callVp9: false })
    assert.equal(await chrome(`return Services.prefs.getIntPref('media.webrtc.capture.max-short-side')`), 720)
    assert.equal(await chrome(`return document.documentElement.hasAttribute('solid')`), false)
  })

  await t.test('after a film has lost pictures there is a lighter form of it, and the page opens again with one press', async () => {
    const seen = await chrome(`
      gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('CustomFilms').receiveMessage({ name: 'lost' })
      for (let n = 0; n < 40 && !$('#toast:not([hidden])'); n++) await wait(50)
      const words = $('#toast').textContent; await wait(Services.prefs.getIntPref('security.dialog_enable_delay') + 200)
      const loaded = new Promise(resolve => gBrowser.selectedBrowser.addEventListener('pageshow', resolve, { once: true }))
      const button = [...$('#toast').querySelectorAll('button')].find(one => one.textContent === 'Open it again'); await press(button)
      await Promise.race([loaded, wait(5000)]); return words`)
    assert.match(seen, /The video was losing pictures/)
    sameForms(await page(FORMS), { ...ALL, av1: false, vp9: false, callAv1: false, callVp9: false })
  })

  await t.test('whoever wants all of it gets all of it, and whoever wants it light gets that', async () => {
    await choose('custom.films', 'all')
    await choose('custom.calls', 'all')
    assert.deepEqual(await page(FORMS), ALL)
    await choose('custom.films', 'light')
    sameForms(await page(FORMS), { ...ALL, av1: false, vp9: false })
  })
})

test('what this computer really is, is found out without anything going wrong', { timeout: 60_000 }, async t => {
  const browser = await trial(t, on(''))
  const seen = await browser.hands(`
    const { cores } = await Services.sysinfo.processInfo, isIntel = Services.appinfo.XPCOMABI.startsWith('x86')
    await wait(4000)
    return { isOld: isIntel && (!Services.sysinfo.getProperty('hasAVX2') || cores <= 2), isSlow: /software/.test(Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).getFeatures().compositor), av1: Services.prefs.getBoolPref('media.av1.enabled'), solid: document.documentElement.hasAttribute('solid') }`)
  assert.equal(seen.av1, !seen.isOld)
  assert.equal(seen.solid, seen.isSlow)
  assert.deepEqual(await complaints(browser), [])
})

test('pages behind the arrows stay ready, as many as the memory of the computer allows', { timeout: 60_000 }, async t => {
  const page = name => `<!doctype html><title>Behind ${name}</title><p>${name}</p>`
  const names = ['a', 'b', 'c', 'd', 'e']
  const browser = await trial(t, { pages: Object.fromEntries(names.map(name => ['/' + name, page(name)])) })
  const most = await browser.hands(`return Services.prefs.getIntPref('browser.sessionhistory.max_total_viewers')`)
  const gigabytes = await browser.hands(`return Services.sysinfo.getProperty('memsize') / 2 ** 30`)
  assert.equal(most, gigabytes < 12 ? 2 : gigabytes < 24 ? 3 : 4)

  await browser.hands(`Services.prefs.setIntPref('browser.sessionhistory.max_total_viewers', 2)`)
  for (const name of names) await browser.goto(browser.web.url + name)
  const kept = await browser.hands(`await wait(500)
    const { sessionHistory: past } = gBrowser.selectedBrowser.browsingContext
    return Array.from({ length: past.count }, (_, at) => past.getEntryAtIndex(at)).filter(one => one.isInBFCache).map(one => one.title)`)
  assert.deepEqual(kept, ['Behind c', 'Behind d'])
})

// The program for the graphics card goes on with small animations by itself, and the engine as Mozilla has compiled it does so for as long as a page is kept.
test('a page behind the arrows does not keep the computer busy', { timeout: 60_000, skip: process.env.BUILD === 'quick' }, async t => {
  const moves = '<!doctype html><title>Page moves</title><style>@keyframes go{to{transform:translateX(400px)}}div{width:80px;height:80px;background:#0057f5;animation:go 1s infinite alternate}</style><div></div>'
  const browser = await trial(t, { pages: { '/moves': moves, '/still': '<!doctype html><title>Page still</title><p>still' }, settings: { 'security.sandbox.gpu.level': 0 } })
  /** What the painter has done in two seconds, in steps of the processor. */
  const work = () =>
    browser.hands(`
      const painter = async () => { const { threads, children } = await ChromeUtils.requestProcInfo(); return [{ threads }, ...children].flatMap(one => one.threads ?? []).filter(({ name }) => name === 'Renderer').reduce((all, one) => all + one.cpuCycleCount, 0) }
      await wait(1500)
      const before = await painter(); await wait(2000); return (await painter()) - before`)
  await browser.goto(browser.web.url + 'moves')
  const moving = await work()
  await browser.goto(browser.web.url + 'still')
  const still = await work()
  const kept = await browser.hands(`const { sessionHistory: past } = gBrowser.selectedBrowser.browsingContext; return Array.from({ length: past.count }, (_, at) => past.getEntryAtIndex(at)).filter(one => one.isInBFCache).map(one => one.title)`)
  assert.ok(kept.includes('Page moves'), 'it is kept')
  assert.ok(still < moving / 4, `${still} instead of ${moving}`)
  await browser.hands(`gBrowser.goBack(); await wait(500)`)
  assert.equal(await browser.page('return document.title'), 'Page moves')
  assert.ok((await work()) > moving / 2, 'it moves again')
})

test('a strong one can be spared too', { timeout: 60_000 }, async t => {
  const browser = await trial(t, { settings: { 'custom.computer.test': 'strong', 'custom.films': 'light', 'custom.calls': 'light' } })
  sameForms(await browser.page(FORMS), { ...ALL, av1: false, vp9: false, callAv1: false, callVp9: false })
})

test('where no graphics card draws there is no glass, and nothing that is drawn as one with the page', { timeout: 120_000 }, async t => {
  const browser = await trial(t, on('slow'))
  const LOOK = `
    const styles = all('*').map(one => getComputedStyle(one))
    return { solid: document.documentElement.hasAttribute('solid'), blurred: styles.filter(one => !['none', ''].includes(one.getPropertyValue('backdrop-filter'))).length, joined: getComputedStyle($('#tabbrowser-tabbox')).opacity, body: getComputedStyle(document.body).opacity }`
  const open = `await press('#open-history'); await wait(400);`

  await t.test('also while one of our windows lies over the page', async () => {
    const seen = await browser.hands(`${open} const isOpen = Boolean($('.glass-window:not([away])')); ${LOOK.replace('return {', 'return { isOpen,')}`)
    assert.deepEqual(seen, { isOpen: true, solid: true, blurred: 0, joined: '1', body: '1' })
    assert.equal((await browser.page(FORMS)).glass, false)
  })

  await t.test('whoever wants glass all the same gets it', async () => {
    const seen = await browser.hands(`Services.prefs.setBoolPref('custom.glass', true); await wait(400); ${LOOK}`)
    assert.equal(seen.solid, false)
    assert.ok(seen.blurred > 0)
    assert.equal((await browser.page(FORMS)).glass, true)
  })
})

test('it only speaks up when a film really loses pictures', { timeout: 60_000 }, async t => {
  const browser = await trial(t, on('old'))
  /** A film of which so many pictures are gone after a while. */
  const seen = await browser.hands(`
    const { isLosing } = ChromeUtils.importESModule('resource://custom/actors/FilmsChild.sys.mjs', { global: 'current' })
    const ask = ({ all = 400, lost = 0, type = 'video/vp9', isHelped = false, isSeen = true, ...more }) => {
      let at = 0
      return isLosing({ paused: false, playbackRate: 1, getVideoPlaybackQuality: () => (at++ ? { totalVideoFrames: 100 + all, droppedVideoFrames: 9 + lost } : { totalVideoFrames: 100, droppedVideoFrames: 9 }), mozRequestDebugInfo: async () => ({ decoder: { reader: { videoType: type, videoHardwareAccelerated: isHelped } } }), ...more }, () => isSeen, async () => {})
    }
    return Promise.all([ask({ lost: 200 }), ask({ lost: 20 }), ask({ lost: 200, type: 'video/avc' }), ask({ lost: 200, isHelped: true }), ask({ lost: 40, all: 50 }), ask({ lost: 200, playbackRate: 2 }), ask({ lost: 200, paused: true }), ask({ lost: 200, isSeen: false })])`)
  assert.deepEqual(seen, [true, false, false, false, null, null, null, null])
})

test('a film that plays well brings no message', { timeout: 60_000 }, async t => {
  const film = readFileSync(path.join(engine, 'dom/media/test/vp9.webm'))
  const browser = await trial(t, { ...on('old'), pages: { '/film.webm': { type: 'video/webm', body: film }, '/film': '<!doctype html><title>Film</title><video muted autoplay loop width="320" src="/film.webm"></video>' } })
  await browser.goto(`${browser.web.url}film`)
  await new Promise(resolve => setTimeout(resolve, 15_000))
  const seen = await browser.page(`const film = document.querySelector('video'); const { totalVideoFrames: all, droppedVideoFrames: lost } = film.getVideoPlaybackQuality(); return { isPlaying: !film.paused, all: all > 100, few: lost < all / 7 }`)
  const isThere = await browser.hands(`return Boolean($('#toast:not([hidden])')) || Services.prefs.getBoolPref('custom.films.lost', false)`)
  assert.equal(seen.isPlaying, true)
  // On a computer that is busy with other tests it can really lose some. Then it is right to say so.
  if (seen.all && seen.few) assert.equal(isThere, false)
})
