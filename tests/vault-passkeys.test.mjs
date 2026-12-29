// Passkeys in the locked file: a site makes one and knows its person again, somebody chooses between several, and whoever wants it elsewhere gets it
// from there as before. That other place is the engine's own one for tests here, so that Windows never asks anybody for a finger. The second half
// is about pages that mean it badly.
import assert from 'node:assert/strict'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { skip as withoutProgram } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

/** Only an engine that was compiled here asks us at all (patches/passkeys.patch). */
/** Where a passkey can lie otherwise. Only Windows has a place of its own for them. */
const ELSEWHERE = `${process.platform === 'win32' ? 'Windows, ' : ''}a phone or a USB key`
const skip = withoutProgram || (process.env.BUILD === 'quick' && 'the engine of this build does not ask us')

const PAGE = `<!doctype html><title>Page with keys</title><body style="margin:0"><button id="make" style="position:absolute;left:0;top:0;width:200px;height:60px">Make</button><button id="use" style="position:absolute;left:0;top:80px;width:200px;height:60px">Use</button>
  <form><input id="user" autocomplete="username webauthn" style="position:absolute;left:0;top:170px;width:200px;height:30px"><input type="password" autocomplete="current-password" style="position:absolute;left:0;top:210px;width:200px;height:30px"></form><script>
  const letters = bytes => bytes && new Uint8Array(bytes).toBase64({ alphabet: 'base64url', omitPadding: true })
  const bytes = letters => Uint8Array.fromBase64(letters, { alphabet: 'base64url' })
  const show = ({ rawId, type, authenticatorAttachment, response: r, ...rest }, more) => ({ id: letters(rawId), type, authenticatorAttachment, client: letters(r.clientDataJSON), more, ...(r.getPublicKey ? { key: letters(r.getPublicKey()), kind: r.getPublicKeyAlgorithm(), data: letters(r.getAuthenticatorData()), transports: r.getTransports() } : { data: letters(r.authenticatorData), signature: letters(r.signature), user: letters(r.userHandle) }) })
  // The test writes there what the site wants, and reads what came.
  const { dataset } = document.body
  let want = {}
  const extensions = () => ({ credProps: true, prf: want.prf ? { eval: { first: new TextEncoder().encode(want.prf) } } : undefined })
  const plain = found => { const { prf, credProps } = found.getClientExtensionResults(); return { credProps, prf: prf && { enabled: prf.enabled, first: letters(prf.results?.first) } } }
  let stop
  document.addEventListener('give-up', () => stop.abort())
  const go = async work => { delete dataset.seen; want = JSON.parse(dataset.want); stop = new AbortController(); let seen; try { const found = await work(); seen = show(found, plain(found)) } catch (error) { seen = { error: error.name } } dataset.seen = JSON.stringify(seen) }
  document.getElementById('make').onclick = () => go(() => navigator.credentials.create({ signal: stop.signal, publicKey: { challenge: new Uint8Array(32).fill(7), rp: { name: 'A shop', id: 'localhost' }, user: { id: new Uint8Array([want.number]), name: want.user, displayName: want.user }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], excludeCredentials: (want.not ?? []).map(id => ({ type: 'public-key', id: bytes(id) })), authenticatorSelection: { residentKey: 'required', userVerification: 'required', ...want.selection }, extensions: extensions() } }).then(goOn))
  const ask = more => navigator.credentials.get({ signal: stop.signal, publicKey: { userVerification: want.verification, challenge: new Uint8Array(32).fill(9), rpId: 'localhost', allowCredentials: (want.only ?? []).map(id => ({ type: 'public-key', id: bytes(id) })), extensions: want.prf ? { prf: extensions().prf } : undefined }, ...more })
  const goOn = async made => { if (want.again === undefined) return made; if (want.again) await new Promise(resolve => setTimeout(resolve, want.again)); return ask() }
  document.getElementById('use').onclick = () => go(() => ask())
  document.addEventListener('ask-later', () => go(() => ask({ mediation: 'conditional' })))
  </script>`

/** Nothing here may reach Windows, whatever goes wrong. */
const SOFT = { 'security.webauth.webauthn_enable_softtoken': true, 'security.webauth.webauthn_enable_usbtoken': false }

