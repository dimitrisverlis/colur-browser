// The windows for whoever opens their passwords with a finger, a face or a PIN: turning that on and off, coming in, somebody else who sits there, and
// another main password for whoever does not remember theirs. The finger is made up (lib/finger.mjs).
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { finger, skip as withoutCompiler } from './lib/finger.mjs'
import { skip as withoutProgram } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const skip = withoutProgram || withoutCompiler
const NEW = 'kavala rain 47 lamps'

const HELP = `
  const settings = async () => { if ($('#settings')) $('#settings .glass-close').click(); window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const more = $('.set-pane > .set-rarer'); if (more?.ariaExpanded === 'false') more.click(); return until(() => $('[data-setting="vaultHello"]')) }
  const asked = () => until(() => $('#vault-ask'))
  const write = (words, from) => { for (const [at, one] of [...from.querySelectorAll('input')].entries()) one.value = [words].flat()[at] ?? [words].flat().at(-1) }
  const wrongIn = from => until(() => from.querySelector('.set-wrong').textContent)
  const lock = async () => { await vault.ask('lock'); await until(() => !vault.isOpen()) }
  /** The message that shows now. A test that opens a window by itself has a second one. */
  const message = () => $('#toast:not([hidden])')
  const strip = () => $('#vault .vault-place:not([hidden]) strong')?.textContent ?? null
`

async function start(t) {
  const browser = await begin(t)
  const { away, folder } = finger(t)
  const run = (code, ...args) => browser.run(HELP + code, ...args)
  // From now on the one with the finger stands in the place of the program.
  await run(
    `${MADE} await vault.end(); const place = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); place.initWithPath(args[2]); Services.dirsvc.undefine('GreBinD'); Services.dirsvc.set('GreBinD', place)
     await until(async () => (await vault.ask('state').catch(() => null))?.hello.can); await vault.ask('unlock', { password: args[1] }); return true`,
    browser.home,
    PASSWORD,
    folder,
  )
  return { ...browser, run, away, folder }
}

test('a finger is turned on with the main password, and off only with it', { skip, timeout: 90_000 }, async t => {
  const { run, away, sound } = await start(t)
  const seen = await run(
    `const row = await settings(); const before = row.ariaChecked; row.click(); let card = await asked(); write('something else', card); await push('Done', card); const wrong = await wrongIn(card); write(args[0], card); await push('Done', card); await until(() => !$('#vault-ask')); const on = await until(() => vault.state().hello.on && $('[data-setting="vaultHello"]').ariaChecked)
     // Nobody types anything, and it is open.
     await lock(); $('#settings .glass-close').click(); window.openTrustedLinkIn('about:logins', 'tab'); const opens = [await until(() => vault.isOpen()), Boolean(await until(() => $('#vault')))]; $('#vault .glass-close').click()
     return { before, wrong, on, opens }`,
    PASSWORD,
  )
  assert.deepEqual(seen, { before: 'false', wrong: 'This is not the password.', on: 'true', opens: [true, true] })

  away(true)
  const stranger = await run(
    `await lock(); window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault-lock')); const said_ = await wrongIn(card), isOpen = vault.isOpen(); card.querySelector('.glass-close').click(); await until(() => !$('#vault-lock')); return { said_, isOpen }`,
  )
  assert.deepEqual(stranger, { said_: 'It was not confirmed that it is you.', isOpen: false })

  away(false)
  const off = await run(
    `const row = await settings(); row.click(); await until(() => vault.isOpen()); let card = await asked(); const hint = card.querySelector('header p').textContent; write('something else', card); await push('Turn it off', card); const wrong = await wrongIn(card); card.querySelector('.glass-close').click(); const stays = await until(() => $('[data-setting="vaultHello"]').ariaChecked === 'true' && vault.state().hello.on)
     $('[data-setting="vaultHello"]').click(); card = await asked(); write(args[0], card); await push('Turn it off', card); await until(() => !$('#vault-ask')); return { hint, wrong, stays, isOff: await until(() => !vault.state().hello.on), shows: $('[data-setting="vaultHello"]').ariaChecked }`,
    PASSWORD,
  )
  assert.deepEqual(off, { hint: 'From now on only the main password opens them. Type it once, so that we can be sure that you know it.', wrong: 'This is not the password.', stays: true, isOff: true, shows: 'false' })
  await sound()
})

