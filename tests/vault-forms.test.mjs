// Cards and addresses out of the locked file in the forms of pages: what a page hears and when, a locked file, keeping what somebody has typed, and the
// way of those that the browser had itself into the file and back.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { skip } from './lib/keys.mjs'
import { forgetKey } from './lib/moving.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'
import { complaints } from './lib/window.mjs'

/** Windows keeps the key to the engine's own cards under a name. That of a test is not that of whoever works here. */
const SECRET = `Test of forms ${process.pid}`

const field = (id, kind) => `<p style="margin:0 0 10px"><input id="${id}" autocomplete="${kind}" style="width:300px;height:30px"></p>`
const page_ = (title, ...fields) => `<!doctype html><title>Page ${title}</title><body style="margin:0"><form action="/in" style="padding:40px">${fields.map(([id, kind]) => field(id, kind)).join('')}<button id="go">Go on</button></form>
  <script>window.seen = []; for (const one of document.querySelectorAll('input')) one.addEventListener('input', () => seen.push(one.id))</script>`
const PAGES = {
  '/pay': page_('pay', ['number', 'cc-number'], ['name', 'cc-name'], ['exp', 'cc-exp'], ['code', 'cc-csc']),
  '/home': page_('home', ['name', 'name'], ['street', 'street-address'], ['zip', 'postal-code'], ['city', 'address-level2'], ['country', 'country'], ['tel', 'tel'], ['mail', 'email']),
  '/in': '<!doctype html><title>Page inside</title>',
  // The name in the page itself, and everything else in a part of it that belongs to somebody else, as in many shops.
  '/shop': `<!doctype html><title>Page shop</title><body style="margin:0"><form style="padding:40px">${field('name', 'cc-name')}<iframe id="part" style="border:0;width:400px;height:200px;display:block"></iframe></form>
  <script>document.getElementById('part').src = \`\${location.origin.replace('127.0.0.1', 'localhost')}/part\`</script>`,
  '/grows': page_('grows', ['name', 'cc-name'], ['exp', 'cc-exp']),
  '/letter': page_('letter', ['name', 'name'], ['mail', 'email']),
  '/part': `<!doctype html><body style="margin:0"><form>${[['number', 'cc-number'], ['code', 'cc-csc']].map(([id, kind]) => field(id, kind)).join('')}</form>`,
}

const HELP = `
  const { OSKeyStore } = ChromeUtils.importESModule('resource://gre/modules/OSKeyStore.sys.mjs'); OSKeyStore.STORE_LABEL = '${SECRET}'
  const { formAutofillStorage: forms } = ChromeUtils.importESModule('resource://autofill/FormAutofillStorage.sys.mjs')
  const { areInEngine } = ChromeUtils.importESModule('resource://custom/vault-forms.sys.mjs')
  const system = Services.scriptSecurityManager.getSystemPrincipal()
  const go = async (where, title) => { gBrowser.selectedBrowser.fixupAndLoadURIString(where, { triggeringPrincipal: system }); await until(() => gBrowser.selectedTab.label === 'Page ' + title); await wait(700) }
  const mine = (from = gBrowser.selectedBrowser.browsingContext) => from.currentWindowGlobal
  // As a page's own process says it that somebody has taken over.
  const lie = (name, data = {}) => mine().getActor('AutoComplete').receiveMessage({ name: 'AutoComplete:' + name, data })
  const row = words => popup().popupOpen && [...popup().querySelectorAll('.field-row')].find(one => one.checkVisibility() && one.textContent.includes(words))
  const take = async words => { const one = await until(() => row(words) && !row(words).disabled && row(words)); if (!one) throw new Error('No line: ' + words + ' among ' + lines().join(' | ')); await wait(200); await press(one); await wait(500) }
  const asks = () => [...document.querySelectorAll('.question button, popupnotification button, .popup-notification-primary-button')].find(one => one.checkVisibility() && /save/i.test(one.textContent + (one.label ?? '')))
  const keep = async () => { const go = await until(asks); if (!go) throw new Error('No question'); await wait(700); await press(go) }
  const plain = value => ({ value }), secret = value => ({ value, isSecret: true })
  const visa = { fields: { Title: plain('My Visa'), UserName: plain('Maria Papa'), Number: secret('4111 1111 1111 1111'), Expiry: plain('07/29'), CVV: secret('737') }, ours: { kind: 'card' } }
  const house = { fields: { Title: plain('Home'), UserName: plain('Maria Papa'), Street: plain('Ermou 1'), PostalCode: plain('10563'), City: plain('Athens'), Country: plain('GR'), Phone: plain('+302101234567'), Email: plain('maria@example.org') }, ours: { kind: 'address' } }
`

