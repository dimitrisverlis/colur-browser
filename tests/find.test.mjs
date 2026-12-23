// The card that finds a word on the page and shows every place where it stands.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const FILLER = '<p>Μια ήσυχη παράγραφος χωρίς τίποτα το ιδιαίτερο, μόνο για να έχει η σελίδα ύψος και να χρειάζεται κύλιση για να φτάσει κανείς πιο κάτω.</p>'.repeat(9)
const PAGE = `<!doctype html><title>Page hotel</title><style>body{margin:0;padding:30px 40px;font:17px/1.6 Georgia}.r{text-align:right}</style>
<h1>Τηλέφωνα και ώρες</h1><p class="r">Στα δεξιά γράφει τηλέφωνο</p><p>Για κράτηση καλέστε στο τηλέφωνο του ξενοδοχείου, κάθε μέρα από τις εννέα το πρωί.</p>${FILLER}
<ul><li>Το τηλεφωνο χωρίς τόνο</li><li>Δεύτερο τηλέφωνο για ομάδες</li></ul>${FILLER}<div>σκέτο τηλέφωνο σε div</div><iframe src="/frame" width="500" height="120"></iframe>`

const HELP = `
  const card = () => gBrowser.selectedTab._findBar
  const rows = () => [...card().querySelectorAll('.find-places > button')]
  const count = () => (card()._foundMatches.hidden ? '' : card()._foundMatches.getAttribute('value'))
  const lit = () => rows().findIndex(row => row.hasAttribute('aria-selected'))
  const writes = () => document.activeElement === card()._findField
  const go = async (name, times = 1) => { for (let n = 0; n < times; n++) { await key(name); await wait(300) } await wait(500) }
`

test('finding a word', { timeout: 90_000 }, async t => {
  const browser = await trial(t, { pages: { '/hotel': PAGE, '/frame': '<!doctype html><meta charset="utf-8"><p>Και μέσα στο πλαίσιο ένα τηλέφωνο ακόμα' } })
  await browser.goto(`${browser.web.url}hotel`)
  const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + code), wanted))

  await step(
    'all places are listed with the words around them, and the first one is lit',
    `gBrowser.selectedBrowser.focus(); await key('f', { accelKey: true }); await wait(700); await type('τηλέφωνο'); await wait(800)
     return [rows().length, count(), rows()[1]?.textContent.startsWith('Για κράτηση καλέστε στο τηλέφωνο του ξενοδοχείου'), lit(), writes()]`,
    [6, '1 of 6', true, 0, true],
  )
  await step('it steps aside for a word that would lie under it', `return card().hasAttribute('aside')`, true)
  await step('a press goes straight to the fourth, and the keyboard stays in the field', `await press(rows()[3]); await wait(700); return [count(), lit(), writes()]`, ['4 of 6', 3, true])
  await t.test('the page moved there and the word is chosen', async () => assert.deepEqual(await browser.page(`return [scrollY > 100, getSelection().toString()]`), [true, 'τηλέφωνο']))
  await step('down goes to the next, also into a page inside the page', `await go('KEY_ArrowDown'); const seen = [count(), lit()]; await go('KEY_ArrowDown'); return [...seen, count(), lit()]`, ['5 of 6', 4, '6 of 6', 5])
  await step('up goes back', `await go('KEY_ArrowUp', 2); return [count(), lit()]`, ['4 of 6', 3])
  await step('a press goes into the page inside', `rows()[5].scrollIntoView(); await press(rows()[5]); await wait(700); return [count(), lit()]`, ['6 of 6', 5])
  await step('what is not there is said', `await type('x'); return [card()._findStatusDesc.textContent, rows().length]`, ['Not on this page', 0])
  await step('how exact it searches can be chosen', `await press(card().querySelector('.find-options')); return [...card().querySelectorAll('checkbox')].filter(one => one.checkVisibility()).map(one => one.label)`, ['Only with the same capitals', 'Only with the same accents', 'Only the whole word'])
  await step('Escape closes it, and the page has the keyboard', `await key('KEY_Escape'); await wait(500); return [card().checkVisibility({ opacityProperty: true, visibilityProperty: true }), document.activeElement === gBrowser.selectedBrowser]`, [false, true])
  await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
})
