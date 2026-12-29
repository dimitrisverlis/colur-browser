// Keys for ssh in the locked file, as somebody meets them in the browser: a new one, those that lay openly in a folder, and what Git has to know.
// Everything lies in a made-up folder, also the settings of Git. How the program gives the keys away is tried in keys-ssh.test.mjs.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { skip as noKeys } from './lib/keys.mjs'
import { begin, MADE, PASSWORD } from './lib/vault.mjs'

const maker = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'OpenSSH', 'ssh-keygen.exe')
const skip = noKeys || (!existsSync(maker) && 'this Windows has no ssh')
const hasGit = !spawnSync('git', ['--version']).error

const OPEN = `window.openTrustedLinkIn('about:logins', 'tab'); const all_ = await until(() => $('#vault .vault-find') && $('#vault')); await push('Add', all_); await until(list); list().activateItem([...list().querySelectorAll('.click-line, menuitem')].find(one => /SSH key/.test(one.label ?? one.textContent))); const card = await until(() => $('#vault-ssh'))`

test('a new key, and those that lay in a folder', { skip, timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  const folder = path.join(home, '.ssh')
  mkdirSync(folder, { recursive: true })
  for (const [name, words] of [['id_ed25519', ''], ['work', 'a word for it']]) execFileSync(maker, ['-q', '-t', 'ed25519', '-C', name, '-N', words, '-f', path.join(folder, name)])
  writeFileSync(path.join(folder, 'known_hosts'), 'github.com ssh-ed25519 AAAA\n')
  const mine = readFileSync(path.join(folder, 'id_ed25519.pub'), 'utf8').split(' ').slice(0, 2).join(' ')

  execFileSync(maker, ['-q', '-t', 'ed25519', '-C', 'server', '-N', '', '-f', path.join(folder, 'server')])

  const names = await run(`${MADE} ${OPEN}; await until(() => card.querySelectorAll('.set-group .set-row').length); return [...card.querySelectorAll('.set-group .set-row')].map(row => row.querySelector('.set-words').textContent)`, home, PASSWORD)
  assert.deepEqual(names, ['id_ed25519', 'server', 'work'], 'only what is a key')

  const made = await run(`const card = $('#vault-ssh'); await wait(1100); await push('Make it', card); const isAsked = document.activeElement === card.querySelector('input'); card.querySelector('input').value = 'GitHub'; await push('Make it', card); return [isAsked, (await until(() => card.querySelector('.vault-public'))).textContent]`)
  assert.equal(made[0], true)
  assert.match(made[1], /^ssh-ed25519 [\w+/=]+ GitHub$/)

  const row = name => `[...card.querySelectorAll('.set-group .set-row')].find(row => row.textContent.includes('${name}'))`
  const brought = await run(
    `const card = $('#vault-ssh'); const first = ${row('id_ed25519')}; await push('Bring it', first); await until(() => /It is here/.test(first.textContent)); await push('Delete the file', first); const still = await IOUtils.exists(args[0]); await wait(1100); await push('Yes, delete it', first); await until(() => /has been deleted/.test(first.textContent))
     await push('Bring it', ${row('work')}); const asked = await until(() => [...card.querySelectorAll('.set-row')].find(row => /a password of its own/.test(row.textContent))); const field = asked.querySelector('input'); field.value = 'no'; await push('Bring it', asked); const wrong = await until(() => asked.querySelector('.set-wrong').textContent)
     field.value = 'a word for it'; await push('Bring it', asked); await until(() => /It is here/.test(card.textContent.replace(first.textContent, ''))); return { still, wrong }`,
    path.join(folder, 'id_ed25519'),
  )
  assert.deepEqual(brought, { still: true, wrong: 'This is not the password.' })
  assert.deepEqual(readdirSync(folder).sort(), ['id_ed25519.pub', 'known_hosts', 'server', 'server.pub', 'work', 'work.pub'], 'only what somebody has said yes to')

  // Another key comes under the same name before somebody says yes, and that one is nowhere else.
  await run(`const card = $('#vault-ssh'); const line = ${row('server')}; await push('Bring it', line); await until(() => /It is here/.test(line.textContent)); await push('Delete the file', line)`)
  writeFileSync(path.join(folder, 'server'), readFileSync(path.join(folder, 'work')))
  assert.match(await run(`const card = $('#vault-ssh'); await wait(1100); const line = [...card.querySelectorAll('.set-group .set-row')].find(row => button('Yes, delete it', row)); await push('Yes, delete it', line); await until(() => /has changed/.test(line.textContent)); return line.textContent`), /^The file has changed since it was brought here, and has stayed there/)
  assert.ok(existsSync(path.join(folder, 'server')))

  const kept = await run(`$('#vault-ssh .glass-close').click(); const card = $('#vault'); await press(card.querySelector('[data-group="ssh"]')); const rows = [...card.querySelectorAll('.vault-row .glass-title')].map(one => one.textContent); await press([...card.querySelectorAll('.vault-row')].find(row => row.textContent.includes('id_ed25519'))); const thing = card.querySelector('.vault-thing'); await until(() => /Public part/.test(thing.textContent)); return [rows, thing.textContent]`)
  assert.deepEqual(kept[0], ['GitHub', 'id_ed25519', 'server', 'work'])
  assert.ok(kept[1].includes(mine), 'it is the same key')
  assert.ok(!kept[1].includes('KeeAgent'))
  await sound()
})