async function start(t) {
  const browser = await begin(t, { pages: PAGES })
  t.after(() => forgetKey(browser, SECRET))
  const values = (...ids) => browser.page(`return ${JSON.stringify(ids)}.map(id => document.getElementById(id).value)`)
  return { ...browser, values, run: (code, ...args) => browser.run(HELP + code, ...args) }
}

test('a card is filled in after a press, and before that the page hears nothing of it', { skip, timeout: 90_000 }, async t => {
  const { home, page, run, sound, values, web } = await start(t)
  const seen = await run(
    `${MADE} await vault.ask('add', { all: [visa] }); await go(args[2] + 'pay', 'pay'); await press(pageAt(100, 55)); await until(() => lines().length)
     const words = [...Array(popup().matchCount).keys()].map(at => popup().mInput.getCommentAt(at) + popup().mInput.getLabelAt(at)).join()
     // Each line has a word and a number made at random, and any digits can be in those.
     const hears = /1111|737|Visa|Maria|2029/i.exec(words.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|0\\.\\d+/gi, ''))?.[0] ?? null; return { lines: lines(), note: row('1111').querySelector('small').textContent, hears }`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual(seen, { lines: ['•••• 1111', 'All your cards'], note: 'My Visa  ·  07/29  ·  writes the number and the digits on its back', hears: null })
  assert.deepEqual(await values('number', 'code'), ['', ''])
  await run(`await take('1111')`)
  assert.deepEqual(await values('number', 'name', 'exp', 'code'), ['4111111111111111', 'Maria Papa', '07/2029', '737'])
  assert.ok((await page('return seen')).includes('code'), 'the page hears of it as if somebody had typed')
  await sound()
})

test('while the file is locked a line opens it, and only where there is something', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound, values, web } = await start(t)
  const seen = await run(
    `${MADE} await vault.ask('add', { all: [visa] }); await go(args[2] + 'pay', 'pay'); await press(pageAt(100, 55)); await until(() => lines().length); await vault.ask('lock'); await until(() => !vault.isOpen()); popup().hidePopup()
     await go(args[2] + 'home', 'home'); await press(pageAt(100, 55)); await wait(700); const nothing = lines(); await go(args[2] + 'pay', 'pay'); await press(pageAt(100, 55)); await until(() => lines().length); const locked = lines(); await take('Unlock'); await unlock(args[1])
     await until(() => lines().some(line => line.includes('1111'))); return { nothing, locked, after: lines() }`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual(seen, { nothing: [], locked: ['Unlock, for your cards', 'All your cards'], after: ['•••• 1111', 'All your cards'] })
  assert.deepEqual(await values('number'), [''])
  await sound()
})

test('an address fills in the whole form', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound, values, web } = await start(t)
  const seen = await run(`${MADE} await vault.ask('add', { all: [house] }); await go(args[2] + 'home', 'home'); await press(pageAt(100, 55)); await until(() => lines().length); const shown = lines(); await take('Maria'); return shown`, home, PASSWORD, web.url)
  assert.deepEqual(seen, ['Maria Papa', 'All your addresses'])
  assert.deepEqual(await values('name', 'street', 'zip', 'city', 'country', 'tel', 'mail'), ['Maria Papa', 'Ermou 1', '10563', 'Athens', 'GR', '+302101234567', 'maria@example.org'])
  await sound()
})

