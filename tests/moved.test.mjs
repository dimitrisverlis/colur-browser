// On a Mac and on Linux people put the program where they like, and move it later on. For the engine every place is a browser of its own, which begins with nothing. Here
// everything of theirs has to be there all the same (patches/moved.patch). On Windows our installer chooses the place, and there it is still as in the engine.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { forNow, programPath } from './lib/browser.mjs'
import { crowd, inList, peopleIn, two } from './lib/people.mjs'

const isMac = process.platform === 'darwin'
const program = process.env.PROGRAM ?? programPath(process.env.BUILD ?? 'release')
/** What belongs together. On a Mac that is the program itself, which is a folder. */
const whole = isMac ? path.resolve(program, '../../..') : path.dirname(program)
const skip = process.platform === 'win32' ? 'the installer chooses the place there' : (process.env.BUILD ?? 'release') === 'quick' && 'only our own engine does this'

/** Two places for the program, and how it is called in each of them. */
function places(t) {
  const folder = mkdtempSync(path.join(forNow, 'places-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))
  return ['first', 'second', 'third'].map(name => {
    const at = path.join(folder, name, path.basename(whole))
    return { at, program: path.join(at, path.relative(whole, program)) }
  })
}
const put = ({ at }) => cpSync(whole, at, { recursive: true, verbatimSymlinks: true })
const KEEP = `Services.prefs.setStringPref('custom.test.mine', args[0]); Services.prefs.savePrefFile(null); return PathUtils.profileDir`
const LOOK = `return [PathUtils.profileDir, Services.prefs.getStringPref('custom.test.mine', '')]`
/** Until it has really gone: the next one wants the same folder. */
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function close(browser) {
  await browser.quit()
  await wait(1500)
}

test('moved to another folder, it still has everything', { skip }, async t => {
  const [first, second] = places(t)
  const here = crowd(t)
  put(first)
  const before = await here.start({ at: first.program })
  const folder = await before.run(KEEP, 'mine')
  await close(before)

  renameSync(path.dirname(first.at), path.dirname(second.at))
  const after = await here.start({ at: second.program })
  assert.deepEqual(await after.run(LOOK), [folder, 'mine'])
  await close(after)
})

test('a second copy opens the same, and of several what was used last', { skip }, async t => {
  const [first, second, third] = places(t)
  const here = crowd(t)
  for (const one of [first, second, third]) put(one)
  const before = await here.start({ at: first.program })
  const folder = await before.run(KEEP, 'mine')
  await close(before)
  const copy = await here.start({ at: second.program })
  assert.deepEqual(await copy.run(LOOK), [folder, 'mine'], 'the copy beside it')
  await close(copy)

  // Whoever has used 0.14.0 at two places has two folders with things in them. A third place goes on with the newer one.
  const older = path.join(peopleIn(here.roaming), 'older.somebody')
  cpSync(folder, older, { recursive: true })
  const list = path.join(here.roaming, 'profiles.ini')
  const sections = readFileSync(list, 'utf8').split(/(?=^\[)/m)
  const at = sections.findIndex(part => part.startsWith('[Install'))
  sections[at] = sections[at].replace(/^Default=.*$/m, `Default=${inList('older.somebody')}`)
  const next = sections.filter(part => /^\[Profile\d+\]/.test(part)).length
  writeFileSync(list, `${sections.join('').trimEnd()}\n\n[Profile${next}]\nName=older\nIsRelative=1\nPath=${inList('older.somebody')}\n`)
  const long = new Date(Date.now() - 86_400_000)
  utimesSync(path.join(older, 'prefs.js'), long, long)
  const last = await here.start({ at: third.program })
  assert.deepEqual(await last.run(LOOK), [folder, 'mine'], 'the one that was used last')
  await close(last)
})

test('two copies share all people, whoever was there last', { skip, timeout: 150_000 }, async t => {
  const [copy] = places(t)
  put(copy)
  const { people, first, second } = await two(t)
  await close(second)
  await close(first)
  const NAMES = `return [(await until(() => People.me()))?.name, ...(await until(() => People.others().length && People.others())).map(({ name }) => name)]`
  const other = await people.start({ at: copy.program })
  const names = await other.run(NAMES)
  assert.deepEqual(names.toSorted(), ['Maria', 'Work'])

  // The copy changes over to the other person. The first program knows only the folder of the one before.
  const folder = await other.run(`const [next] = People.others(); await People.open(next); return PathUtils.filename(next.folder)`)
  const next = await people.reach(folder)
  await next.run(`await until(() => People.me()); await People.everybody()`)
  await close(other)
  await close(next)
  await wait(2000)
  assert.equal(people.list().usual, inList(folder))
  const again = await people.start()
  assert.deepEqual(await again.run(NAMES), [names[1], names[0]])
  await close(again)
})