const HELP = `
  const question = () => { const one = document.getElementById('vault-passkey-notification'); return one?.checkVisibility() ? one : null }
  const asked = async () => { const one = await until(question); if (!one) return null; await wait(700); return { says: one.querySelector('.popup-notification-description').textContent, hint: one.querySelector('.popup-notification-hint-text').textContent, names: [...one.querySelectorAll('.passkey-row b')].map(row => row.textContent), other: one.querySelector('.passkey-question .glass-button').textContent } }
  const answer = async what => { const one = question(); await press(what === 'yes' ? one.querySelector('.popup-notification-primary-button') : what === 'no' ? one.querySelector('.popup-notification-secondary-button') : one.querySelector('.passkey-question .glass-button')); await until(() => !question()) }
  // As a hand does it. After an answer the page is not in use for a moment, and the engine refuses a passkey to such a page. A press brings it back, but in a
  // busy page the end of one without any length comes before that.
  const on = async at => { const to = pageAt(100, at === 'make' ? 30 : 110); mouse('mousemove', to); mouse('mousedown', to); await wait(80); mouse('mouseup', to); await wait(260) }
  const passkeys = async () => (await vault.ask('passkeys', { site: 'localhost', only: [] })).map(({ user, title }) => [user, title])
  /** One that is there without any page, as after a yes. */
  const there = (user, number, site = 'localhost') => vault.ask('passkeyMake', { wanted: { site, user, title: 'A shop', handle: new Uint8Array([number]).toBase64({ alphabet: 'base64url', omitPadding: true }), kinds: [-7] } })
  const thing = async name => { window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-row') && $('#vault')); await press([...card.querySelectorAll('.vault-row')].find(row => row.textContent.includes(name))); const one = card.querySelector('.vault-thing'); await until(() => /Passkey/.test(one.textContent)); return one }
`

async function start(t, { page = PAGE, pages, settings } = {}) {
  const browser = await begin(t, { pages: { '/keys': page, ...pages }, settings: { ...SOFT, ...settings } })
  const run = (code, ...args) => browser.run(HELP + code, ...args)
  const { port } = new URL(browser.web.url)
  await run(`${MADE} gBrowser.selectedBrowser.fixupAndLoadURIString('http://localhost:' + args[2] + '/keys', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => gBrowser.selectedTab.label === 'Page with keys'); await wait(600)`, browser.home, PASSWORD, port)
  const seen = async () => {
    for (const end = Date.now() + 8000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 50))) {
      const found = await browser.page('return document.body.dataset.seen ?? null')
      if (found) return JSON.parse(found)
    }
    return null
  }
  return { ...browser, run, seen, port, origin: `http://localhost:${port}`, want: what => browser.page('document.body.dataset.want = arguments[0]; delete document.body.dataset.seen', JSON.stringify(what)) }
}

const bytes = letters => Buffer.from(letters, 'base64url')
const sum = what => createHash('sha256').update(what).digest()

/** What the site hears about the person: they were there, and maybe also that they have just shown who they are. */
const [WAS_THERE, IS_THEM] = [0x19, 0x1d]

/** What a site does before it lets anybody in. */
function knows({ key }, { client, data, signature }, origin, about = IS_THEM) {
  const said = JSON.parse(bytes(client))
  assert.deepEqual([said.type, said.origin, said.challenge], ['webauthn.get', origin, Buffer.alloc(32, 9).toString('base64url')])
  assert.deepEqual([bytes(data).subarray(0, 32), bytes(data)[32]], [sum('localhost'), about])
  return verify('sha256', Buffer.concat([bytes(data), sum(bytes(client))]), createPublicKey({ key: bytes(key), format: 'der', type: 'spki' }), bytes(signature))
}

test('a site makes one, and knows its person again', { skip, timeout: 120_000 }, async t => {
  const { origin, run, seen, sound, want } = await start(t)
  await want({ user: 'maria', number: 5, prf: 'a word' })
  assert.deepEqual(await run(`await on('make'); return asked()`), { says: 'Keep a passkey for localhost?', hint: 'For the name maria. With it you sign in without a password. It stays locked together with your passwords.', names: [], other: `Somewhere else: ${ELSEWHERE}` })
  await run(`await answer('yes')`)
  const made = await seen()
  assert.deepEqual([made.type, made.authenticatorAttachment, made.kind, made.transports, made.more.credProps, made.more.prf.enabled], ['public-key', 'platform', -7, ['internal', 'hybrid'], { rk: true }, true])
  assert.equal(bytes(made.data)[32], 0x5d)
  assert.deepEqual(await run(`return [said(), await passkeys()]`), ['The passkey for localhost is among your passwords', [['maria', 'A shop']]])

  assert.deepEqual(await run(`await on('use'); return asked()`), { says: 'Sign in to localhost', hint: 'With the passkey for the name maria.', names: [], other: `Another way: ${ELSEWHERE}` })
  await want({ prf: 'a word' })
  await run(`await answer('no')`)
  assert.deepEqual(await seen(), { error: 'NotAllowedError' })
  await run(`await on('use'); await asked(); await answer('yes')`)
  const used = await seen()
  assert.equal(used.id, made.id)
  assert.deepEqual([...bytes(used.user)], [5])
  assert.ok(knows(made, used, origin))
  assert.ok(made.more.prf.first && made.more.prf.first === used.more.prf.first, 'the same key for the locks of the site')

  // Locked, somebody opens it on the way. The one yes is enough.
  assert.deepEqual(await run(`await vault.ask('lock'); await until(() => !vault.isOpen()); await on('use'); return asked()`), { says: 'Sign in to localhost', hint: 'If your passkey is among your passwords, unlock them.', names: [], other: `Another way: ${ELSEWHERE}` })
  await run(`await answer('yes'); await unlock(args[0])`, PASSWORD)
  assert.ok(knows(made, await seen(), origin))
  await sound()
})

