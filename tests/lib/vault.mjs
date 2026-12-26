// What the tests about the locked passwords share: a browser with a program for passwords of its own, in a made-up folder, and hands that know
// the windows for it.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { keysPath } from './keys.mjs'
import { complaints, trial } from './window.mjs'

const HELP = `
  const vault = ChromeUtils.importESModule('resource://custom/vault.sys.mjs')
  const until = async (test, ms = 8000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(40) } }
  const button = (words, from) => [...from.querySelectorAll('button')].find(one => one.checkVisibility() && !one.disabled && (one.textContent.trim() === words || one.ariaLabel === words))
  const push = async (words, from = document) => { const one = await until(() => button(words, from)); if (!one) throw new Error('No button: ' + words + ' among ' + [...from.querySelectorAll('button')].map(one => one.textContent.trim() || one.ariaLabel).join(' | ')); one.scrollIntoView({ block: 'center' }); await press(one) }
  const said = () => $('#toast:not([hidden]) span:not(.glass-icon)')?.textContent ?? ''
  const login = (origin, name, words) => { const one = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo); one.init(origin, origin, null, name, words, 'user', 'pass'); return one }
  const pageAt = (x, y) => { const { left, top } = box(gBrowser.selectedBrowser); return [left + x, top + y] }
  const popup = () => document.getElementById('PopupAutoComplete')
  const lines = () => (popup().popupOpen ? [...popup().querySelectorAll('.field-row')].filter(one => one.checkVisibility()).map(one => one.querySelector('.field-title').textContent) : [])
  const begin = async () => { window.openPreferences(); await until(() => $('.set-nav')); await press($('.set-nav [data-section="passwords"]')); await push('Begin', $('[data-setting="vaultBegin"]')); await until(() => $('#vault-begin .vault-words')?.textContent); await wait(1100); $('#settings .glass-close').click(); return $('#vault-begin') }
  const unlock = async words => { const card = await until(() => $('#vault-lock')); card.querySelector('input').value = words; await push('Unlock', card); await until(() => !$('#vault-lock')) }
`

export async function begin(t, options = {}) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'vault-'))
  const home = path.join(folder, 'home')
  const browser = await trial(t, { pages: options.pages, settings: { 'custom.vault.test': home, 'security.dialog_enable_delay': 100, ...options.settings } })
  t.after(() => {
    spawnSync(keysPath(), ['--end', '--home', home])
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })
  const run = (code, ...args) => browser.hands(HELP + code, ...args)
  // Nobody may be touching this computer while the tests run, and then it would lock at once. And no test may ask for somebody's finger.
  assert.equal(await run(`await vault.ask('lockAfter', { minutes: 0 }); return (await vault.ask('state')).hello.can`), false)
  return { ...browser, run, home, sound: async () => assert.deepEqual(await complaints(browser), []) }
}

export const PASSWORD = 'pears on a warm roof'

/** A file with the first of the arguments as its folder and the second as its password, and everything from the browser in it. */
export const MADE = `await vault.ask('create', { file: PathUtils.join(args[0], 'a.kdbx'), password: args[1], name: 'Passwords' }); const { moveIn } = ChromeUtils.importESModule('resource://custom/vault-move.sys.mjs'); await moveIn();`
