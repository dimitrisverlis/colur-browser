// Pictures of our screens on this system, for whoever has no such computer. They lie in logs/pictures.
// Usage: node .github/look.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { trial } from '../tests/lib/window.mjs'

const folder = path.join(root, 'logs', 'pictures')
mkdirSync(folder, { recursive: true })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** What has to be done for each picture, and what puts it back. */
const SCREENS = {
  'window': ['', ''],
  'menu': [`await press('#rail-brand')`, `await key('KEY_Escape')`],
  'history': [`await press('#open-history'); await wait(500)`, `for (const one of all('.glass-window')) one.querySelector('.glass-close, [aria-label="Close"]')?.click()`],
  'settings': [`await press('#open-settings'); await wait(700)`, `for (const one of all('.glass-window')) one.querySelector('.glass-close, [aria-label="Close"]')?.click()`],
  'right-click': [`await press('#tabbrowser-tabbox', { button: 2 }); await wait(500)`, `await key('KEY_Escape')`],
  'narrow': [`await press('#rail-fold'); await wait(500)`, `await press('#rail-fold')`],
  'new-page': [`BrowserCommands.openTab(); await wait(1500)`, `await key('KEY_Escape'); gBrowser.removeCurrentTab()`],
  'whole-screen': [`window.fullScreen = true; await wait(2500)`, `window.fullScreen = false; await wait(1500)`],
}

test('pictures', { timeout: 240_000 }, async t => {
  const browser = await trial(t, { env: process.platform === 'linux' ? { MOZ_GTK_TITLEBAR_DECORATION: 'client' } : {} })
  const about = await browser.hands(`
    const card = Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo), doc = document.documentElement
    const query = name => matchMedia(name).matches
    return { display: Services.env.get('DISPLAY'), system: Services.appinfo.OS + ' ' + Services.sysinfo.getProperty('version'), kind: Services.appinfo.XPCOMABI, draws: card.getFeatures().compositor, card: [card.adapterVendorID, card.adapterDeviceID].join(' '), forms: card.CodecSupportInfo.split('\\n'), memory: Math.round(Services.sysinfo.getProperty('memsize') / 2 ** 30), cores: (await Services.sysinfo.processInfo).cores, avx2: Services.sysinfo.getProperty('hasAVX2'), at: [screenX, screenY], window: [innerWidth, innerHeight, outerWidth, outerHeight], marks: [...doc.attributes].filter(({ name }) => /title|size|solid|chrome|draw/.test(name)).map(({ name, value }) => name + '=' + value), csd: query('(-moz-gtk-csd-available)'), menus: ['widget.macos.native-context-menus', 'widget.macos.native-anchored-menus'].map(name => Services.prefs.getBoolPref(name, null)) }`)
  writeFileSync(path.join(folder, 'about.json'), JSON.stringify(about, null, 1))
  for (const [name, [open, shut]] of Object.entries(SCREENS)) {
    try {
      await browser.hands(open)
      await wait(300)
      writeFileSync(path.join(folder, `${name}.png`), await browser.screenshot('chrome'))
      // The frame, the lists and the glass only show on a picture of the whole screen.
      const screen = path.join(folder, `${name}-screen.png`)
      if (process.platform === 'darwin') execFileSync('screencapture', ['-x', screen])
      if (process.platform === 'linux') execFileSync('import', ['-window', 'root', '-crop', `${about.window[2] + 40}x${about.window[3] + 40}+${about.at[0] - 20}+${about.at[1] - 20}`, screen], { env: { ...process.env, DISPLAY: about.display } })
      await browser.hands(shut)
      await wait(300)
    } catch (error) {
      writeFileSync(path.join(folder, `${name}.txt`), String(error.stack))
    }
  }
})