test('whoever knows only their finger chooses another main password, and everybody who opens them hears of it', { skip, timeout: 110_000 }, async t => {
  const { run, away, folder, sound } = await start(t)
  await run(`await vault.ask('add', { all: [{ fields: { Title: { value: 'Bank' } } }] }); await vault.ask('helloOn', { password: args[0] }); await until(() => vault.state().hello.on); return true`, PASSWORD)

  // Somebody else sits at an open file. Windows is asked before there is any field.
  away(true)
  const stranger = await run(
    `const { openChange } = await import('chrome://custom/content/vault-open.mjs'); openChange(); const card = await asked(); const fields = card.querySelectorAll('input').length; await push('I do not remember it', card); const told = await until(said), after = $('#vault-ask').querySelectorAll('input').length; $('#vault-ask .glass-close').click(); await until(() => !$('#vault-ask')); return { fields, told, after }`,
  )
  assert.deepEqual(stranger, { fields: 3, told: 'It was not confirmed that it is you.', after: 3 })

  // From the lock, with the finger of the owner. It is asked once.
  const locked = await run(
    `await lock(); window.openTrustedLinkIn('about:logins', 'tab'); const card = await until(() => $('#vault-lock')); await wrongIn(card); await push('I do not remember it', card); const help = await until(() => $('#vault-forgotten .set-panel') && $('#vault-forgotten')); await push('With a finger, a face or a PIN', help); const wrong = await wrongIn(help)
     return { ways: [...help.querySelectorAll('.set-row strong')].map(one => one.textContent), anew: /Your finger will not open it any more/.test(help.textContent), wrong }`,
  )
  assert.deepEqual(locked, { ways: ['With your finger', 'The sheet for the drawer', 'An older copy', 'Begin anew, with a new file'], anew: true, wrong: 'It was not confirmed that it is you.' })
  away(false)
  const changed = await run(
    `await push('With a finger, a face or a PIN', $('#vault-forgotten')); const card = await asked(); const fields = card.querySelectorAll('input').length; await until(() => !$('#vault-forgotten')); write([args[0], 'another one here'], card); await push('Change', card); const differs = await wrongIn(card); write(args[0], card); await push('Change', card); const told = await until(() => /changed/.test(said()) && said())
     const back = await until(() => vault.state().hello.on); await until(() => $('#vault')); return { fields, differs, told, back, strip: /^The main password was changed on .+ with a finger or the PIN, without the old one$/.test(await until(strip)) }`,
    NEW,
  )
  assert.deepEqual(changed, { fields: 2, differs: 'It is not the same.', told: 'The main password was changed', back: true, strip: true })

  // The next opening says it, also to whoever never looks into that window.
  const next = await run(
    `$('#vault .glass-close').click(); message().querySelector('.glass-control:last-child').click(); await lock(); const old = await vault.ask('unlock', { password: args[1] }).catch(({ wrong }) => wrong); await IOUtils.writeUTF8(PathUtils.join(args[2], 'away'), ''); window.openTrustedLinkIn('about:logins', 'tab'); const before = /without the old one/.test((await until(() => $('#vault-lock .vault-renewed')))?.textContent); $('#vault-lock .glass-close').click(); await IOUtils.remove(PathUtils.join(args[2], 'away')); await vault.ask('hello'); const told = await until(() => /without the old one/.test(said()) && said()); await wait(900); await push('See why', message()); await until(() => $('#vault')); return { old, before, told: Boolean(told), strip: Boolean(await until(strip)), new_: await vault.ask('check', { password: args[0] }) }`,
    NEW,
    PASSWORD,
    folder,
  )
  assert.deepEqual(next, { old: 'password', before: true, told: true, strip: true, new_: true })
  await sound()
})

test('whoever goes back without knowing the main password can choose another one first', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await start(t)
  const seen = await run(
    `await vault.ask('helloOn', { password: args[0] }); await until(() => vault.state().hello.on); await settings(); await push('Go back', $('[data-setting="vaultEnd"]')); await push('I do not remember it', await asked()); const card = await until(() => $('#vault-ask')?.querySelectorAll('input').length === 2 && $('#vault-ask')); write(args[1], card); await push('Change', card); await until(() => /changed/.test(said())); const on = vault.isOn()
     await push('Go back', $('[data-setting="vaultEnd"]')); const last = await asked(); write(args[1], last); await push('Go back', last); return { on, off: await until(() => !vault.isOn()) }`,
    PASSWORD,
    NEW,
  )
  assert.deepEqual(seen, { on: true, off: true })
  assert.equal(await run(`return vault.ask('take', { file: args[0], password: args[1] })`, path.join(home, 'a.kdbx'), NEW), true)
  await sound()
})
