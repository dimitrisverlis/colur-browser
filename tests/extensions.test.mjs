// Firefox extensions from Mozilla's add-on site must install and run.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { launch } from './lib/browser.mjs'
import { site } from './lib/site.mjs'

const popular = ['ublock-origin', 'bitwarden-password-manager', 'darkreader', 'privacy-badger17', 'sponsorblock']

test('five popular extensions install and start', { timeout: 180_000 }, async t => {
  const browser = await launch()
  t.after(() => browser.close())
  const installed = await browser.chrome(
    `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
     return Promise.all(args[0].map(async slug => {
       const url = 'https://addons.mozilla.org/firefox/downloads/latest/' + slug + '/latest.xpi'
       const install = await AddonManager.getInstallForURL(url, { telemetryInfo: { source: 'test' } })
       const addon = await install.install()
       return { name: addon.name, version: addon.version, active: addon.isActive, signed: addon.signedState }
     }))`,
    popular,
  )
  for (const addon of installed) t.diagnostic(`${addon.name} ${addon.version}`)
  assert.equal(installed.length, popular.length)
  // 2 = signed by Mozilla's add-on site.
  assert.ok(installed.every(addon => addon.active && addon.signed === 2))
})

test('uBlock Origin really blocks advertising', { timeout: 180_000 }, async t => {
  const adverts = [
    'https://static.criteo.net/js/ld/ld.js',
    'https://static.ads-twitter.com/uwt.js',
    'https://cdn.taboola.com/libtrc/unip/1/tfa.js',
    'https://bat.bing.com/bat.js',
  ]
  const web = await site({
    '/': `<!doctype html><title>ads</title><script>const seen = []</script>
      ${adverts.map(url => `<script async src="${url}" onload="seen.push('loaded')" onerror="seen.push('blocked')"></script>`).join('\n')}
      <script>addEventListener('load', () => document.title = seen.sort().join(' '))</script>`,
  })
  const browser = await launch()
  t.after(async () => {
    await browser.close()
    await web.close()
  })
  const visit = async () => {
    await browser.goto(web.url)
    return browser.page(`for (let i = 0; i < 100 && document.title === 'ads'; i++) await new Promise(r => setTimeout(r, 100))
      return document.title`)
  }
  assert.equal(await visit(), 'loaded loaded loaded loaded', 'without the extension the adverts load')
  await browser.chrome(`
    const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
    const url = 'https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi'
    await (await AddonManager.getInstallForURL(url, { telemetryInfo: { source: 'test' } })).install()`)
  let now
  // The extension needs a few seconds to load its lists the first time.
  for (let i = 0; i < 20 && !/^blocked blocked blocked blocked$/.test(now); i++) {
    await new Promise(resolve => setTimeout(resolve, 1000))
    now = await visit()
  }
  assert.equal(now, 'blocked blocked blocked blocked')
})