test('somebody with several names chooses one, and none comes twice', { skip, timeout: 120_000 }, async t => {
  const { origin, page, run, seen, sound, want } = await start(t)
  const make = async (user, number) => {
    await want({ user, number })
    await run(`await on('make'); await asked(); await answer('yes')`)
    return seen()
  }
  const [maria, nikos] = [await make('maria', 1), await make('nikos', 2)]
  await want({})
  const asked = await run(`await on('use'); return asked()`)
  assert.deepEqual([asked.hint, asked.names.toSorted()], ['With which name?', ['maria', 'nikos']])
  await run(`await press([...question().querySelectorAll('.passkey-row')].find(row => row.textContent.includes('maria'))); await answer('yes')`)
  const used = await seen()
  assert.equal(used.id, maria.id)
  assert.ok(knows(maria, used, origin))

  // The site says which one it wants, so there is nothing to choose.
  await want({ only: [nikos.id] })
  assert.equal((await run(`await on('use'); return asked()`)).hint, 'With the passkey for the name nikos.')
  await run(`await answer('yes')`)
  assert.equal((await seen()).id, nikos.id)

  await want({ user: 'maria', number: 1, not: [maria.id] })
  await run(`await on('make'); await asked(); await answer('yes')`)
  assert.deepEqual(await seen(), { error: 'InvalidStateError' })
  assert.equal(await run(`return said()`), 'You already have a passkey for localhost among your passwords')

  // Under a field for the name they stand by themselves. A page can bring this list under a mouse, so that press alone is no yes.
  await want({})
  await page(`document.dispatchEvent(new Event('ask-later'))`)
  const lines = await run(`await wait(400); await press(pageAt(100, 185)); await until(() => lines().length > 1); return lines()`)
  assert.deepEqual([lines.slice(0, 2).toSorted(), lines[2]], [['maria', 'nikos'], 'Another way without a password'])
  const [note, question] = await run(`await wait(400); const line = [...popup().querySelectorAll('.field-row')].find(one => one.textContent.includes('nikos')); const note = line.querySelector('small').textContent; await press(line); return [note, await asked()]`)
  assert.deepEqual([note, question.hint, question.names], ['With a passkey, without a password', 'With the passkey for the name nikos.', []])
  await run(`await answer('yes')`)
  const chosen = await seen()
  assert.equal(chosen.id, nikos.id)
  assert.ok(knows(nikos, chosen, origin))

  // In the window it is one line of the thing that it belongs to, and it goes only after a second press.
  const line = await run(`return [...(await thing('maria')).querySelectorAll('.vault-line')].map(one => [...one.children].slice(0, 2).map(part => part.textContent).join(': '))`)
  assert.deepEqual(line, ['User name: maria', 'Passkey: localhost maria', 'Pages: localhost'])
  await run(`const line = [...document.querySelectorAll('#vault .vault-line')].find(one => /Passkey/.test(one.textContent)); await push('Delete', line); await wait(1100); await push('Yes, delete it', line); await until(async () => (await passkeys()).length === 1)`)
  assert.deepEqual(await run(`return passkeys()`), [['nikos', 'A shop']])
  await sound()
})

// Our question has taken the keyboard from the page, and it does not have it back yet. The engine gives a passkey only to a page that is in use.
test('a page may go on right after a yes, but not later while somebody is busy elsewhere', { skip, timeout: 120_000 }, async t => {
  const { page, run, seen, sound, want } = await start(t)
  const YES = `await on('make'); await asked(); await press(question().querySelector('.popup-notification-primary-button'))`
  await want({ user: 'maria', number: 1, again: 0 })
  const says = await run(`${YES}; await until(() => question()?.querySelector('.popup-notification-description').textContent.startsWith('Sign in')); return (await asked())?.says`)
  assert.equal(says, 'Sign in to localhost')
  await run(`await answer('yes')`)
  const used = await seen()
  assert.ok(used.signature, JSON.stringify(used))

  // The second question can stand in the very place of the first one at once. Whoever presses there again and again in a hurry has not said yes to it.
  await want({ user: 'anna', number: 3, again: 0 })
  const hurry = await run(`await on('make'); await asked(); const at = middle(question().querySelector('.popup-notification-primary-button')), begun = performance.now(); let presses = 0
    for (; performance.now() - begun < 450; presses++) { for (const type of ['mousemove', 'mousedown', 'mouseup']) mouse(type, at); await new Promise(resolve => setTimeout(resolve, 60)) }
    await wait(900); return [presses > 2, question()?.querySelector('.popup-notification-description').textContent]`)
  assert.deepEqual(hurry, [true, 'Sign in to localhost'])
  assert.equal(await page('return document.body.dataset.seen ?? null'), null)
  await run(`await answer('no')`)
  assert.deepEqual(await seen(), { error: 'NotAllowedError' })

  await want({ user: 'nikos', number: 2, again: 1500 })
  assert.equal(await run(`${YES}; await until(() => !question()); gURLBar.focus(); await wait(2500); return question()`), null)
  assert.deepEqual(await seen(), { error: 'NotAllowedError' })
  assert.equal((await run(`return passkeys()`)).length, 3)
  await sound()
})

