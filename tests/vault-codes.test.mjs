// One-time codes at the fields of pages, out of the locked file: one field or one for each digit, only for the right site, only after a press, and the square
// code from which somebody has got them.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { skip } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const one = (attributes, title = 'code') => `<!doctype html><title>Page ${title}</title><body style="margin:0"><form action="/in" style="padding:40px"><p style="margin:0"><label>${title === 'code' ? 'Enter it here' : title} <input id="first" ${attributes} style="width:300px;height:30px;display:block"></label></p><button id="go">Go on</button></form>`
const PAGES = {
  '/code': one('autocomplete="one-time-code"'),
  '/greek': one('name="x"', 'Κωδικός επαλήθευσης'),
  '/name': one('name="nickname"', 'Nickname'),
  '/coupon': one('name="coupon_code"', 'Discount code'),
  '/digits': `<!doctype html><title>Page digits</title><body style="margin:0"><form action="/in" style="padding:40px" aria-label="Verification code">${Array.from({ length: 6 }, (_, at) => `<input id="d${at}" maxlength="1" inputmode="numeric" aria-label="Verification code, digit ${at + 1}" style="width:36px;height:30px">`).join('')}</form>
    <script>for (const one of document.querySelectorAll('input')) one.addEventListener('input', () => one.nextElementSibling?.focus())</script>`,
}
const CODES = 'otpauth://totp/Shop:maria?secret=JBSWY3DPEHPK3PXP&issuer=Shop'

const HELP = `
  const system = Services.scriptSecurityManager.getSystemPrincipal()
  const go = async (where, title) => { gBrowser.selectedBrowser.fixupAndLoadURIString(where, { triggeringPrincipal: system }); await until(() => gBrowser.selectedTab.label === 'Page ' + title); await wait(700) }
  const row = words => popup().popupOpen && [...popup().querySelectorAll('.field-row')].find(one => one.checkVisibility() && one.textContent.includes(words))
  const take = async words => { const one = await until(() => row(words) && !row(words).disabled && row(words)); if (!one) throw new Error('No line: ' + words + ' among ' + lines().join(' | ')); await wait(200); await press(one); await wait(500) }
  const plain = value => ({ value }), secret = value => ({ value, isSecret: true })
  const shop = (site, user = 'maria') => ({ fields: { Title: plain('Shop'), UserName: plain(user), Password: secret('first secret'), otp: secret('${CODES}') }, sites: [site], ours: { kind: 'login' } })
  const codeNow = async id => (await vault.ask('code', { id })).code
`

async function start(t) {
  const browser = await begin(t, { pages: PAGES })
  const run = (code, ...args) => browser.run(HELP + code, ...args)
  /** What the page has got, and which code counts by then. One that ends in a moment is not written: the next one comes instead (vault-codes.sys.mjs). */
  const written = async (code, id) => {
    let words
    for (const end = Date.now() + 8000; !(words = await browser.page(code)) && Date.now() < end; ) await new Promise(resolve => setTimeout(resolve, 100))
    return { words, now: await run('return codeNow(args[0])', id) }
  }
  return { ...browser, run, written }
}

test('the code is written after a press, and the page does not hear it before', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound, web, written } = await start(t)
  const seen = await run(
    `${MADE} const [id] = await vault.ask('add', { all: [shop(args[2])] }); await go(args[2] + 'code', 'code'); await press(pageAt(100, 65)); await until(() => lines().length); const shown = lines(), note = row('One-time').textContent
     const hears = [...Array(popup().matchCount).keys()].map(at => popup().mInput.getCommentAt(at) + popup().mInput.getLabelAt(at) + popup().mInput.getValueAt(at)).join(); const { code } = await vault.ask('code', { id }); await take('One-time code'); return { id, code, all: shown, note, hears: hears.includes(code) || /maria/.test(hears) }`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual([seen.all, seen.note, seen.hears], [['One-time code'], 'One-time codefor maria', false])
  const { words, now } = await written(`return document.getElementById('first').value`, seen.id)
  assert.ok([seen.code, now].includes(words), `${words} is neither ${seen.code} nor ${now}`)
  await sound()
})

test('a site with one field for each digit gets one in each', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound, web, written } = await start(t)
  const { id, code } = await run(`${MADE} const [id] = await vault.ask('add', { all: [shop(args[2])] }); await go(args[2] + 'digits', 'digits'); await press(pageAt(55, 55)); const { code } = await vault.ask('code', { id }); await take('One-time code'); return { id, code }`, home, PASSWORD, web.url)
  const { words, now } = await written(`return [...document.querySelectorAll('input')].map(one => one.value).join('')`, id)
  assert.ok([code, now].includes(words), `${words} is neither ${code} nor ${now}`)
  await sound()
})