test('whatever the process of a page says, a card goes there only after a press on its own line', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound, values, web } = await start(t)
  const nothing = async why => {
    await new Promise(resolve => setTimeout(resolve, 700))
    assert.deepEqual(await values('number', 'code'), ['', ''], why)
  }
  const lines = await run(
    `${MADE} await vault.ask('add', { all: [visa] }); await go(args[2] + 'pay', 'pay'); await press(pageAt(100, 55)); await until(() => lines().length); const real = JSON.parse(popup().mInput.getCommentAt(0)); popup().hidePopup(); await wait(300)
     const { left, bottom, width } = box(gBrowser.selectedBrowser); const rect = { left: mozInnerScreenX + left + 40, top: mozInnerScreenY + 200, width: 300, height: 30 }
     // Two lines that look as if the page had suggested them. The second one leads to the card, and a third one to something that was never offered there.
     const leading = guid => JSON.stringify({ ...real, fillMessageData: { ...real.fillMessageData, profile: { ...real.fillMessageData.profile, guid } } }), town = (label, comment = '') => ({ value: label, label, image: '', style: 'page', comment })
     window.many = [...Array.from({ length: 60 }, (_, at) => town('Town ' + at)), town('The last one', leading(real.fillMessageData.profile.guid))]
     window.forged = (more = {}) => lie('MaybeOpenPopup', { results: [town('Athens'), town('Berlin', leading(real.fillMessageData.profile.guid)), town('Corfu', leading('keys-other'))], rect, dir: 'ltr', inputElementIdentifier: real.fillMessageData.focusElementId, formOrigin: '', selectedIndex: -1, ...more })
     forged(); await until(() => lines().length); return lines()`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual(lines, ['Athens', '•••• 1111'], 'our own words stand there, and nothing for what is made up')
  await run(`await wait(700); hands.synthesizeMouseAtCenter(row('Athens'), {}, window); lie('SetSelectedIndex', { index: 1 }); lie('SelectEntry')`)
  await nothing('a press on another line')
  await run(`popup().hidePopup(); await wait(200); forged(); await wait(900); lie('SetSelectedIndex', { index: 1 }); hands.synthesizeKey('KEY_Enter', {}, window); lie('SelectEntry')`)
  await nothing('Enter, on a line to which nobody has gone')
  await run(`popup().hidePopup(); await wait(200); forged(); hands.synthesizeMouseAtCenter(row('1111'), {}, window); lie('SetSelectedIndex', { index: 1 }); lie('SelectEntry')`)
  await nothing('a press on a line that has just come')
  const under = await run(`popup().hidePopup(); await wait(200); forged({ results: many }); await wait(900)
     // The mouse lies on the last line that is seen, and the page brings the very last one there just when somebody presses.
     const rows = () => [...popup().richlistbox.querySelectorAll('.field-row')], sight = popup().richlistbox.getBoundingClientRect(), shown = rows().filter(one => one.getBoundingClientRect().bottom <= sight.bottom + 1).at(-1), at = [middle(shown)[0], middle(shown)[1]], was = shown.textContent
     mouse('mousemove', at); await wait(300); lie('SetSelectedIndex', { index: 60 }); const last = rows().at(-1).getBoundingClientRect(); mouse('mousedown', at); mouse('mouseup', at); lie('SelectEntry'); return { was, isUnder: last.top <= at[1] && last.bottom >= at[1] }`)
  assert.ok(under.isUnder && /^Town/.test(under.was), JSON.stringify(under))
  await nothing('a press on a line that was brought under the mouse')
  await run(`popup().hidePopup(); await wait(200); await press(pageAt(300, 400)); await press(pageAt(100, 55)); await until(() => row('1111')); await wait(700); await key('KEY_ArrowDown'); await wait(200); await key('KEY_Enter'); await wait(400)`)
  assert.deepEqual(await values('number', 'code'), ['4111111111111111', '737'], 'and with the keys somebody still gets there')
  await sound()
})

test('with the keys nothing is sent by mistake, and a little patience is enough', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound, values, web } = await start(t)
  const early = await run(
    `${MADE} await vault.ask('add', { all: [visa] }); await go(args[2] + 'pay', 'pay'); for (const type of ['mousemove', 'mousedown', 'mouseup']) mouse(type, pageAt(100, 55)); while (!row('1111')) await new Promise(resolve => setTimeout(resolve, 10)); const isLocked = row('1111').disabled
     // Somebody who knows the list presses the arrow and Enter at once.
     for (const name of ['KEY_ArrowDown', 'KEY_Enter']) hands.synthesizeKey(name, {}, window); await wait(500); return { isLocked, page: gBrowser.selectedTab.label, isOpen: popup().popupOpen }`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual(early, { isLocked: true, page: 'Page pay', isOpen: true })
  assert.deepEqual(await values('number', 'code'), ['', ''])
  await run(`await until(() => !row('1111').disabled); await key('KEY_ArrowDown'); await until(() => popup().selectedIndex === 0); await key('KEY_Enter'); await wait(500)`)
  assert.deepEqual(await values('number', 'code'), ['4111111111111111', '737'])
  await sound()
})

