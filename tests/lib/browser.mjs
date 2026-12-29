// Starts one of our builds for a test. It always uses its own temporary profile, never the
// data of a Firefox that is installed on this computer.
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { engine, root } from '../../scripts/moz.mjs'
import { connect, patience } from './marionette.mjs'
import { end, openProgram, whenOver } from './open.mjs'
import { canBeTold, ownFolder } from './own-folder.mjs'

const windows = process.platform === 'win32'

export function programPath(kind) {
  const { exe } = JSON.parse(readFileSync(path.join(root, 'brand.json'), 'utf8'))
  // Quick builds use the program file that Mozilla built, so it keeps Mozilla's name.
  const name = kind === 'quick' ? 'firefox' : exe
  const dist = path.join(root, `obj-${kind}`, 'dist')
  // On a Mac a program is a folder of its own.
  const bundle = process.platform === 'darwin' && existsSync(dist) && readdirSync(dist).find(one => one.endsWith('.app'))
  return bundle ? path.join(dist, bundle, 'Contents', 'MacOS', name) : path.join(dist, 'bin', windows ? `${name}.exe` : name)
}

/** Where folders for a moment lie. On a Mac the usual word for it leads there only by a link, and the browser says where that ends. */
export const forNow = windows ? os.tmpdir() : realpathSync(os.tmpdir())

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/** The folders of those that no test has closed. One that has started again by itself still uses its own, so they go at the very end. */
const left = new Set()
process.once('exit', () => left.forEach(own => own.forget()))

/** A Mac leaves a program that another one has started behind all others, and nobody could write in its window. */
export const toTheFront = process.platform === 'darwin' ? ['--foreground'] : []

const settingsFile = settings =>
  Object.entries(settings)
    .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
    .join('')

export async function launch({
  kind = process.env.BUILD ?? 'release',
  // PROGRAM tests a packed or installed copy, exactly as people get it.
  program = process.env.PROGRAM ?? programPath(kind),
  // false: no window at all. 'hidden': a real window where nobody sees it (open.mjs).
  // true: on the screen of whoever works on this computer, only for pictures with the glass of Windows.
  visible = false,
  settings = {},
  env = {},
  args = [],
  prepare = () => {},
  // That of an earlier start goes on where it was.
  profile = mkdtempSync(path.join(forNow, 'browser-test-')),
} = {}) {
  if (!existsSync(program)) throw new Error(`Not built yet: ${program}`)
  // Whoever works here can have this browser themselves. What it keeps outside of a profile is theirs, so this one has a place of its own.
  const own = env.XUL_APP_FILE || env.MOZ_APP_DATA || !canBeTold(program) ? null : ownFolder({ program })
  if (own) left.add(own)
  const port = await freePort()
  writeFileSync(
    path.join(profile, 'user.js'),
    settingsFile({
      'marionette.port': port,
      // Without this the browser gets settings made for tests and no longer behaves as it does for people.
      'remote.prefs.recommended': false,
      'browser.shell.checkDefaultBrowser': false,
      // Windows that lie behind another one stop drawing. Tests that run at the same time cover each other.
      'widget.windows.window_occlusion_tracking.enabled': false,
      // No test ever looks at the other browsers of whoever works here, not even for their list of names (old-browser.sys.mjs).
      'custom.elsewhere.test': path.join(profile, 'nobody'),
      // Computers for tests mostly have no graphics card. They all look alike, except in the test about that (weak.test.mjs).
      'custom.computer.test': 'strong',
      // It would ask GitHub whether there is a newer one than this, and fetch it (update.test.mjs has a GitHub of its own).
      'app.update.disabledForTesting': true,
      // Every new folder would fetch four megabytes of certificates from Mozilla.
      'security.remote_settings.intermediates.enabled': false,
      ...settings,
    }),
  )

  prepare(profile)

  const line = [
    '--marionette',
    '--remote-allow-system-access',
    '--new-instance',
    '--profile',
    profile,
    ...(windows ? ['--wait-for-browser'] : []),
    ...toTheFront,
    ...(visible ? [] : ['--headless']),
    ...args,
  ]
  const child = await openProgram(program, line, {
    visible,
    env: {
      // The same as the first word of the line, but it counts from the first moment on (old-browser.sys.mjs).
      MOZ_MARIONETTE: '1',
      // Quick builds would send crashes to Mozilla, so sending is off unless a test turns it on.
      MOZ_CRASHREPORTER_DISABLE: '1',
      // Our builds read files from these folders. Without this the sandbox around web pages
      // blocks them and every page test hangs.
      MOZ_DEVELOPER_REPO_DIR: engine,
      MOZ_DEVELOPER_OBJ_DIR: path.join(root, `obj-${kind}`),
      ...own?.env,
      ...env,
    },
  })
  const exited = whenOver(child)

  let browser
  try {
    browser = await connect({ port })
  } catch (error) {
    end(child)
    throw error
  }

  return {
    ...browser,
    profile,
    exited,
    async close() {
      const timer = setTimeout(end, 15_000 * patience, child)
      // A test may have closed it like a person does. On a Mac the system opens a new version, so that one is no child of ours, and it would stay open.
      await browser.quit()
      await exited
      clearTimeout(timer)
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      own?.forget()
      left.delete(own)
    },
  }
}
