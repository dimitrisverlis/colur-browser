// Our lists that open with the right button of the mouse. Without a real window, because then what is copied stays in the
// browser and does not replace what a person at this computer has copied.
import assert from 'node:assert/strict'
import { complaints, trial } from './window.mjs'

const HELP = `
  const [base, places, clicker] = args
  const at = selector => { const { left, top } = box(gBrowser.selectedBrowser), r = places[selector]; return [left + r[0] + r[2] / 2, top + r[1] + r[3] / 2] }
  const until = async (test, ms = 4000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const right = async target => { await press(target, { button: 2 }); await until(list); await wait(200) }
  const lines = () => [...list().querySelectorAll('.click-tile, .click-line')]
  const names = () => lines().map(line => line.label)
  const pick = async name => {
    const line = lines().find(one => one.label === name)
    if (!line) throw new Error('No line ' + name + ' in ' + names().join(', '))
    list().activateItem(line)
    await wait(500)
  }
  const copied = () => {
    const parcel = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable), found = {}
    parcel.init(null)
    parcel.addDataFlavor('text/plain')
    Services.clipboard.getData(parcel, Ci.nsIClipboard.kGlobalClipboard, window.browsingContext.currentWindowContext)
    parcel.getTransferData('text/plain', found)
    return found.value.QueryInterface(Ci.nsISupportsString).data
  }
  const said = () => $('#toast:not([hidden]) > span:not(.glass-icon)')?.textContent ?? null
  const now = () => gBrowser.currentURI.spec.replace(base, '/')
  const arrived = address => until(() => now() === address)
  /** A busy computer needs longer for a page than an idle one. The engine hears no press on a page that it has not drawn yet. */
  const loaded = async () => { const all = await until(() => tabs().every(tab => tab.label.startsWith('Page')), 20000); await wait(400); return all }
`

/** Opens the browser for steps of a test. Each of them starts with one page, whose address is `at`. In its code stand
 * `at('…')` for a place on this page and `args` for what is given here as `more`. */
export async function rightButton(t, { pages = {}, settings = {}, more = [] } = {}) {
  const browser = await trial(t, { visible: false, pages, settings })
  const base = browser.web.url
  await browser.hands(`for (const tab of tabs().slice(1)) gBrowser.removeTab(tab, { animate: false })`)

  const step = (name, code, wanted, { at = '/', select } = {}) =>
    t.test(name, async () => {
      await browser.goto(base + at.slice(1))
      if (select) await browser.page(`getSelection().selectAllChildren(document.querySelector(${JSON.stringify(select)}))`)
      const places = {}
      for (const [, selector] of code.matchAll(/at\('([^']+)'\)/g)) {
        places[selector] = JSON.parse(await browser.page(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify([r.left, r.top, r.width, r.height])`))
      }
      try {
        assert.deepEqual(await browser.hands(HELP + code, base, places, ...more), wanted)
      } finally {
        await browser.hands(
          `for (const open of all('menupopup')) if (open.state === 'open') open.hidePopup()
           for (const tab of tabs().slice(1)) gBrowser.removeTab(tab, { animate: false })
           for (const close of all('.glass-window .glass-close')) close.click()
           await wait(100)`,
        )
      }
    })
  const end = () => t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
  return { step, end }
}