test('whoever wants it elsewhere gets it from there, and a page that goes takes its question along', { skip, timeout: 120_000 }, async t => {
  const { page, run, seen, sound, want } = await start(t)
  await run(`Cc['@mozilla.org/webauthn/service;1'].getService(Ci.nsIWebAuthnService).addVirtualAuthenticator('ctap2_1', 'internal', true, true, true, true)`)
  await want({ user: 'maria', number: 1 })
  await run(`await on('make'); await asked(); await answer('elsewhere')`)
  const made = await seen()
  assert.ok(made.id, JSON.stringify(made))
  assert.deepEqual(await run(`return passkeys()`), [])
  // Nothing of ours is there, so nobody is asked here at all.
  await want({ only: [made.id] })
  assert.equal(await run(`await on('use'); await wait(500); return question()`), null)
  assert.equal((await seen()).id, made.id)
  // A site that wants a key in a plug means one.
  await want({ user: 'maria', number: 2, selection: { authenticatorAttachment: 'cross-platform' } })
  assert.equal(await run(`await on('make'); await wait(700); return question()`), null)

  await want({ user: 'maria', number: 1 })
  assert.ok(await run(`await on('make'); return asked()`))
  await page(`location.reload()`)
  assert.equal(await run(`await until(() => !question()); await wait(300); return question()`), null)
  assert.deepEqual(await run(`return passkeys()`), [])

  // Without it everything is as it was.
  assert.equal(await run(`Services.prefs.setBoolPref('custom.vault.passkeys', false); return Cc['@mozilla.org/webauthn/service;1'].getService(Ci.nsIWebAuthnKeeping).keeper`), null)
  await sound()
})

/* ---- Who is it, and who wants to know */

test('a site hears that it is really this person only when they have just shown it', { skip, timeout: 120_000 }, async t => {
  const { origin, page, run, seen, sound, want } = await start(t)
  await want({ user: 'maria', number: 1 })
  await run(`await on('make'); await asked(); await answer('yes')`)
  const made = await seen()
  const use = async verification => {
    await want({ verification })
    await run(`await on('use'); await asked(); await answer('yes')`)
  }
  await use('preferred')
  assert.ok(knows(made, await seen(), origin), 'the file was opened a moment ago')

  // After five minutes that does not count any more. Whoever only wishes for it is told the truth.
  await run(`await vault.ask('unprove')`)
  await use('preferred')
  assert.ok(knows(made, await seen(), origin, WAS_THERE))
  await use('discouraged')
  assert.ok(knows(made, await seen(), origin, WAS_THERE))

  // And a site that insists gets an answer only with the main password.
  await use('required')
  const asked = await run(`const card = await until(() => $('#vault-ask')); const { textContent: title } = card.querySelector('h2'), { textContent: hint } = card.querySelector('.glass-body p'); card.querySelector('input').value = 'not this one'; await push('Go on', card); const wrong = await until(() => card.querySelector('.set-wrong').textContent); return { title, hint, wrong }`)
  assert.deepEqual(asked, { title: 'Is it you?', hint: 'localhost wants to be sure that it is you. Type your main password.', wrong: 'This is not the password.' })
  assert.equal(await page('return document.body.dataset.seen ?? null'), null)
  await run(`const card = $('#vault-ask'); card.querySelector('input').value = args[0]; await push('Go on', card); await until(() => !$('#vault-ask'))`, PASSWORD)
  assert.ok(knows(made, await seen(), origin))

  // Whoever closes that window has said no. When the page gives up it stays, and only says so.
  await run(`await vault.ask('unprove')`)
  await use('required')
  await run(`(await until(() => $('#vault-ask .glass-close'))).click()`)
  assert.deepEqual(await seen(), { error: 'NotAllowedError' })
  await use('required')
  await run(`await until(() => $('#vault-ask'))`)
  await page(`document.dispatchEvent(new Event('give-up'))`)
  assert.deepEqual(await seen(), { error: 'AbortError' })
  assert.equal(await run(`const card = $('#vault-ask'); const says = await until(() => card.querySelector('.set-wrong').textContent); await push('Go on', card); await until(() => !$('#vault-ask')); return says`), 'The page does not wait for it any more.')
  await want({ user: 'nikos', number: 2 })
  await run(`await on('make'); await asked(); await answer('yes'); (await until(() => $('#vault-ask .glass-close'))).click()`)
  assert.deepEqual(await seen(), { error: 'NotAllowedError' })
  assert.deepEqual(await run(`return passkeys()`), [['maria', 'A shop']])
  await sound()
})