test('no trick with an older list, the arrows or the letters in a field gets anything', { skip, timeout: 120_000 }, async t => {
  const { home, run, values, web } = await start(t)
  const nothing = async why => {
    await new Promise(resolve => setTimeout(resolve, 700))
    assert.deepEqual(await values('number', 'code'), ['', ''], why)
  }
  await run(
    `${MADE} await vault.ask('add', { all: [visa] }); await go(args[2] + 'pay', 'pay')
     const place = args[2]; window.fresh = async () => { popup().hidePopup(); await go(place + 'pay', 'pay'); await press(pageAt(100, 55)); await until(() => row('1111') && !row('1111').disabled); await wait(300) }
     window.genuine = () => [0, 1].map(at => ({ value: '', label: popup().mInput.getLabelAt(at), image: '', style: popup().mInput.getStyleAt(at), comment: popup().mInput.getCommentAt(at) }))
     window.reopen = results => { const { left, top } = box(gBrowser.selectedBrowser); lie('MaybeOpenPopup', { results, rect: { left: mozInnerScreenX + left + 40, top: mozInnerScreenY + top + 40, width: 300, height: 30 }, dir: 'ltr', inputElementIdentifier: {}, formOrigin: '', selectedIndex: -1 }) }`,
    home,
    PASSWORD,
    web.url,
  )
  const left = await run(`await fresh(); const at = middle(row('1111')); mouse('mousemove', at); popup().hidePopup(); try { reopen([{ value: '', label: 'a', image: '', style: 'page', comment: '{' }]) } catch {} const there = [...popup().querySelectorAll('.field-row')].map(one => one.textContent); mouse('mousedown', at); mouse('mouseup', at); lie('SelectEntry'); return there`)
  assert.deepEqual(left, ['a'], 'nothing is left of the list before')
  await nothing('a list that nobody can draw')
  await run(`await fresh(); const lines_ = genuine(); await key('KEY_ArrowDown'); await wait(200); if (popup().selectedIndex !== 0) throw new Error('The arrow has led nowhere'); popup().hidePopup(); await wait(200); reopen(lines_); await wait(900); lie('SetSelectedIndex', { index: 0 }); hands.synthesizeKey('KEY_Enter', {}, window); lie('SelectEntry')`)
  await nothing('the arrows have led there in another list')
  // As when the letters above need one more line: nothing is new, and nothing has scrolled.
  await run(`await fresh(); const at = middle(row('1111')), { height } = box(row('1111')); mouse('mousemove', [at[0], at[1] + height]); await wait(300); popup().richlistbox.firstElementChild.style.marginTop = height + 'px'; mouse('mousedown', [at[0], at[1] + height]); mouse('mouseup', [at[0], at[1] + height]); lie('SetSelectedIndex', { index: 0 }); lie('SelectEntry')`)
  await nothing('a line that has moved under the mouse')
  const told = await run(
    `await vault.ask('add', { all: [house] }); await go(args[0] + 'home', 'home'); await press(pageAt(100, 55)); await until(() => row('Maria')); const { focusElementId: elementId } = JSON.parse(popup().mInput.getCommentAt(0)).fillMessageData
     const ask_ = async (searchString, fieldName) => { const [found] = await lie('StartSearch', { searchString, data: [{ actorName: 'FormAutofill', options: { fieldName, elementId } }] }); return found?.records.map(({ guid, ...rest }) => JSON.stringify(rest)) }
     return { typed: [await ask_('M', 'name'), await ask_('X', 'name')], empty: await ask_('', 'name'), mail: await ask_('', 'email') }`,
    web.url,
  )
  assert.deepEqual(told, { typed: [[], []], empty: ['{"name":"•"}'], mail: ['{"email":"•"}'] })
  // What the engine says about all these lies is no complaint of ours.
})

