// The browser says no to cookies by itself. The questions here are built like those of real sites.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const HEARD = `const heard = word => () => { document.querySelector('output').textContent = word; question.remove() }`

/** It shows its buttons, and listens to them only a while later. */
const SLOW = `<!doctype html><title>Page slow</title><output>nothing</output>
<script>
  const question = document.createElement('div')
  question.className = 'fc-consent-root'
  question.innerHTML = '<p>We value your privacy</p><button class="fc-cta-consent">Yes</button><button class="fc-cta-do-not-consent">No</button>'
  document.body.append(question)
  ${HEARD}
  setTimeout(() => {
    question.querySelector('.fc-cta-consent').onclick = heard('yes')
    question.querySelector('.fc-cta-do-not-consent').onclick = heard('no')
  }, 900)
</script>`

/** Its buttons stand in a tree of their own, where the page cannot reach them. */
const CLOSED = `<!doctype html><title>Page closed</title><output>nothing</output>
<script>
  const question = document.createElement('aside')
  question.id = 'usercentrics-cmp-ui'
  const inside = question.attachShadow({ mode: 'closed' })
  inside.innerHTML = '<p>We value your privacy</p><button id="accept">Yes</button><button id="deny">No</button>'
  document.body.append(question)
  ${HEARD}
  inside.getElementById('accept').onclick = heard('yes')
  inside.getElementById('deny').onclick = heard('no')
</script>`

/** It asks only once somebody looks at it. */
const PATIENT = SLOW.replace('Page slow', 'Page patient').replace(
  'document.body.append(question)',
  `document.hidden ? document.addEventListener('visibilitychange', () => document.body.append(question), { once: true }) : document.body.append(question)`,
)

/** There is nothing to say no with. */
const NO_CHOICE = SLOW.replace('Page slow', 'Page no choice').replace('<button class="fc-cta-do-not-consent">No</button>', '').replace(/question\.querySelector\('\.fc-cta-do-not-consent'\).*/, '')

test('questions about cookies', { timeout: 60_000 }, async t => {
  const browser = await trial(t, {
    pages: { '/slow': SLOW, '/closed': CLOSED, '/patient': PATIENT, '/no-choice': NO_CHOICE },
    settings: {
      'cookiebanners.bannerClicking.maxTriesPerSiteAndSession': 0,
      'cookiebanners.bannerClicking.timeoutAfterLoad': 1500,
      'cookiebanners.bannerClicking.timeoutAfterDOMContentLoaded': 1500,
    },
  })
  const visit = address => browser.goto(browser.web.url + address)
  /** What the page has heard, once it has heard something or some seconds are over. */
  const heard = () => browser.page(`const said = document.querySelector('output'); for (let n = 0; n < 60 && said.textContent === 'nothing'; n++) await new Promise(r => setTimeout(r, 100)); return said.textContent`)
  /** Our message about it, which comes once the question is gone. */
  const message = () => browser.hands(`for (let n = 0; n < 15 && ($('#toast')?.hidden ?? true); n++) await wait(100); return $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null`)

  // The engine reads its list of questions a moment after the start. On a slow computer the first page is there before that.
  await browser.hands(`for (let n = 0; n < 300 && !Services.cookieBanners.rules.length; n++) await wait(50)`)

  await t.test('no, again and again until the page listens', async () => {
    await visit('slow')
    assert.equal(await heard(), 'no')
  })
  await t.test('the first time, people hear about it', async () => {
    assert.equal(await message(), 'The browser said “no” to cookies for you')
    const opened = await browser.hands(`$('#toast button').click(); await wait(500); const at = $('.set-nav [aria-selected="true"]').dataset.section; $('.glass-close').click(); return at`)
    assert.equal(opened, 'safety')
  })
  await t.test('no, in a tree of its own', async () => {
    await visit('closed')
    assert.equal(await heard(), 'no')
    assert.equal(await message(), null)
  })
  await t.test('no, on a page that was opened behind another one', async () => {
    await browser.hands(`gBrowser.addTrustedTab(args[0]); await wait(4500); gBrowser.selectedTab = gBrowser.tabs.at(-1)`, `${browser.web.url}patient`)
    await browser.send('WebDriver:SwitchToWindow', { handle: (await browser.send('WebDriver:GetWindowHandles')).at(-1), focus: true })
    assert.equal(await heard(), 'no')
  })
  await t.test('never yes', async () => {
    await visit('no-choice')
    assert.equal(await heard(), 'nothing')
  })
  await t.test('nothing at all when it is turned off', async () => {
    await browser.hands(`for (const name of ['', '.privateBrowsing']) Services.prefs.setIntPref('cookiebanners.service.mode' + name, 0)`)
    await visit('slow')
    assert.equal(await heard(), 'nothing')
  })
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