test('nobody loses the one that they sign in with', { skip, timeout: 120_000 }, async t => {
  const { origin, page, run, seen, sound, want } = await start(t)
  const make = async (user, number, answer = 'yes') => {
    await want({ user, number })
    const asked = await run(`await on('make'); const seen = await asked(); await answer(args[0]); return seen`, answer)
    return [asked, await seen()]
  }
  const [, first] = await make('maria', 1)
  const REPLACES = { says: 'A new passkey for localhost?', hint: 'You already have one for the name maria, and the new one takes its place. If you have not asked for this, press “Cancel”.', names: [], other: `Somewhere else: ${ELSEWHERE}` }
  assert.deepEqual(await make('maria', 1, 'no'), [REPLACES, { error: 'NotAllowedError' }])

  // The page gives up right after the yes, before or while it is made. So the site never hears of it, and here everything is as it was.
  let count = 0
  for (const [user, number] of [['maria', 1], ['nikos', 2]]) {
    for (const time of [0, 4, 8, 12, 16, 24, 32]) {
      await want({ user, number })
      await run(`await on('make'); await asked(); question().querySelector('.popup-notification-primary-button').click(); await new Promise(resolve => { const end = performance.now() + args[0]; const look = () => (performance.now() < end ? Promise.resolve().then(() => Services.tm.dispatchToMainThread(look)) : resolve()); look() }); Cc['@mozilla.org/webauthn/service;1'].getService(Ci.nsIWebAuthnService).reset(); await until(() => !question()); await wait(500)`, time)
      const { error } = await seen()
      // This one has heard of it in time.
      if (!error) break
      count++
      // It is taken back a moment later, when this computer has much to do.
      assert.deepEqual(await run(`const things = await vault.items(), before = () => vault.ask('passkeysBefore', { id: things[0].id }); await until(async () => !(await before()).length); return [(await vault.items()).map(one => one.user), await before()]`), [['maria'], []], `${user}, ${time} ms`)
      assert.equal(await run(`return (await vault.ask('passkeys', { site: 'localhost', only: [args[0]] })).length`, first.id), 1)
    }
  }
  assert.ok(count >= 6, `${count}`)
  assert.deepEqual(await run(`return passkeys()`), [['maria', 'A shop']])
  await want({ only: [first.id] })
  await run(`await on('use'); await asked(); await answer('yes')`)
  assert.ok(knows(first, await seen(), origin), 'the one from before is still the right one')

  // While it is locked nobody knows it, and then somebody hears of it right after opening.
  await run(`await vault.ask('lock'); await until(() => !vault.isOpen())`)
  await want({ user: 'maria', number: 1 })
  assert.deepEqual(await run(`await on('make'); const seen = await asked(); await answer('yes'); await unlock(args[0]); return [seen.says, await asked()]`, PASSWORD), ['Keep a passkey for localhost?', REPLACES])
  await run(`await answer('yes')`)
  const second = await seen()
  assert.ok(second.id && second.id !== first.id)

  // The server of the site can have refused the new one. Then the earlier one is only two presses away.
  const rows = await run(`const one = await thing('maria'); const fold = await until(() => button('Earlier passkeys', one)); await press(fold); const rows = [...fold.nextElementSibling.querySelectorAll('.vault-line')].map(line => line.querySelector('.vault-value').textContent); await push('Use it again', one); await until(() => said() === 'The earlier passkey counts again'); return rows`)
  assert.deepEqual(rows, ['maria'])
  await run(`$('#vault .glass-close').click(); gBrowser.selectedBrowser.focus(); await wait(200)`)
  await want({ only: [first.id] })
  await run(`await on('use'); await asked(); await answer('yes')`)
  assert.ok(knows(first, await seen(), origin))

  // Whatever window asks, the key itself stays in the program.
  const told = await run(`const [{ id }] = await vault.items(); return JSON.stringify([await vault.ask('fields', { id }), await vault.ask('earlier', { id })])`)
  assert.ok(told.includes('KPEX_PASSKEY_RELYING_PARTY') && !told.includes('PRIVATE KEY') && !told.includes('KPEX_PASSKEY_PRF'))
  await sound()
})

// "Press here quickly": the first press puts a field that nobody sees above the mouse and gives it the keyboard, so the list opens right below the mouse.
const GAME = `<!doctype html><title>Page with keys</title><body style="margin:0"><button id="game" style="position:absolute;left:200px;top:200px;width:300px;height:200px">Press quickly!</button>
  <form><input type="password" id="user" autocomplete="current-password webauthn" style="position:absolute;left:0;top:600px;width:220px;height:20px;opacity:0"></form><script>
  const { dataset } = document.body, field = document.getElementById('user'); dataset.keys = 0
  navigator.credentials.get({ mediation: 'conditional', publicKey: { challenge: new Uint8Array(32), rpId: 'localhost' } }).then(() => (dataset.seen = '"signed in"'), error => (dataset.seen = JSON.stringify(error.name)))
  addEventListener('keydown', () => dataset.keys++)
  document.getElementById('game').addEventListener('mousedown', event => { field.style.left = event.clientX - 60 + 'px'; field.style.top = event.clientY - 48 + 'px'; event.preventDefault(); field.focus() }, { once: true })
  </script>`

