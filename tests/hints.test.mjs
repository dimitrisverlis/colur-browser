// What shows itself while the mouse rests on something: where a link leads, what a button is called, what a page looks like.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

const LINKS = {
  same: '/ellada/ekloges-2027?id=5',
  away: 'https://www.nbg.gr/el/idiwtes/kartes',
  trick: 'https://nbg.gr.ibank-login.secure-pages.co.uk/login?next=%CE%BA%CE%B1%CE%BB%CE%B7%CE%BC%CE%AD%CF%81%CE%B1',
  here: '#end',
  mail: 'mailto:info@example.com?subject=x',
  phone: 'tel:+302101234567',
  run: 'javascript:void(0)',
  greek: 'https://xn--mxadglfwep7amk6b.xn--qxam/x',
}
const PAGE = `<!doctype html><title>Page news</title><style>body{padding:30px;font:20px Georgia}a{display:inline-block;margin:6px 0}</style><h1>News</h1>
${Object.entries(LINKS).map(([id, address]) => `<a id="${id}" href="${address}">${id}</a>`).join('<br>')}<p id="tip" title="${'This explains something of the page. '.repeat(5)}">Words with an explanation</p><p style="height:2000px">`

const HELP = `
  const [spot] = args
  const inPage = ([x, y]) => { const { left, top } = box(gBrowser.selectedBrowser); return [left + x, top + y] }
  const rest = async (to, ms) => { mouse('mousemove', [to[0] - 3, to[1]]); await wait(60); mouse('mousemove', to); await wait(ms) }
  const away = async () => { mouse('mousemove', inPage([600, 16])); await wait(420) }
  const card = () => $('.link-card')
  const picture = () => card().querySelector('.glass-icon')?.style.getPropertyValue('--icon').match(/([\\w-]+)\\.svg/)?.[1]
  const shown = () => !$('#statuspanel').hidden && !$('#statuspanel').hasAttribute('inactive')
  const tips = () => all('tooltip').filter(one => one.state === 'open')
`

