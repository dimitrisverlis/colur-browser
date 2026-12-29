// What a shared page or screen costs (patches/screen-share.patch): nothing goes out while nothing changes, no picture is larger than it may be, and none comes
// more often than the page has asked for. The engine that Mozilla has compiled knows nothing of this.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { trial } from './lib/window.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const PAGE = '<!doctype html><title>Page shared</title><style>body { margin: 0; background: #fff }</style><body><script src="chrome://custom/content/trial/stage.js"></script>'
const UNCHANGED = 'media.webrtc.capture.skip-unchanged'
const MOST = 'media.webrtc.capture.max-short-side'

// The desktop that nobody sees on Windows cannot be shared, but a page on it can. On Linux there is a whole screen in memory.
const SOURCES = process.platform === 'win32' ? ['browser'] : ['browser', 'screen']
const SETTINGS = {
  'media.navigator.permission.disabled': true,
  'media.getusermedia.browser.enabled': true,
  // Since macOS 14 a window of the system asks which screen somebody means, and nobody is there to answer.
  'media.getdisplaymedia.screencapturekit.picker.enabled': false,
}

/** So many pictures a second at most while nothing of ours moves. On the screen of a Mac other things are never quite still, and three were seen. */
const FEW = { browser: 2.5, screen: process.platform === 'darwin' ? 4.5 : 2.5 }

for (const source of SOURCES) {
  test(`sharing: ${source}`, { timeout: 120_000, skip: process.env.BUILD === 'quick' && 'only our own engine does this' }, async t => {
    const browser = await trial(t, { pages: { '/shared': PAGE }, settings: SETTINGS })
    await browser.goto(`${browser.web.url}shared`)
    const ask = async (name, ...words) => {
      const { value, error } = JSON.parse(await browser.page('return (window.wrappedJSObject ?? window).answer(args[0], args[1])', name, JSON.stringify(words)))
      if (error) throw new Error(error)
      return value
    }
    const set = settings => browser.hands(`for (const [name, value] of Object.entries(args[0])) typeof value === 'number' ? Services.prefs.setIntPref(name, value) : Services.prefs.setBoolPref(name, value); await wait(300)`, settings)
    /** A page has to be pressed before it may ask for the screen. */
    const call = async how => {
      await browser.hands(`const { left, top } = box(gBrowser.selectedBrowser); await press([left + 300, top + 300]); await press([left + 300, top + 300])`)
      await ask('call', { source, rate: 10, ...how })
      await wait(3000)
    }
    /** So many pictures went out in each second. */
    const perSecond = async (seconds = 5) => {
      const [before, at] = [await ask('sent'), Date.now()]
      await wait(seconds * 1000)
      return ((await ask('sent')).pictures - before.pictures) / ((Date.now() - at) / 1000)
    }

    await t.test('while nothing changes about one picture a second goes out, and all of them as soon as something moves', async () => {
      await call({ moves: false })
      const still = await perSecond()
      // A busy computer gets to fewer, but never to none.
      assert.ok(still > 0.15 && still < FEW[source], `still: ${still}`)
      await ask('circle')
      await wait(700)
      const moving = await perSecond()
      assert.ok(moving > 5 && moving < 14, `moving: ${moving}`)
      await ask('rest')
      await wait(2500)
      const again = await perSecond()
      assert.ok(again < FEW[source], `still again: ${again}`)
      await ask('clear')
    })

    await t.test('no picture is larger than it may be, and its shape stays', async () => {
      await call({ moves: true })
      const [width, height] = (await ask('sent')).size.split('x').map(Number)
      await ask('clear')
      await set({ [MOST]: 360 })
      await call({ moves: true })
      const [less, low] = (await ask('sent')).size.split('x').map(Number)
      assert.ok(Math.min(less, low) <= 360 && Math.min(less, low) > 300, `${less}x${low}`)
      assert.ok(Math.abs(less / low - width / height) < 0.05, `${width}x${height} became ${less}x${low}`)
      await ask('clear')
      await set({ [MOST]: 0 })
    })

    await t.test('without our change all pictures go out', async () => {
      await set({ [UNCHANGED]: false })
      await call({ moves: false })
      const all = await perSecond()
      assert.ok(all > 5, `${all}`)
      await ask('clear')
    })
  })
}