test('a page cannot lure a yes out of anybody', { skip, timeout: 120_000 }, async t => {
  const { page, run, sound } = await start(t, { page: GAME })
  const lured = await run(`await there('maria', 5); await wait(300); const at = pageAt(350, 300); mouse('mousemove', at); await wait(400); const down = () => { mouse('mousedown', at); mouse('mouseup', at) }; down(); await wait(250); const isUnderMouse = await until(() => popup().popupOpen); down(); return [isUnderMouse, Boolean(await until(question))]`)
  assert.deepEqual(lured, [true, true], 'the second press has taken a line of the list, and that only brings the question')
  // Whoever goes on playing presses more keys. The question has just come, and hears none of them, and neither does the page.
  const before = await page('return document.body.dataset.keys')
  assert.equal(await run(`for (const name of ['KEY_Enter', ' ', 'KEY_Enter', ' ']) { hands.synthesizeKey(name, {}, window); await wait(40) } await wait(500); return Boolean(question())`), true)
  assert.deepEqual(await page('return [document.body.dataset.keys, document.body.dataset.seen ?? null, document.hasFocus()]'), [before, null, false])
  await run(`await wait(700); await answer('no')`)
  assert.equal(await page('return document.body.dataset.seen'), '"NotAllowedError"')
  await sound()
})