test('only fields for such a code, only the right site, and a locked file opens there', { skip, timeout: 120_000 }, async t => {
  const { home, page, run, sound, web } = await start(t)
  const seen = await run(
    `${MADE} const [mine] = await vault.ask('add', { all: [shop('https://somebody.test')] }); const at = async (where, title) => { await go(args[2] + where, title); await press(pageAt(100, 65)); await wait(700); const shown = lines(); popup().hidePopup(); return shown }
     const other = await at('code', 'code'); await vault.ask('change', { all: [[mine, { sites: [args[2]] }]] }); await until(async () => (await vault.items())[0].sites[0] === args[2])
     const greek = await at('greek', 'Κωδικός επαλήθευσης'), name = await at('name', 'Nickname'), coupon = await at('coupon', 'Discount code')
     await vault.ask('lock'); await until(() => !vault.isOpen()); const locked = await at('code', 'code'), maybe = await at('greek', 'Κωδικός επαλήθευσης'); await go(args[2] + 'code', 'code'); await press(pageAt(100, 65)); await take('Unlock'); await unlock(args[1]); await until(() => lines().includes('One-time code')); return { other, greek, name, coupon, locked, maybe, after: lines() }`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual(seen, { other: [], greek: ['One-time code'], name: [], coupon: [], locked: ['Unlock your passwords'], maybe: [], after: ['One-time code'] })
  assert.equal(await page(`return document.getElementById('first').value`), '')
  await sound()
})

/** The engine's own process for a page can be the one of somebody else. What it says without anybody's hand gives nothing away. */
test('without a press no code and no card goes to a page, whatever it says', { skip, timeout: 90_000 }, async t => {
  const { home, page, run, sound, web } = await start(t)
  await run(
    `${MADE} const [id] = await vault.ask('add', { all: [shop(args[2])] }); await go(args[2] + 'code', 'code'); await press(pageAt(100, 65)); await until(() => lines().length); await wait(3200)
     const actor = gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('CustomCodes'); await actor.onAutoCompleteEntrySelected('CustomCodes:fill', { id }); await wait(600); popup().hidePopup()`,
    home,
    PASSWORD,
    web.url,
  )
  assert.equal(await page(`return document.getElementById('first').value`), '')
  await sound()
})

test('a square code on a page and in a file becomes a key for codes', { skip, timeout: 90_000 }, async t => {
  const rows = readFileSync(path.join(root, 'keys/tests/files/square.txt'), 'utf8').trim().split('\n')
  const size = rows.length + 8
  const dark = rows.flatMap((row, y) => [...row].flatMap((point, x) => (point === '#' ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join('')
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="240" height="240" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${dark}"/></svg>`
  const browser = await begin(t, { pages: { '/': '<!doctype html><title>Page one</title>', '/square': `<!doctype html><title>Page square</title><body style="background:#223">${picture}`, '/none': '<!doctype html><title>Page none</title>' } })
  const run = (code, ...args) => browser.run(HELP + code, ...args)
  const seen = await run(
    `${MADE} await go(args[2] + 'square', 'square'); window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-list') && $('#vault')); await push('Add', card)
     const line = async words => { const one = await until(() => [...document.querySelectorAll('menupopup[open], menupopup')].flatMap(list => [...list.querySelectorAll('menuitem')]).find(item => item.getAttribute('label') === words && item.checkVisibility())); if (!one) throw new Error('No line: ' + words); await wait(200); one.doCommand(); one.closest('menupopup').hidePopup() }
     await line('Page or program'); const form = await until(() => card.querySelector('.vault-form h3') && card.querySelector('.vault-form')); const codes = () => [...form.querySelectorAll('input')].find(one => one.ariaLabel === 'One-time code')
     await push('From a picture with a square code', form); await line('From the page that is open'); await until(() => codes().value); const found = codes().value; codes().value = ''
     await go(args[2] + 'none', 'none'); await push('From a picture with a square code', form); await line('From the page that is open'); await until(() => said()); return { found, says: said(), left: codes().value }`,
    browser.home,
    PASSWORD,
    browser.web.url,
  )
  assert.deepEqual(seen, { found: CODES, says: 'There is no square code in this picture', left: '' })
  await browser.sound()
})
