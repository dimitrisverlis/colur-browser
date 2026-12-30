// What the tests about several people share (people.sys.mjs). Such a test cannot begin with a folder of its own for one person, as all
// others do: it is about the list of people itself. So the program gets another name for the folder in which it keeps everything, and
// that folder is deleted afterwards. Nobody's own browser is touched.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { engine, root } from '../../scripts/moz.mjs'
import { forNow, programPath, toTheFront } from './browser.mjs'
import { connect, patience } from './marionette.mjs'
import { end, openProgram } from './open.mjs'
import { ownFolder } from './own-folder.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
/** Where the browser keeps the folders of all people. Linux has no folder more for that. */
export const peopleIn = roaming => (process.platform === 'linux' ? roaming : path.join(roaming, 'Profiles'))
/** How the list of the engine names one of them. */
export const inList = folder => (process.platform === 'linux' ? folder : `Profiles/${folder}`)

const HELP = `
  const People = ChromeUtils.importESModule('resource://custom/people.sys.mjs')
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (test, ms = 12000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const $ = name => document.querySelector(name), all = name => [...document.querySelectorAll(name)]
  const pages = () => [...Services.wm.getEnumerator('navigator:browser')].flatMap(one => one.gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser.currentURI.spec))
`

/** A computer with nobody on it yet. `start` opens the browser as from its icon, or with an address as Windows does it for a link, and
 * gives back what drives it. The `settings` are only for this start. `next` says how the one is reached that the browser itself opens
 * next. `make` fills the folder in which other browsers would keep their data (old-browser.mjs), and `old` is what it gives back. None of
 * these browsers looks at the real ones. `letters` stand in the names of all their folders, where Windows has them. `early` are settings that the
 * engine reads before all others, as lines of a file for them. With `at` a start takes a copy of the program that lies elsewhere. */
