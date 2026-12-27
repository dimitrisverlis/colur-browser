// Passkeys in the locked file: a site makes one and knows its person again, somebody chooses between several, and whoever wants it elsewhere gets it
// from there as before. That other place is the engine's own one for tests here, so that Windows never asks anybody for a finger.
import assert from 'node:assert/strict'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { test } from 'node:test'
import { skip } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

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
  const go = async work => { delete dataset.seen; want = JSON.parse(dataset.want); let seen; try { const found = await work(); seen = show(found, plain(found)) } catch (error) { seen = { error: error.name } } dataset.seen = JSON.stringify(seen) }
  document.getElementById('make').onclick = () => go(() => navigator.credentials.create({ publicKey: { challenge: new Uint8Array(32).fill(7), rp: { name: 'A shop', id: 'localhost' }, user: { id: new Uint8Array([want.number]), name: want.user, displayName: want.user }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], excludeCredentials: (want.not ?? []).map(id => ({ type: 'public-key', id: bytes(id) })), authenticatorSelection: { residentKey: 'required', userVerification: 'required', ...want.selection }, extensions: extensions() } }))
  const ask = more => navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32).fill(9), rpId: 'localhost', allowCredentials: (want.only ?? []).map(id => ({ type: 'public-key', id: bytes(id) })), extensions: want.prf ? { prf: extensions().prf } : undefined }, ...more })
  document.getElementById('use').onclick = () => go(() => ask())
  document.addEventListener('ask-later', () => go(() => ask({ mediation: 'conditional' })))
  </script>`

/** Nothing here may reach Windows, whatever goes wrong. */
const settings = { 'security.webauth.webauthn_enable_softtoken': true, 'security.webauth.webauthn_enable_usbtoken': false }

const HELP = `
  const question = () => { const one = document.getElementById('vault-passkey-notification'); return one?.checkVisibility() ? one : null }
  const asked = async () => { const one = await until(question); if (!one) return null; await wait(700); return { says: one.querySelector('.popup-notification-description').textContent, hint: one.querySelector('.popup-notification-hint-text').textContent, names: [...one.querySelectorAll('.passkey-row b')].map(row => row.textContent), other: one.querySelector('.passkey-question .glass-button').textContent } }
  const answer = async what => { const one = question(); await press(what === 'yes' ? one.querySelector('.popup-notification-primary-button') : what === 'no' ? one.querySelector('.popup-notification-secondary-button') : one.querySelector('.passkey-question .glass-button')); await until(() => !question()) }
  const on = async at => { await press(pageAt(100, at === 'make' ? 30 : 110)) }
  const passkeys = async () => (await vault.ask('passkeys', { site: 'localhost', only: [] })).map(({ user, title }) => [user, title])
`

async function start(t) {
  const browser = await begin(t, { pages: { '/keys': PAGE }, settings })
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
  return { ...browser, run, seen, origin: `http://localhost:${port}`, want: what => browser.page('document.body.dataset.want = arguments[0]; delete document.body.dataset.seen', JSON.stringify(what)) }
}

const bytes = letters => Buffer.from(letters, 'base64url')
const sum = what => createHash('sha256').update(what).digest()

/** What a site does before it lets anybody in. */
function knows({ key }, { client, data, signature }, origin) {
  const said = JSON.parse(bytes(client))
  assert.deepEqual([said.type, said.origin, said.challenge], ['webauthn.get', origin, Buffer.alloc(32, 9).toString('base64url')])
  assert.deepEqual([bytes(data).subarray(0, 32), bytes(data)[32]], [sum('localhost'), 0x1d])
  return verify('sha256', Buffer.concat([bytes(data), sum(bytes(client))]), createPublicKey({ key: bytes(key), format: 'der', type: 'spki' }), bytes(signature))
}

test('a site makes one, and knows its person again', { skip, timeout: 120_000 }, async t => {
  const { origin, run, seen, sound, want } = await start(t)
  await want({ user: 'maria', number: 5, prf: 'a word' })
  assert.deepEqual(await run(`await on('make'); return asked()`), { says: 'Keep a passkey for localhost?', hint: 'For the name maria. With it you sign in without a password. It stays locked together with your passwords.', names: [], other: 'Somewhere else: Windows, a phone or a USB key' })
  await run(`await answer('yes')`)
  const made = await seen()
  assert.deepEqual([made.type, made.authenticatorAttachment, made.kind, made.transports, made.more.credProps, made.more.prf.enabled], ['public-key', 'platform', -7, ['internal', 'hybrid'], { rk: true }, true])
  assert.equal(bytes(made.data)[32], 0x5d)
  assert.deepEqual(await run(`return [said(), await passkeys()]`), ['The passkey for localhost is among your passwords', [['maria', 'A shop']]])

  assert.deepEqual(await run(`await on('use'); return asked()`), { says: 'Sign in to localhost', hint: 'With the passkey for the name maria.', names: [], other: 'Another way: Windows, a phone or a USB key' })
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
  assert.deepEqual(await run(`await vault.ask('lock'); await until(() => !vault.isOpen()); await on('use'); return asked()`), { says: 'Sign in to localhost', hint: 'If your passkey is among your passwords, unlock them.', names: [], other: 'Another way: Windows, a phone or a USB key' })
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

  // Under a field for the name they stand by themselves, and there one press is enough.
  await want({})
  await page(`document.dispatchEvent(new Event('ask-later'))`)
  const lines = await run(`await wait(400); await press(pageAt(100, 185)); await until(() => lines().length > 1); return lines()`)
  assert.deepEqual([lines.slice(0, 2).toSorted(), lines[2]], [['maria', 'nikos'], 'Another way without a password'])
  await run(`await wait(400); await press([...popup().querySelectorAll('.field-row')].find(one => one.textContent.includes('nikos')))`)
  const chosen = await seen()
  assert.equal(chosen.id, nikos.id)
  assert.ok(knows(nikos, chosen, origin))

  // In the window it is one line of the thing that it belongs to, and it goes only after a second press.
  const line = await run(`window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault .vault-row') && $('#vault')); await press([...card.querySelectorAll('.vault-row')].find(row => row.textContent.includes('maria'))); const thing = card.querySelector('.vault-thing'); await until(() => /Passkey/.test(thing.textContent)); return [...thing.querySelectorAll('.vault-line')].map(one => [...one.children].slice(0, 2).map(part => part.textContent).join(': '))`)
  assert.deepEqual(line, ['User name: maria', 'Passkey: localhost maria', 'Pages: localhost'])
  await run(`const line = [...document.querySelectorAll('#vault .vault-line')].find(one => /Passkey/.test(one.textContent)); await push('Delete', line); await wait(1100); await push('Yes, delete it', line); await until(async () => (await passkeys()).length === 1)`)
  assert.deepEqual(await run(`return passkeys()`), [['nikos', 'A shop']])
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