test('a page gets only what its line has said and what it has asked for', { skip, timeout: 90_000 }, async t => {
  const { home, page, run, sound, values, web } = await start(t)
  const note = await run(`${MADE} await vault.ask('add', { all: [visa, house] }); await go(args[2] + 'grows', 'grows'); await press(pageAt(100, 55)); await until(() => row('1111')); return row('1111').querySelector('small').textContent`, home, PASSWORD, web.url)
  assert.equal(note, 'My Visa  ·  07/29')
  // The list is open, and only now the page has fields for the rest.
  await page(`for (const [id, kind] of [['number', 'cc-number'], ['code', 'cc-csc']]) { const one = Object.assign(document.createElement('input'), { id, autocomplete: kind }); one.setAttribute('autocomplete', kind); document.forms[0].prepend(one) }`)
  await run(`await wait(1500); if (!row('1111')) { await press(pageAt(100, 105)) } await take('1111')`)
  const [number, code] = await values('number', 'code')
  const [name] = await values('name')
  assert.ok(!number && !code && ['', 'Maria Papa'].includes(name), JSON.stringify([name, number, code]))
  const sent = await run(
    `const { FormAutofillParent: { prototype: parent } } = ChromeUtils.importESModule('resource://autofill/FormAutofillParent.sys.mjs'); const { sendQuery } = parent; const heard = []
     parent.sendQuery = function (name, data) { if (name === 'FormAutofill:FillFields') heard.push(Object.keys(data.profile).filter(one => data.profile[one]).sort()); return sendQuery.call(this, name, data) }
     await go(args[0] + 'letter', 'letter'); await press(pageAt(100, 55)); await take('Maria'); await until(() => heard.length); parent.sendQuery = sendQuery; return heard`,
    web.url,
  )
  assert.deepEqual(sent, [['email', 'family-name', 'given-name', 'guid', 'name']])
  assert.deepEqual(await values('name', 'mail'), ['Maria Papa', 'maria@example.org'])
  await sound()
})

test('a shop does not hear the number that goes into the part of somebody else', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound, web } = await start(t)
  const sent = await run(
    `${MADE} await vault.ask('add', { all: [visa] }); const { FormAutofillParent: { prototype: parent } } = ChromeUtils.importESModule('resource://autofill/FormAutofillParent.sys.mjs'); const { sendQuery } = parent; const heard = []
     parent.sendQuery = function (name, data) { if (name === 'FormAutofill:FillFields') heard.push([this.browsingContext.parent ? 'part' : 'shop', Object.keys(data.profile).filter(one => ['cc-name', 'cc-number', 'cc-csc', 'title'].includes(one)).sort().join()]); return sendQuery.call(this, name, data) }
     // The keys lead into the part of somebody else as they lead a person there.
     await go(args[2] + 'shop', 'shop'); await press(pageAt(100, 55)); await until(() => row('1111')); const alone = row('1111').querySelector('small').textContent; popup().hidePopup(); await wait(300); await key('KEY_Tab'); await until(() => row('1111')); await take('1111'); await until(() => heard.length > 1, 3000); delete parent.sendQuery; if (!parent.sendQuery) parent.sendQuery = sendQuery; return { alone, heard }`,
    home,
    PASSWORD,
    web.url,
  )
  assert.deepEqual(sent, { alone: 'My Visa  ·  07/29', heard: [['shop', 'cc-name'], ['part', 'cc-csc,cc-name,cc-number']] })
  await sound()
})

test('a card that somebody types is kept in the file, once, and a locked one says so', { skip, timeout: 120_000 }, async t => {
  const { home, page, run, web, ...browser } = await start(t)
  await run(`${MADE} await go(args[2] + 'pay', 'pay')`, home, PASSWORD, web.url)
  const pay = async (number, name) => {
    await page(`const set = (id, words) => { const one = document.getElementById(id); one.focus(); one.value = words; one.dispatchEvent(new Event('input', { bubbles: true })); one.dispatchEvent(new Event('change', { bubbles: true })) }; set('number', args[0]); set('name', args[1]); set('exp', '03/31'); set('code', '999')`, number, name)
    await new Promise(resolve => setTimeout(resolve, 500))
    await page(`document.getElementById('go').click()`)
  }
  await pay('5555 5555 5555 4444', 'Nikos Papa')
  const kept = await run(`await until(() => gBrowser.selectedTab.label === 'Page inside'); await keep(); await until(async () => (await vault.ask('cards')).length); await wait(300)
    const [one] = await vault.ask('cards'); const fields = await vault.ask('fields', { id: one.id }); return { count: (await vault.ask('cards')).length, title: one.title, user: one.user, expiry: one.expiry, number: fields.Number.value, code: fields.CVV?.value ?? null, inEngine: await areInEngine('creditCards'), said: said() }`)
  assert.deepEqual(kept, { count: 1, title: 'Mastercard 4444', user: 'Nikos Papa', expiry: '03/31', number: '5555555555554444', code: null, inEngine: false, said: kept.said })
  // The same one again asks nothing.
  await run(`await go(args[0] + 'pay', 'pay')`, web.url)
  await pay('5555 5555 5555 4444', 'Nikos Papa')
  assert.equal(await run(`await until(() => gBrowser.selectedTab.label === 'Page inside'); await wait(1500); return Boolean(asks())`), false)
  // Locked at that moment, and somebody does not want to type their main password now.
  await run(`await vault.ask('lock'); await until(() => !vault.isOpen()); await go(args[0] + 'pay', 'pay')`, web.url)
  await pay('4111 1111 1111 1111', 'Nikos Papa')
  const locked = await run(`await until(() => gBrowser.selectedTab.label === 'Page inside'); await keep(); const card = await until(() => $('#vault-lock')); await wait(300); card.querySelector('.glass-close').click(); await until(() => said().startsWith('It was not saved')); const says = said(); await push('Save it', $('#toast')); await unlock(args[0])
    await until(async () => (await vault.ask('cards')).length === 2); await until(() => said().includes('was saved')); return { says, then: said() }`, PASSWORD)
  assert.deepEqual(locked, { says: 'It was not saved, because your passwords are locked', then: 'The card was saved' })
  // The engine has to hear that it was not kept, and writes that down.
  assert.deepEqual((await complaints(browser)).filter(one => !one.includes('The passwords are locked')), [])
})