for (const place of ['side', 'top']) {
  test(`hints, with the pages at the ${place}`, { timeout: 90_000 }, async t => {
    const browser = await trial(t, { pages: { '/news': PAGE }, settings: { 'sidebar.verticalTabs': place === 'side', 'network.proxy.allow_hijacking_localhost': true, 'general.autoScroll': true, 'middlemouse.paste': false } })
    await browser.goto(`${browser.web.url}news`)
    const spotOf = async (selector, x) =>
      JSON.parse(await browser.page(`const r = document.querySelector('${selector}').getBoundingClientRect(); return JSON.stringify([${x ? `r.left + ${x}` : 'r.left + r.width / 2'}, r.top + r.height / 2])`))
    const link = (name, id, code, wanted) =>
      t.test(name, async () => assert.deepEqual(await browser.hands(`${HELP} await away(); await rest(inPage(spot), 500); return ${code}`, await spotOf(`#${id}`)), wanted))
    const step = (name, code, wanted) => t.test(name, async () => assert.deepEqual(await browser.hands(HELP + code), wanted))

    await link('a link on the same site', 'same', `[shown(), card().textContent, picture()]`, [true, '127.0.0.1/ellada/ekloges-2027?id=5', 'link'])
    await link('a link to another site', 'away', `[card().textContent, card().querySelector('strong').textContent, picture()]`, ['nbg.gr/el/idiwtes/kartes', 'nbg.gr', 'external-link'])
    await link('a link that only looks like the bank', 'trick', `[card().querySelector('strong').textContent, card().textContent]`, ['secure-pages.co.uk', 'nbg.gr.ibank-login.secure-pages.co.uk/login?next=καλημέρα'])
    await link('another place on the page', 'here', `card().textContent`, 'Another place on this page')
    await link('an email address', 'mail', `[card().textContent, picture()]`, ['info@example.com', 'mail'])
    await link('a telephone', 'phone', `[card().textContent, picture()]`, ['+302101234567', 'phone'])
    await link('a link that leads nowhere', 'run', `card().hidden`, true)
    await link('a Greek name in Greek letters', 'greek', `/^[α-ω]+\\.ελ\\/x$/.test(card().textContent)`, true)
    await step('nothing after the mouse left', `await away(); await wait(500); return shown()`, false)
    await t.test('an explanation of the page', async () => assert.equal(await browser.hands(`${HELP} await away(); await rest(inPage(spot), 1100); return tips().length`, await spotOf('#tip', 60)), 1))
    await step('the name of a button of ours', `await away(); await rest(middle($('#open-history')), 1100); return tips().map(one => one.textContent.trim() || one.label)`, [`History`])
    await step(
      'the sign of the middle button, with which a page can be pulled along',
      `await press(inPage([700, 300]), { button: 1 }); await wait(400); const sign = $('#autoscroller'), { backgroundImage, borderRadius } = getComputedStyle(sign.shadowRoot.querySelector('[part=content]'))
       const seen = [sign.state, backgroundImage.includes('/custom/content/icons/move-vertical.svg'), borderRadius]; sign.hidePopup(); await wait(200); return seen`,
      // Where the system puts no windows together, as on a Linux without a desktop, it cannot be round.
      ['open', true, process.platform === 'linux' ? '0px' : '100%'],
    )
    await step(
      'what a page looks like',
      `await away(); await rest(middle(tabs()[2]), 1600); const preview = $('#tab-preview-panel'); return [preview.state, preview.querySelector('.tab-preview-title').textContent, preview.querySelectorAll('canvas').length]`,
      ['open', 'Page three', 1],
    )
    await step(
      'how much memory it takes, and that a page asleep takes none',
      `const memory = () => $('#tab-preview-panel .tab-memory').textContent
       await away(); await rest(middle(tabs()[2]), 1200); const awake = /^Memory \\(RAM\\): \\d+([.,]\\d)? MB$/.test(memory())
       await away(); await gBrowser.explicitUnloadTabs([tabs()[2]]); await rest(middle(tabs()[2]), 1200); return [awake, memory()]`,
      [true, 'Asleep, takes no memory'],
    )
    await step(
      'the group that an extension has put it in, with a line beside each of its pages',
      `await away(); const [, tab] = tabs(); const line = () => { const { backgroundColor, width } = getComputedStyle(tab, '::before'); return [backgroundColor, width] }
       const probe = document.createElement('i'); probe.style.color = 'var(--tone-amber)'; document.body.append(probe); const amber = getComputedStyle(probe).color; probe.remove()
       const name = () => { const one = $('#tab-preview-panel .tab-group-name'); return one.checkVisibility() ? one.textContent : null }
       const group = gBrowser.addTabGroup([tab], { label: 'Helper', color: 'orange' })
       const [color, width] = line()
       await rest(middle(tab), 1100); const said = name()
       await away(); await rest(middle(tabs()[0]), 1100); const other = name()
       group.ungroupTabs(); await wait(100)
       return [color === amber, width, said, other, line()[1]]`,
      [true, '2px', 'Group: Helper', null, 'auto'],
    )
    await t.test('nothing went wrong on the way', async () => assert.deepEqual(await complaints(browser), []))
  })
}

// Pages of one site often run in one program. Then its memory belongs to all of them, and the card says so.
test('pages that share their memory', { timeout: 60_000 }, async t => {
  const browser = await trial(t, { settings: { 'dom.ipc.processCount.webIsolated': 1 } })
  const found = await browser.hands(`${HELP} await rest(middle(tabs()[1]), 1400); const said = $('#tab-preview-panel .tab-memory small')?.textContent
    // From one page to the next. Nothing on the card may move meanwhile.
    const heights = new Set(), preview = $('#tab-preview-panel'), watch = setInterval(() => heights.add(Math.round(preview.getBoundingClientRect().height)), 4)
    await rest(middle(tabs()[2]), 700); clearInterval(watch)
    // Away and back six times, before the number was there. After that it is still asked for only once each time, and not six times.
    let count = 0; const watcher = new MutationObserver(() => count++); watcher.observe(preview.querySelector('.tab-memory'), { childList: true })
    for (let i = 0; i < 6; i++) { for (const name of ['TabHoverEnd', 'TabHoverStart']) tabs()[2].dispatchEvent(new CustomEvent(name, { bubbles: true })); await wait(3) }
    // It is asked for anew every few seconds, so this does not last longer on a slow computer.
    await new Promise(resolve => setTimeout(resolve, 5000)); watcher.disconnect()
    return [said, preview.querySelector('.tab-preview-title').textContent, heights.size, count <= 9]`)
  assert.deepEqual(found, ['together with 2 other pages', 'Page three', 1, true])
  assert.deepEqual(await complaints(browser), [])
})
