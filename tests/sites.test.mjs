// Real websites that people in Greece use every day. Needs the internet.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { launch } from './lib/browser.mjs'
import { mouse } from './lib/mouse.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('gov.gr opens, and its sign-in page too', { timeout: 90_000 }, async t => {
  const browser = await launch()
  t.after(() => browser.close())
  await browser.goto('https://www.gov.gr/')
  let page
  for (let i = 0; i < 40 && !(page?.links > 20); i++) {
    page = await browser.page('return { title: document.title, links: document.links.length, text: document.body.innerText.slice(0, 200) }')
    await wait(250)
  }
  t.diagnostic(`${page.title}, ${page.links} links`)
  // On some days it lets in none of the computers of GitHub.
  if (process.env.GITHUB_ACTIONS && /access denied/i.test(page.title)) return t.skip('gov.gr does not let this computer in')
  assert.match(page.title, /gov\.gr/i)
  assert.ok(page.links > 20, 'the page is filled in')

  await browser.goto('https://www1.gsis.gr/oauth2servergov/login')
  const secure = await browser.chrome('return { address: gBrowser.currentURI.spec, secure: !!(gBrowser.securityUI.state & Ci.nsIWebProgressListener.STATE_IS_SECURE) }')
  t.diagnostic(`${secure.address.split('?')[0]} secure: ${secure.secure}`)
  assert.ok(secure.secure)
})

// The computers of GitHub get no films from there: they would have to sign in first.
test('a YouTube video plays', { timeout: 120_000, skip: Boolean(process.env.GITHUB_ACTIONS) }, async t => {
  const browser = await launch({ settings: { 'media.autoplay.default': 0, 'media.volume_scale': '0.0' } })
  t.after(() => browser.close())
  await browser.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  // In Europe YouTube first asks about cookies, a little after the page has opened. We refuse them.
  const refuse = `const button = [...document.querySelectorAll('button')].find(b => /reject all|απόρριψη όλων/i.test((b.ariaLabel ?? '') + b.innerText))
    if (!button) return null
    button.scrollIntoView({ block: 'center', behavior: 'instant' })
    await new Promise(r => setTimeout(r, 300))
    const box = button.getBoundingClientRect()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    // While the question is still opening, its buttons are outside the window.
    return box.width && y > 0 && y < innerHeight ? [x, y] : null`
  const look = `const video = document.querySelector('video')
    if (video?.paused) video.play().catch(() => {})
    const { totalVideoFrames: frames, droppedVideoFrames: dropped } = video?.getVideoPlaybackQuality() ?? {}
    return { seconds: video?.currentTime, width: video?.videoWidth, frames, dropped, title: document.title }`
  let seen
  for (let i = 0; i < 80 && !(seen?.seconds > 4 && seen.frames > 60); i++) {
    const place = await browser.page(refuse).catch(() => null)
    if (place) {
      await browser.send('Marionette:SetContext', { value: 'content' })
      await mouse(browser).click(...place)
      await wait(1500)
    }
    seen = await browser.page(look).catch(() => null)
    await wait(500)
  }
  t.diagnostic(JSON.stringify(seen))
  assert.ok(seen.seconds > 4 && seen.frames > 60, 'the picture moves')
})