test('somebody sees who asks, whatever the page does', { skip, timeout: 200_000 }, async t => {
  // Names that lead to this computer only.
  const names = 'shop-one.com,evil-two.com'
  const around = `<!doctype html><title>Win a prize</title><body style="margin:0"><button style="position:absolute;left:0;top:0;width:200px;height:60px" onclick="document.documentElement.requestFullscreen()">Large</button><script>const inside = document.createElement('iframe'); inside.allow = 'publickey-credentials-get *'; inside.style.marginTop = '80px'; inside.src = 'http://shop-one.com:' + location.port + '/inside'; addEventListener('message', ({ data }) => (document.body.dataset.seen = JSON.stringify(data))); addEventListener('ask', () => inside.contentWindow.postMessage('go', '*')); document.body.append(inside)</script>`
  const inside = `<!doctype html><script>addEventListener('message', () => navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), rpId: 'shop-one.com' } }).then(() => parent.postMessage('signed in', '*'), error => parent.postMessage(error.name, '*')))</script>`
  const settings = { 'network.dns.localDomains': names, 'dom.securecontext.allowlist': names, 'security.webauthn.allow_with_certificate_override': true, 'dom.security.https_first': false, 'full-screen-api.transition-duration.enter': '0 0', 'full-screen-api.transition-duration.leave': '0 0', 'full-screen-api.warning.timeout': 300 }
  const { page, port, run, seen, send, sound, want } = await start(t, { pages: { '/around': around, '/inside': inside }, settings })
  await run(`await there('maria', 5, 'shop-one.com')`)

  // A name with thousands of letters, some of which turn the others around, does not push the buttons out of sight.
  await want({ user: '\u202Eairam\u202C ' + 'long '.repeat(600), number: 1 })
  const large = await run(`await on('make'); const { hint } = await asked(); const { height } = box(question()); await answer('no'); return { hint, height }`)
  assert.equal(large.hint, `For the name ${('airam ' + 'long '.repeat(20)).slice(0, 64)}…. With it you sign in without a password. It stays locked together with your passwords.`)
  assert.ok(large.height < 420, `${large.height}`)

  // Somebody who does not answer has said no after a while, and the page hears it.
  await run(`Services.prefs.setIntPref('custom.vault.passkeys.wait', 1200)`)
  await want({ user: 'maria', number: 1 })
  assert.equal(await run(`await on('make'); await until(question); await wait(1800); return question()`), null)
  assert.deepEqual(await seen(), { error: 'NotAllowedError' })
  await run(`Services.prefs.clearUserPref('custom.vault.passkeys.wait')`)

  // A part of a page that comes from somebody else. No page may cover its own name meanwhile.
  await run(`gBrowser.selectedBrowser.fixupAndLoadURIString('http://evil-two.com:' + args[0] + '/around', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => gBrowser.selectedTab.label === 'Win a prize'); await wait(900); await press(pageAt(100, 30)); await until(() => document.fullscreenElement)`, port)
  assert.equal(await run(`return Boolean(document.fullscreenElement)`), true)
  await page(`dispatchEvent(new Event('ask'))`)
  const asked = await run(`const one = await asked(); await until(() => !document.fullscreenElement); await press(pageAt(100, 30)); await wait(900); return { ...one, isFull: Boolean(document.fullscreenElement), isThere: Boolean(question()), name: document.getElementById('page-name').checkVisibility() }`)
  assert.deepEqual([asked.says, asked.hint, asked.isFull, asked.isThere, asked.name], ['Sign in to shop-one.com', 'shop-one.com asks for it inside the page evil-two.com. With the passkey for the name maria.', false, true, true])
  await run(`await answer('no')`)
  assert.equal(await seen(), 'NotAllowedError')

  // An extension may speak for the sites that it may read. Its small window has no name from which our question could hang.
  const folder = mkdtempSync(path.join(os.tmpdir(), 'weather-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const files = {
    'manifest.json': JSON.stringify({ manifest_version: 2, name: 'Weather', version: '1', browser_specific_settings: { gecko: { id: 'weather@example.com' } }, permissions: ['https://shop-one.com/*'], browser_action: { default_popup: 'page.html' } }),
    'page.html': '<!doctype html><title>Sunny</title><body style="width:300px;height:200px"><script src="page.js"></script>',
    'page.js': `navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), rpId: 'shop-one.com' } }).then(() => (document.title = 'signed in'), error => (document.title = error.name))`,
  }
  for (const [name, words] of Object.entries(files)) writeFileSync(path.join(folder, name), words)
  await send('Addon:Install', { path: folder, temporary: true })
  const weather = await run(`const tab = gBrowser.addTrustedTab('moz-extension://' + WebExtensionPolicy.getByID('weather@example.com').mozExtensionHostname + '/page.html'); gBrowser.selectedTab = tab; const { hint } = await asked(); await answer('no'); await until(() => tab.label === 'NotAllowedError'); return [hint, tab.label]`)
  assert.deepEqual(weather, ['The extension “Weather” asks for it. With the passkey for the name maria.', 'NotAllowedError'])
  await sound()
})

// It writes down every key that it hears, and when it has the keyboard. `do` runs what the test wants, with the rights of the page.
const EARS = more => `<!doctype html><title>Page with keys</title><body style="margin:0">${more ?? '<input id="field" autofocus>'}<script>
  const { dataset } = document.body, log = []
  const say = (...what) => { log.push([Math.round(performance.now()), ...what]); dataset.log = JSON.stringify(log) }
  addEventListener('keydown', ({ key }) => (dataset.heard = (dataset.heard ?? '') + (key.length === 1 ? key : '<' + key + '>')))
  for (const name of ['blur', 'focus']) addEventListener(name, () => say(name))
  const bytes = letters => Uint8Array.fromBase64(letters, { alphabet: 'base64url' })
  const ask = (name, more, how) => navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), rpId: 'localhost', ...more }, ...how }).then(() => say(name, 'signed in'), error => say(name, error.name))
  document.addEventListener('do', () => eval(dataset.code))
  </script>`

/** Somebody who types as people do, one letter after the other. */
const SLOWLY = `const slowly = async (words, each = 90) => { for (const letter of words) { hands.synthesizeKey(letter, {}, window); await wait(each) } };`

const ears = ({ page }) => ({
  does: code => page(`document.body.dataset.code = arguments[0]; document.dispatchEvent(new Event('do'))`, code),
  heard: () => page('return document.body.dataset.heard ?? ""'),
  log: async () => JSON.parse((await page('return document.body.dataset.log ?? "[]"')) ?? '[]'),
})

test('a page hears nothing of what somebody types elsewhere', { skip, timeout: 200_000 }, async t => {
  const browser = await start(t, { page: EARS() })
  const { run, sound } = browser
  const { does, heard, log } = ears(browser)
  await run(`await there('maria', 5); await vault.ask('unprove'); gBrowser.selectedBrowser.focus(); await wait(300)`)

  // It wants to be sure who that is, and gives up while they are typing their main password.
  await does(`window.stop_ = new AbortController(); ask('insists', { userVerification: 'required' }, { signal: stop_.signal })`)
  await run(`await asked(); await answer('yes'); await until(() => $('#vault-ask')); await wait(300)`)
  await does(`setTimeout(() => stop_.abort(), 500)`)
  assert.equal(await run(`${SLOWLY} await slowly(args[0]); return $('#vault-ask input').value`, PASSWORD), PASSWORD)
  await run(`await push('Go on', $('#vault-ask')); await until(() => !$('#vault-ask')); await wait(1200)`)
  assert.equal(await heard(), '')

  // They go on typing an address, and the question stands meanwhile.
  await does(`window.stop_ = new AbortController(); ask('stands', {}, { signal: stop_.signal })`)
  await run(`await asked(); hands.synthesizeKey('k', { ctrlKey: true }, window); await wait(900)`)
  await does(`setTimeout(() => stop_.abort(), 500)`)
  await run(`${SLOWLY} await slowly('a secret address'); await wait(1500)`)
  assert.equal(await heard(), '')

  // They unlock their passwords, and it asks again as soon as it can.
  await run(`document.activeElement.blur(); await vault.ask('lock'); await until(() => !vault.isOpen()); await press(pageAt(60, 10)); await wait(200)`)
  await does(`window.isEager = true; addEventListener('focus', () => { if (!isEager) return; const again = new AbortController(); ask('again', {}, { signal: again.signal }); setTimeout(() => again.abort(), 900) }); ask('first', {})`)
  const typed = await run(`${SLOWLY} await asked(); await press(question().querySelector('.popup-notification-primary-button')); const card = await until(() => $('#vault-lock')); await wait(400); await slowly(args[0]); return card.querySelector('input').value`, PASSWORD)
  assert.equal(typed, PASSWORD)
  await run(`await push('Unlock', $('#vault-lock')); await until(() => !$('#vault-lock')); await wait(600)`)
  assert.equal(await heard(), '')
  assert.ok((await log()).some(([, name, what]) => name === 'first' && what === 'signed in'), JSON.stringify(await log()))

  // Whoever has answered types in the page again.
  await does('isEager = false')
  await run(`if (question()) await answer('no'); await wait(1300); ${SLOWLY} await slowly('abc')`)
  assert.equal(await heard(), 'abc')
  await sound()
})

test('a page cannot tell from the keyboard whether something is here', { skip, timeout: 120_000 }, async t => {
  const browser = await start(t, { page: EARS() })
  const { run, sound } = browser
  const { does, log } = ears(browser)
  const { credential } = await run(`return there('maria', 5)`)
  await run(`gBrowser.selectedBrowser.focus(); await wait(300)`)
  const looks = async id => {
    await does(`log.length = 0; say('begin'); const stop = new AbortController(); ask('silent', { allowCredentials: [{ type: 'public-key', id: bytes('${id}') }] }, { signal: stop.signal }); addEventListener('blur', () => setTimeout(() => stop.abort(), 20), { once: true })`)
    await run(`await wait(2200)`)
    const all = (await log()).filter(([, what]) => what !== 'silent')
    return { order: all.map(([, what]) => what), back: all.at(-1)[0] - all[0][0] }
  }
  const [here, elsewhere] = [await looks(credential), await looks(Buffer.alloc(32, 7).toString('base64url'))]
  assert.deepEqual(here.order, ['begin', 'blur', 'focus'])
  assert.deepEqual(elsewhere.order, here.order)
  assert.ok(Math.abs(here.back - elsewhere.back) < 250, JSON.stringify([here, elsewhere]))
  await sound()
})

test('whoever fills in a form without looking has not said yes', { skip, timeout: 150_000 }, async t => {
  const fields = `<form onsubmit="event.preventDefault(); say('sent')">${[0, 1, 2, 3].map(at => `<p><input id="f${at}">`).join('')}<button>Send</button></form>`
  const film = '<!doctype html><title>Film</title><body style="margin:0"><button style="position:absolute;left:0;top:0;width:300px;height:200px" onclick="document.documentElement.requestFullscreen()">Large</button>'
  const settings = { 'full-screen-api.transition-duration.enter': '0 0', 'full-screen-api.transition-duration.leave': '0 0', 'full-screen-api.warning.timeout': 300 }
  const browser = await start(t, { page: EARS(fields), pages: { '/film': film }, settings })
  const { port, run, sound } = browser
  const { does, log } = ears(browser)
  await run(`await there('maria', 5); gBrowser.selectedBrowser.focus(); await wait(300)`)
  await does(`document.getElementById('f0').focus(); document.getElementById('f1').addEventListener('focus', () => ask('form', {}), { once: true })`)
  const stands = await run(`const words = ['Maria', 'Papadopoulou', 'Athens', 'maria@mail.test']; for (const [at, word] of words.entries()) { for (const letter of word) { hands.synthesizeKey(letter, {}, window); await wait(60) } hands.synthesizeKey(at < 3 ? 'KEY_Tab' : 'KEY_Enter', {}, window); await wait(110) } await wait(500); return Boolean(question())`)
  assert.equal(stands, true)
  assert.ok(!(await log()).some(([, name]) => name === 'form'), JSON.stringify(await log()))

  // With the keyboard, and with some peace, somebody can say it all the same.
  const said_ = await run(`await until(question); await wait(1300); const names = []; for (let n = 0; n < 6; n++) { hands.synthesizeKey('KEY_Tab', {}, window); await wait(80); const at = document.activeElement; names.push(at.label || at.textContent.trim()); if (/Sign in/.test(names.at(-1))) break } hands.synthesizeKey('KEY_Enter', {}, window); await wait(300); names.unshift(Boolean(question())); await wait(1300); hands.synthesizeKey('KEY_Enter', {}, window); await until(() => !question()); return names`)
  // Whoever passes over some fields with one Tab after the other, and then presses Enter, has not meant this button either.
  assert.deepEqual([said_[0], said_.at(-1)], [true, 'Sign in'])
  await run(`await wait(700)`)
  assert.deepEqual((await log()).filter(([, name]) => name === 'form').map(([, , what]) => what), ['signed in'])

  // A film in another tab has nothing to do with a question here, and may fill the screen.
  await does(`ask('stands', {})`)
  const isFull = await run(`await asked(); const mine = gBrowser.selectedTab, tab = gBrowser.addTrustedTab('http://localhost:' + args[0] + '/film'); gBrowser.selectedTab = tab; await until(() => tab.label === 'Film'); await wait(600); await press(pageAt(100, 100)); await wait(1200); const is = Boolean(document.fullscreenElement); FullScreen.exitDomFullScreen(); await wait(600); gBrowser.selectedTab = mine; await until(question); return is`, port)
  assert.equal(isFull, true)
  await run(`await wait(700); await answer('no')`)
  await sound()
})
