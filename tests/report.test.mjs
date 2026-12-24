// Telling the maker that something went wrong: only what stands in the window is sent, and only with a press.
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { complaints, trial } from './lib/window.mjs'

/** Somebody who takes the reports, on this computer only. */
async function receiver() {
  const got = []
  let isBroken = false
  const server = http.createServer(async (request, response) => {
    const body = await new Response(request, { headers: request.headers, duplex: 'half' }).formData().catch(() => null)
    if (isBroken || !body) {
      response.writeHead(503).end()
      return
    }
    const picture = body.get('picture')
    got.push({ report: JSON.parse(body.get('report')), picture: picture && Buffer.from(await picture.arrayBuffer()), cookies: request.headers.cookie, from: request.headers.referer })
    response.writeHead(204).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { got, address: `http://127.0.0.1:${server.address().port}/`, close: () => server.close(), break: yes => (isBroken = yes) }
}

test('reporting a problem', { timeout: 60_000 }, async t => {
  const desk = await receiver()
  t.after(() => desk.close())
  const browser = await trial(t, { settings: { 'custom.report.address': desk.address } })
  const HELP = `
    const send = () => $('#report footer .primary')
    const field = selector => $('#report ' + selector)
    const write = (element, words) => { element.value = words; element.dispatchEvent(new Event('input', { bubbles: true })) }
    const until = async test => { for (let n = 0; n < 80; n++) { const value = test(); if (value) return value; await wait(100) } }
  `
  const run = code => browser.hands(HELP + code)

  await t.test('it opens from the settings, and nothing can be sent before something is written', async () => {
    const seen = await run(`openPreferences(); await wait(400); $('.set-nav [data-section="help"]').click(); await wait(300)
      const row = all('.set-pane .set-row').find(one => one.textContent.includes('Is something wrong?')); row.querySelector('button').click(); await wait(400)
      const before = send().disabled
      write(field('textarea'), 'The button does nothing'); await wait(50)
      return { open: Boolean($('#report')), before, after: send().disabled }`)
    assert.deepEqual(seen, { open: true, before: true, after: false })
  })

  await t.test('when it cannot be sent, nothing that was written is lost', async () => {
    desk.break(true)
    const seen = await run(`send().click(); const problem = await until(() => !field('.report-problem').hidden && field('.report-problem').textContent); return { problem, words: field('textarea').value, again: !send().disabled }`)
    desk.break(false)
    assert.match(seen.problem, /still here/)
    assert.deepEqual([seen.words, seen.again], ['The button does nothing', true])
  })

  await t.test('only what the person added is sent', async () => {
    const seen = await run(`send().click(); await until(() => !$('#report')); await wait(200); return $('#toast > span:not(.glass-icon)').textContent`)
    assert.equal(seen, 'We have sent it. Thank you.')
    const [{ report, picture, cookies, from }] = desk.got
    const { facts, ...rest } = report
    assert.deepEqual(rest, { kind: 'page', words: 'The button does nothing', email: '', address: null })
    assert.deepEqual(Object.keys(facts), ['Version', 'Computer', 'Graphics card', 'Language'])
    assert.deepEqual([picture, cookies, from], [null, undefined, undefined])
  })

  await t.test('a picture and the address go along when they are added, and what was covered is black', async () => {
    const seen = await run(`
      openPreferences(); await wait(300); all('.set-pane .set-row').find(one => one.textContent.includes('Is something wrong?')).querySelector('button').click(); await wait(400)
      const empty = field('textarea').value
      write(field('textarea'), 'With a picture')
      all('#report .report-picture button').at(-1).click()
      const canvas = await until(() => field('canvas'))
      // Nothing lies on anything else, although there is not enough room for all of it now.
      const places = [...$('#report .report-parts').children].map(box)
      const isTidy = places.every(({ top }, i) => !i || top >= places[i - 1].bottom) && [...$('#report .report-parts').children].every(one => one.scrollHeight <= one.clientHeight + 1)
      canvas.scrollIntoView({ block: 'center' }); await wait(100)
      const r = box(canvas)
      await drag([r.left + 20, r.top + 20], [r.left + 120, r.top + 80])
      const [red, green, blue] = canvas.getContext('2d').getImageData(canvas.width * (60 / r.width), canvas.height * (50 / r.height), 1, 1).data
      const address = [...$('#report').querySelectorAll('[role="switch"]')].at(-1); address.click(); await wait(50)
      send().click(); await until(() => !$('#report'))
      return { empty, isTidy, covered: red + green + blue }`)
    assert.deepEqual(seen, { empty: '', isTidy: true, covered: 0 })
    const { report, picture } = desk.got[1]
    assert.equal(report.address, browser.web.url)
    assert.equal(picture.toString('latin1', 8, 12), 'WEBP')
  })

  await t.test('nothing went wrong on the way', async () => {
    // The report that could not be sent is written down for whoever looks for it.
    assert.deepEqual((await complaints(browser)).filter(one => !one.includes('was not accepted')), [])
  })
})