test('Git is told where the keys are, and hears nothing without a yes', { skip: skip || (!hasGit && 'there is no Git here'), timeout: 90_000 }, async t => {
  const { home, run, sound } = await begin(t)
  mkdirSync(home, { recursive: true })
  const file = path.join(home, '.gitconfig')
  const before = '[user]\n\tname = Maria\n[core]\n\tsshCommand = C:/another/ssh.exe\n'
  writeFileSync(file, before)
  const value = name => spawnSync('git', ['config', '--file', file, '--get', name], { encoding: 'utf8' }).stdout.trim()
  const lines = `[...card.querySelectorAll('.vault-line')].map(one => one.querySelector('.vault-label').textContent + ' | ' + one.querySelector('small').textContent)`
  const seen = await run(
    `${MADE} await vault.ask('sshNew', { title: 'GitHub' }); window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); const more = $('.set-pane > .set-rarer'); if (more.ariaExpanded === 'false') more.click(); await wait(300)
     await push('Look at it', $('[data-setting="vaultGit"]')); const card = await until(() => $('#vault-git .vault-line') && $('#vault-git')); const first = ${lines}; await press(card.querySelector('[role="switch"]')); await until(() => card.querySelectorAll('.vault-line').length === 5); return [first, ${lines}]`,
    home,
    PASSWORD,
  )
  assert.deepEqual(seen, [
    ['core.sshCommand | now: C:/another/ssh.exe'],
    ['core.sshCommand | now: C:/another/ssh.exe', 'gpg.format | now: nothing', 'gpg.ssh.program | now: nothing', 'user.signingkey | now: nothing', 'commit.gpgsign | now: nothing'],
  ])
  assert.equal(readFileSync(file, 'utf8'), before, 'nothing has happened yet')

  await run(`await wait(1100); await push('Change them', $('#vault-git')); await until(() => !$('#vault-git'))`)
  assert.equal(await run(`return said()`), 'Git takes the keys from here')
  assert.deepEqual(['core.sshcommand', 'gpg.format', 'commit.gpgsign', 'user.name'].map(value), ['C:/WINDOWS/System32/OpenSSH/ssh.exe', 'ssh', 'true', 'Maria'].map((one, at) => (at ? one : value('core.sshcommand'))))
  assert.match(value('core.sshcommand'), /^[A-Z]:\/windows\/system32\/openssh\/ssh\.exe$/i)
  assert.match(value('user.signingkey'), /^key::ssh-ed25519 \S+$/)
  await run(`await push('Undo', $('#toast'))`)
  const before_ = ['C:/another/ssh.exe', '', '', '', 'Maria']
  const names = ['core.sshcommand', 'gpg.format', 'commit.gpgsign', 'user.signingkey', 'user.name']
  // Git is started once for each of them.
  for (const end = Date.now() + 10_000; Date.now() < end && String(names.map(value)) !== String(before_); ) await new Promise(resolve => setTimeout(resolve, 200))
  assert.deepEqual(names.map(value), before_)

  // Also much later, and without what somebody has changed there by hand since.
  const open = `await push('Look at it', $('[data-setting="vaultGit"]')); const card = await until(() => $('#vault-git .vault-line') && $('#vault-git'));`
  assert.equal(await run(`${open} const canGoBack = Boolean(button('As it was before', card)); await push('Change them', card); await wait(1100); if (card.isConnected && button('Change them', card)) await push('Change them', card); await until(() => !$('#vault-git')); return canGoBack`), false)
  assert.match(value('core.sshcommand'), /openssh/i)
  await run(`${open} await press(card.querySelector('[role="switch"]')); await until(() => card.querySelectorAll('.vault-line').length === 5); await wait(1100); await push('Change them', card); await until(() => !$('#vault-git'))`)
  spawnSync('git', ['config', '--file', file, 'gpg.format', 'x509'])
  await run(`${open} await push('As it was before', card); await until(() => !$('#vault-git')); await wait(300)`)
  assert.equal(await run(`return said()`), 'The settings of Git are as they were before')
  assert.deepEqual(names.map(value), before_.with(1, 'x509'))
  await sound()
})
