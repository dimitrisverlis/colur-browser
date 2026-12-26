// The installer, used as a person does it, on a desktop that nobody sees. It really installs the browser for whoever runs
// this, into a folder of its own, and removes it again. So it only runs when it is asked to:
//   INSTALL=1 node --test tests/setup.test.mjs      after scripts/package.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { launch } from './lib/browser.mjs'
import { site } from './lib/site.mjs'

const brand = JSON.parse(readFileSync(path.join(root, 'brand.json'), 'utf8'))
const setup = process.env.SETUP ?? path.join(root, 'obj-release', 'dist', `${brand.exe}-setup.exe`)
const listed = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${brand.name}`

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
// Other tests may run at the same time, and their windows must not be taken for those of this one.
const script = (name, args, options) => ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tests', 'lib', `${name}.ps1`), ...args, '-Desktop', 'browser-setup'], options]
const hands = (...args) => JSON.parse(execFileSync(...script('desktop', args, { encoding: 'utf8' })))
const registry = key => {
  try {
    return execFileSync('reg', ['query', key, '/s'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}
/** Where an icon leads, or nothing when it is not there. */
const iconIn = folder => execFileSync('powershell', ['-NoProfile', '-Command', `$file = Join-Path ([Environment]::GetFolderPath('${folder}')) '${brand.name}.lnk'; if (Test-Path -LiteralPath $file) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; (New-Object -ComObject WScript.Shell).CreateShortcut($file).TargetPath }`], { encoding: 'utf8' }).trim()

async function until(what, found, ms = 60_000) {
  const end = Date.now() + ms
  for (;;) {
    const value = await found()
    if (value) return value
    if (Date.now() > end) throw new Error(`Waited for nothing: ${what}`)
    await wait(200)
  }
}

const own = () => hands('-Do', 'list', '-Kind', 'BrowserSetup')[0]
const says = words => until(`the installer says “${words}”`, () => {
  const seen = own()
  return seen?.inside.some(one => one.includes(words)) && seen
})
const press = async name => {
  await wait(450) // Nothing can be pressed in the first moment.
  hands('-Do', 'press', '-Kind', 'BrowserSetup', '-Name', name)
}
/** With the keyboard, as people do who cannot use a mouse. */
const enter = async name => {
  await wait(450)
  hands('-Do', 'enter', '-Kind', 'BrowserSetup', '-Name', name)
}
/** The title of the browser's window is that of its page. */
const browserWindow = () => hands('-Do', 'list', '-Kind', 'MozillaWindowClass')[0]

test('the installer', { skip: !process.env.INSTALL && 'It installs the browser for real, so it has to be asked for: INSTALL=1', timeout: 400_000 }, async t => {
  assert.equal(registry(listed), '', `${brand.name} is installed on this computer already. This test would remove it.`)
  const base = mkdtempSync(path.join(os.tmpdir(), 'browser-setup-'))
  // Many people have such names.
  const folder = path.join(base, 'Ο φάκελός μου', brand.name)
  const program = path.join(folder, `${brand.exe}.exe`)
  const profile = path.join(base, 'profile')
  mkdirSync(profile)
  writeFileSync(path.join(profile, 'user.js'), ['custom.guide.done', 'custom.mail.asked'].map(name => `user_pref("${name}", true);\n`).join('') + 'user_pref("intl.locale.requested", "en-US");\n')
  /** The browser that the installer opens must not touch the pages and passwords of whoever runs this. */
  const env = { ...process.env, XRE_PROFILE_PATH: profile, XRE_PROFILE_LOCAL_PATH: profile, MOZ_CRASHREPORTER_DISABLE: '1' }
  const run = (file, line, also, how = env) => {
    const child = spawn(...script('hidden', ['-Program', file, '-Line', line, '-Also', also], { env: how, stdio: ['ignore', 'ignore', 'inherit'] }))
    return new Promise(resolve => child.on('exit', resolve))
  }
  const data = () => ['APPDATA', 'LOCALAPPDATA'].map(name => path.join(process.env[name], brand.dataFolder)).map(one => (existsSync(one) ? readdirSync(one).join() : ''))
  const dataBefore = data()
  // What a person has put into the browser's folder belongs to them.
  const mine = [path.join(folder, 'my letter.txt'), path.join(folder, 'uninstall', 'my note.txt')]
  const mineIsThere = () => assert.deepEqual(mine.map(file => existsSync(file)), [true, true])
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))

  await t.test('one press installs the browser and opens it', async () => {
    const ended = run(setup, `/language en /noicon /folder "${folder}"`, brand.exe)
    const first = await says('Button: Install')
    assert.ok(first.inside.includes('Button: Options'))
    await press('Install')
    await until('its window', browserWindow)
    await until('the installer goes', () => !own(), 15_000)
    assert.ok(existsSync(program))
    assert.deepEqual(readdirSync(path.dirname(folder)), [brand.name], 'nothing is left beside it')
    hands('-Do', 'close', '-Kind', 'MozillaWindowClass')
    assert.equal(await ended, 0)
  })

  let id
  await t.test('Windows knows it by its own name', () => {
    const entry = registry(listed)
    assert.match(entry, new RegExp(`DisplayVersion\\s+REG_SZ\\s+${brand.version.replaceAll('.', '\\.')}\\s`))
    for (const words of [`DisplayName    REG_SZ    ${brand.name}`, `Publisher    REG_SZ    ${brand.vendor}`, `InstallLocation    REG_SZ    `, 'UninstallString', 'EstimatedSize']) assert.ok(entry.includes(words), `${words}\n${entry}`)
    id = new RegExp(`${brand.name}-([0-9A-F]+) `).exec(registry('HKCU\\Software\\RegisteredApplications'))?.[1]
    assert.ok(id)
    const all = [entry, registry(`HKCU\\Software\\Clients\\StartMenuInternet\\${brand.name}-${id}`), ...['HTML', 'PDF', 'URL'].map(kind => registry(`HKCU\\Software\\Classes\\${brand.name}${kind}-${id}`))]
    for (const one of all) {
      assert.ok(one.length > 100)
      assert.doesNotMatch(one, /firefox|mozilla/i)
    }
    assert.equal(iconIn('Programs'), program)
    assert.equal(iconIn('Desktop'), '', 'nobody wanted one there')
  })

  await t.test('and the browser knows that it is installed', async () => {
    const browser = await launch({ program, kind: 'release', visible: 'hidden', settings: { 'custom.guide.done': true, 'intl.locale.requested': 'en-US' } })
    try {
      const seen = await browser.chrome(`const { opensLinks, lacksIcon } = await import('chrome://custom/content/system.mjs')
        return { links: await opensLinks(), lacksIcon: await lacksIcon(), id: Cc['@mozilla.org/windows-taskbar;1'].getService(Ci.nsIWinTaskbar).defaultGroupId }`)
      assert.deepEqual(seen, { links: 'no', lacksIcon: true, id })
    } finally {
      await browser.close()
    }
  })

  await t.test('once more while it is open: it closes, and opens again with its pages', async () => {
    for (const file of mine) writeFileSync(file, 'mine')
    mkdirSync(path.join(folder, 'My empty folder'))
    const web = await site({ '/': '<!doctype html><title>My open page</title><h1>Hello</h1>' })
    try {
      const open = run(program, web.url, brand.exe)
      await until('the page', () => browserWindow()?.title.startsWith('My open page'))
      const { process: before } = browserWindow()
      const ended = run(setup, '/language en', brand.exe)
      const seen = await says('Button: Install again')
      assert.ok(seen.inside.some(one => one.includes('is open')), JSON.stringify(seen))
      await press('Install again')
      await open
      const after = await until('its window', () => {
        const now = browserWindow()
        return now && now.process !== before && now.title.startsWith('My open page') && now
      })
      assert.notEqual(after.process, before)
      await until('the installer goes', () => !own(), 15_000)
      assert.deepEqual(readdirSync(path.dirname(folder)), [brand.name])
      mineIsThere()
      hands('-Do', 'close', '-Kind', 'MozillaWindowClass')
      assert.equal(await ended, 0)
    } finally {
      await web.close()
    }
  })

  await t.test('two people have it open: both close, and both are there again with their pages', async () => {
    // Each of them has a browser of their own, which is told apart by its folder (people.sys.mjs).
    const web = await site({ '/one': '<!doctype html><title>Page of Maria</title>', '/two': '<!doctype html><title>Page of Nikos</title>' })
    const others = path.join(base, 'nikos')
    mkdirSync(others)
    writeFileSync(path.join(others, 'user.js'), readFileSync(path.join(profile, 'user.js')))
    const { XRE_PROFILE_PATH: _, XRE_PROFILE_LOCAL_PATH: __, ...plain } = env
    const windows = () => hands('-Do', 'list', '-Kind', 'MozillaWindowClass').filter(({ title }) => title.startsWith('Page of'))
    try {
      const open = [run(program, `--profile "${profile}" ${web.url}one`, brand.exe, plain)]
      await until('the first one', () => windows().length === 1)
      open.push(run(program, `--new-instance --profile "${others}" ${web.url}two`, brand.exe, plain))
      const before = await until('both', () => windows().length === 2 && windows().map(({ process: id }) => id))
      const ended = run(setup, '/language en', brand.exe, plain)
      await says('Button: Install again')
      await press('Install again')
      await Promise.all(open)
      const after = await until('both again', () => {
        const now = windows()
        return now.length === 2 && now.every(({ process: id }) => !before.includes(id)) && now
      })
      assert.deepEqual(after.map(({ title }) => title.slice(0, 13)).sort(), ['Page of Maria', 'Page of Nikos'])
      await until('the installer goes', () => !own(), 15_000)
      for (let left = 2; left && windows().length; left--) {
        hands('-Do', 'close', '-Kind', 'MozillaWindowClass')
        await wait(1500)
      }
      assert.equal(await ended, 0)
    } finally {
      await web.close()
    }
  })

  await t.test('Enter on “Cancel” removes nothing', async () => {
    const ended = run(path.join(folder, 'uninstall', 'helper.exe'), '/language en', brand.name)
    await says(`Remove ${brand.name}?`)
    await enter('Cancel')
    await ended
    assert.ok(existsSync(program))
    assert.notEqual(registry(listed), '')
  })

  await t.test('it goes away again and leaves nothing but what the person kept', async () => {
    const ended = run(path.join(folder, 'uninstall', 'helper.exe'), '/language en', brand.name)
    await says(`Remove ${brand.name}?`)
    await press('Delete my data too')
    await says('Delete my data too, on')
    await wait(600) // The second half of a double press does not count.
    await press('Delete my data too')
    await says('Delete my data too, off')
    await press('Remove')
    await says('was removed')
    await press('Close')
    await ended
    mineIsThere()
    assert.deepEqual(readdirSync(folder).sort(), ['My empty folder', 'my letter.txt', 'uninstall'])
    assert.equal(registry(listed), '')
    assert.ok(!registry('HKCU\\Software\\RegisteredApplications').includes(id))
    for (const key of [`HKCU\\Software\\Clients\\StartMenuInternet\\${brand.name}-${id}`, ...['HTML', 'PDF', 'URL'].map(kind => `HKCU\\Software\\Classes\\${brand.name}${kind}-${id}`), `HKCU\\Software\\Classes\\Applications\\${brand.exe}.exe`]) assert.equal(registry(key), '', key)
    assert.ok(!registry('HKCU\\Software\\Classes\\AppUserModelId').includes(id))
    assert.equal(iconIn('Programs'), '')
    assert.deepEqual(data(), dataBefore)
  })
  // The remover works from a copy of itself, which cannot delete itself.
  for (const name of readdirSync(os.tmpdir()).filter(name => name.startsWith(`${brand.name}-remove-`))) rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
})