test('an address that is there already is not kept once more, although nobody could see it', { skip, timeout: 90_000 }, async t => {
  const { home, page, run, web } = await start(t)
  await run(`${MADE} await vault.ask('add', { all: [house] }); await vault.ask('lock'); await until(() => !vault.isOpen()); await go(args[2] + 'home', 'home')`, home, PASSWORD, web.url)
  await page(`for (const [id, words] of Object.entries(args[0])) { const one = document.getElementById(id); one.focus(); one.value = words; one.dispatchEvent(new Event('input', { bubbles: true })); one.dispatchEvent(new Event('change', { bubbles: true })) }`, { name: 'Maria Papa', street: 'Ermou 1', zip: '10563', city: 'Athens', country: 'GR', tel: '+302101234567', mail: 'maria@example.org' })
  await new Promise(resolve => setTimeout(resolve, 500))
  await page(`document.getElementById('go').click()`)
  const all = await run(`await until(() => gBrowser.selectedTab.label === 'Page inside'); await keep(); await unlock(args[0]); await until(() => said().includes('saved')); await wait(500); return (await vault.ask('addresses')).map(({ title }) => title)`, PASSWORD)
  assert.deepEqual(all, ['Home'])
})

test('what the browser had itself moves in, and comes back when somebody goes back', { skip, timeout: 120_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `await forms.initialize(); await forms.creditCards.add({ 'cc-name': 'Maria Papa', 'cc-number': '4111111111111111', 'cc-exp-month': 7, 'cc-exp-year': 2029 }); await forms.addresses.add({ name: 'Maria Papa', 'street-address': 'Ermou 1', 'postal-code': '10563', 'address-level2': 'Athens', country: 'GR', email: 'maria@example.org' })
     ${MADE} await until(async () => !(await areInEngine('creditCards')) && !(await areInEngine('addresses'))); const [card] = await vault.ask('cards'), [address] = await vault.ask('addresses'); const left = [await areInEngine('creditCards'), await areInEngine('addresses')]; await until(() => said().includes('cards and addresses')); const says = said()
     const shown = (await forms.creditCards.getAll()).map(one => one['cc-number'] + ' ' + one['cc-exp']); const { moveBack } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'); await moveBack()
     const [back] = await forms.creditCards.getAll(), [there] = await forms.addresses.getAll(); return { card: [card.title, card.user, card.expiry, card.last], address: address.fields, left, says, shown, back: [back['cc-name'], await OSKeyStore.decrypt(back['cc-number-encrypted'], 'test'), back['cc-exp']], there: [there.name, there['street-address'], there.country, there.email] }`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, {
    card: ['Visa 1111', 'Maria Papa', '07/29', '1111'],
    address: { Title: 'Ermou 1', UserName: 'Maria Papa', Street: 'Ermou 1', PostalCode: '10563', City: 'Athens', Country: 'GR', Email: 'maria@example.org' },
    left: [false, false],
    says: 'The cards and addresses that the browser had are in the locked file now, too',
    shown: ['************1111 2029-07'],
    back: ['Maria Papa', '4111111111111111', '2029-07'],
    there: ['Maria Papa', 'Ermou 1', 'GR', 'maria@example.org'],
  })
  await sound()
})