export function crowd(t, make = () => null, { letters = '', early = '' } = {}) {
  const data = mkdtempSync(path.join(forNow, 'crowd-'))
  const old = make(data)
  const kind = process.env.BUILD ?? 'release'
  const program = process.env.PROGRAM ?? programPath(kind)
  const own = ownFolder({ program, letters })
  const { roaming } = own
  const running = []
  const open = []

  t.after(async () => {
    // One that has started again by itself does not belong to whoever started it first.
    await Promise.race([Promise.all(open.map(one => one.quit().catch(() => {}))), wait(5000)])
    running.forEach(end)
    // On a Mac the system opens a browser again, so that one belongs to nobody here. It would stay in front of whatever the next test opens.
    if (process.platform === 'darwin') spawnSync('pkill', ['-KILL', '-f', path.resolve(program, '../..')])
    await wait(600)
    rmSync(data, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
    own.forget()
  })

  // Each of them takes a free port, and writes down in its folder which one. With the same number for two of them the second one would end.
  const settingsOf = (settings = {}) => ({
    ...own.env,
    MOZ_MARIONETTE: '1',
    MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1',
    // Without this the browser gets settings made for tests and no longer behaves as it does for people. The others come too late for it.
    MOZ_DEFAULT_PREFS: `pref("remote.prefs.recommended", false);${early}`,
    MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS: JSON.stringify({
      'marionette.port': 0,
      'browser.shell.checkDefaultBrowser': false,
      'intl.locale.requested': 'en-US',
      'ui.prefersReducedMotion': 1,
      'widget.windows.window_occlusion_tracking.enabled': false,
      'custom.elsewhere.test': data,
      'custom.computer.test': 'strong',
      ...settings,
    }),
    MOZ_CRASHREPORTER_DISABLE: '1',
    MOZ_DEVELOPER_REPO_DIR: engine,
    MOZ_DEVELOPER_OBJ_DIR: path.join(root, `obj-${kind}`),
  })

  const reached = new Set()
  function whereNow(folder) {
    const all = peopleIn(roaming)
    for (const name of existsSync(all) ? readdirSync(all) : []) {
      const file = path.join(all, name, 'MarionetteActivePort')
      if ((folder && name !== folder) || !existsSync(file)) continue
      const which = `${name} ${statSync(file).mtimeMs}`
      if (!reached.has(which)) return { which, port: Number(readFileSync(file, 'utf8')) }
    }
    return null
  }

  /** The next one that opens, or the one with this folder. */
  async function reach(folder, timeout = 40_000) {
    const end = Date.now() + timeout * patience
    let found
    while (!(found = whereNow(folder))?.port) {
      if (Date.now() > end) throw new Error('No browser has opened')
      await wait(200)
    }
    reached.add(found.which)
    const browser = await connect({ port: found.port })
    // Whatever it opens belongs to this test too. Without these it would look into the folder of whoever works here.
    await browser.chrome(`for (const [name, value] of Object.entries(args[0])) Services.env.set(name, value)`, settingsOf())
    open.push(browser)
    return { ...browser, run: (code, ...args) => browser.chrome(HELP + code, ...args) }
  }

  return {
    old,
    roaming,
    /** What the list of the engine says at this moment: { usual, asks }, the folder of whoever is opened, and whether it asks first. */
    list() {
      const [, part = ''] = readFileSync(path.join(roaming, 'profiles.ini'), 'utf8').split('[').find(one => one.includes('StoreID='))?.split(']') ?? []
      return { usual: /^Path=(.*)$/m.exec(part)?.[1].trim(), asks: /^ShowSelector=1/m.test(part) }
    },
    reach,
    async start({ address, args = [], env = {}, settings, folder, isExpected = true, at = program } = {}) {
      const line = address ? ['-osint', '-url', address] : [...(process.platform === 'win32' ? ['--wait-for-browser'] : []), ...toTheFront, ...args]
      running.push(await openProgram(at, line, { env: { ...settingsOf(settings), ...env } }))
      return isExpected ? reach(folder) : { reach }
    },
    exists: folder => existsSync(path.join(roaming, folder)),
    /** Presses these, one after the other, in the window that asks who is there before anybody's browser opens. Gives back which ones. */
    press: (...names) =>
      new Promise(resolve => {
        const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tests/lib/press-there.ps1'), '-Title', 'Who is there?', '-Names', names.join('|')], { windowsHide: true })
        let words = ''
        for (const from of [child.stdout, child.stderr]) from.on('data', part => (words += part))
        child.on('exit', () => resolve(words.trim()))
      }),
  }
}

/** What a person reads and presses in the window about people. */
export const WINDOW = `
  const win = () => $('#people')
  const press = async words => { const one = await until(() => [...win().querySelectorAll('button')].find(button => button.checkVisibility() && !button.disabled && [button.textContent, button.ariaLabel].includes(words))); if (!one) throw new Error('No button: ' + words + ' among ' + [...win().querySelectorAll('button')].map(button => button.textContent || button.ariaLabel).join(' | ')); one.click(); await wait(200) }
  const head = () => win().querySelector('header h3').textContent
  const fields = () => [...win().querySelectorAll('input')]
  const write = (field, words) => { field.value = words; field.dispatchEvent(new Event('input')) }
  const fromMenu = async () => { all('.rail-brand').find(one => one.checkVisibility()).click(); const line = await until(() => all('#menu .menu-line').find(one => one.textContent === 'People')); line.click(); await until(() => win()?.querySelector('.moving button')) }
  const names = () => [...win().querySelectorAll('.set-about:has(.person-face) strong')].map(one => one.textContent)
  const brand = () => all('.rail-brand strong').find(one => one.checkVisibility()).textContent
`

/** What somebody new can be for. */
export const KINDS = ['For me, separatelyFor work, or for a second account. Everything looks as it does here.', 'For somebody elseIt begins with their own questions and settings.']

/** Somebody with a browser, who makes one more for `kind`. Gives back both. As soon as there are two, the browser asks at the start who
 * is there. Whoever has to press nothing there says no to that first, except in the tests about that question (`asks`). */
export async function two(t, { kind = 'For me, separately', name = 'Work', before = '', make, letters, settings, env, asks = false } = {}) {
  const people = crowd(t, make, { letters })
  const first = await people.start({ settings: { 'custom.guide.done': true, ...settings }, env })
  await first.run(before)
  await first.run(
    `${WINDOW} await fromMenu(); await press('Somebody new'); await press(args[0])
     const [who, mine] = fields(); write(who, args[1]); write(mine, 'Maria'); if (window.chosen) [...win().querySelectorAll('.set-choice')].find(one => one.textContent.startsWith(window.chosen)).click(); await wait(1100); await press('Make it'); await until(() => names().length === 2)`,
    [...KINDS].find(one => one.startsWith(kind)),
    name,
  )
  const second = await people.reach()
  await second.run(`await until(() => People.me()); await People.everybody()`)
  // Whoever says something last also counts as the one who was there last. The other one hears of it a moment later, and until then would
  // write down that it still asks.
  if (!asks) {
    await second.run(`await People.askAtStart(false)`)
    await first.run(`const { currentProfile: mine } = Cc['@mozilla.org/toolkit/profile-service;1'].getService(Ci.nsIToolkitProfileService); await until(() => !mine.showProfileSelector)`)
  }
  return { people, first, second }
}
