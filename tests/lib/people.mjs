// What the tests about several people share (people.sys.mjs). Such a test cannot begin with a folder of its own for one person, as all
// others do: it is about the list of people itself. So the program gets another name for the folder in which it keeps everything, and
// that folder is deleted afterwards. Nobody's own browser is touched.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { engine, root } from '../../scripts/moz.mjs'
import { programPath } from './browser.mjs'
import { connect } from './marionette.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

const HELP = `
  const People = ChromeUtils.importESModule('resource://custom/people.sys.mjs')
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (test, ms = 12000) => { const end = Date.now() + ms; for (;;) { const value = await test(); if (value || Date.now() > end) return value; await wait(50) } }
  const $ = name => document.querySelector(name), all = name => [...document.querySelectorAll(name)]
  const pages = () => [...Services.wm.getEnumerator('navigator:browser')].flatMap(one => one.gBrowser.tabs.map(({ linkedBrowser }) => linkedBrowser.currentURI.spec))
`

/** The program reads the name of its folder in the letters of this Windows. Gives back how to write that, and whether it knows these at all. */
function lettersOfWindows() {
  const { stdout } = spawnSync('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { encoding: 'latin1', windowsHide: true })
  const all = new TextDecoder(`windows-${/REG_SZ\s+(125\d)/.exec(stdout)?.[1] ?? 1252}`).decode(Uint8Array.from({ length: 256 }, (_one, at) => at))
  return { knows: words => [...words].every(one => all.includes(one)), write: words => Buffer.from([...words].map(one => all.indexOf(one))) }
}

/** A computer with nobody on it yet. `start` opens the browser as from its icon, or with an address as Windows does it for a link, and
 * gives back what drives it. The `settings` are only for this start. `next` says how the one is reached that the browser itself opens
 * next. `make` fills the folder in which other browsers would keep their data (old-browser.mjs), and `old` is what it gives back. None of
 * these browsers looks at the real ones. `letters` stand in the names of all their folders, where Windows has them. */
export function crowd(t, make = () => null, { letters = '' } = {}) {
  const data = mkdtempSync(path.join(os.tmpdir(), 'crowd-'))
  const old = make(data)
  const number = Math.random().toString(36).slice(2, 10)
  const windows = lettersOfWindows()
  const name = `ColurTest-${windows.knows(letters) ? letters : ''}${number}`
  const kind = process.env.BUILD ?? 'release'
  const program = process.env.PROGRAM ?? programPath(kind)
  const [roaming, local] = [process.env.APPDATA, process.env.LOCALAPPDATA].map(folder => path.join(folder, name))
  // It has to lie beside the parts of the program.
  const about = path.join(path.dirname(program), 'browser', `ColurTest-${number}.ini`)
  const own = readFileSync(path.join(path.dirname(program), 'application.ini'), 'utf8')
  writeFileSync(about, windows.write(own.replace(/^Profile=.*$/m, `Profile=${name}`)))
  const running = []
  const open = []

  t.after(async () => {
    // One that has started again by itself does not belong to whoever started it first.
    await Promise.race([Promise.all(open.map(one => one.quit().catch(() => {}))), wait(5000)])
    for (const child of running) if (child.exitCode === null) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    await wait(600)
    for (const folder of [roaming, local, data]) rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
    rmSync(about, { force: true })
  })

  // Each of them takes a free port, and writes down in its folder which one. With the same number for two of them the second one would end.
  const settingsOf = (settings = {}) => ({
    XUL_APP_FILE: about,
    MOZ_MARIONETTE: '1',
    MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1',
    // Without this the browser gets settings made for tests and no longer behaves as it does for people. The others come too late for it.
    MOZ_DEFAULT_PREFS: 'pref("remote.prefs.recommended", false);',
    MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS: JSON.stringify({
      'marionette.port': 0,
      'browser.shell.checkDefaultBrowser': false,
      'intl.locale.requested': 'en-US',
      'ui.prefersReducedMotion': 1,
      'widget.windows.window_occlusion_tracking.enabled': false,
      'custom.elsewhere.test': data,
      ...settings,
    }),
    MOZ_CRASHREPORTER_DISABLE: '1',
    MOZ_DEVELOPER_REPO_DIR: engine,
    MOZ_DEVELOPER_OBJ_DIR: path.join(root, `obj-${kind}`),
  })

  const reached = new Set()
  function whereNow(folder) {
    const all = path.join(roaming, 'Profiles')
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
    const end = Date.now() + timeout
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
    async start({ address, args = [], env = {}, settings, folder, isExpected = true } = {}) {
      const line = address ? ['-osint', '-url', address] : ['--wait-for-browser', ...args]
      const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tests/lib/hidden.ps1'), '-Program', program, '-Line', line.join(' ')], {
        env: { ...process.env, ...settingsOf(settings), ...env },
        stdio: 'ignore',
        windowsHide: true,
      })
      running.push(child)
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
