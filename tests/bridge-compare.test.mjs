// Which favourites have changed on which side, without any browser (bridge-compare.sys.mjs and favourites.js of the extension). Most of it
// are stories at random: somebody changes many things in two browsers at once, also in the middle of a letter, takes some of it back, and
// all of that with errors and with a browser that is closed on the way. In the end both have the same, nobody's favourite is lost and none
// is there twice.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { root } from '../scripts/moz.mjs'

const from = file => import(pathToFileURL(path.join(root, 'overlay/browser/components/custom/content', file)))
const { agree, compare, PLACES, settle, thoseThatCount } = await from('bridge-compare.sys.mjs')
const { carryOut, listOf } = await from('bridge/favourites.js')

/** The same stories each time. */
function chance(seed) {
  let state = seed
  const next = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  return { next, below: most => Math.floor(next() * most), pick: list => list[Math.floor(next() * list.length)] }
}

/** The favourites of one browser. */
class Side {
  count = 100
  clock = 1_000_000

  constructor(prefix, places = PLACES) {
    this.prefix = prefix
    this.all = new Map(places.map(id => [id, { id, isFolder: true, isPlace: true, children: [] }]))
  }

  add({ id = `${this.prefix}${this.count++}`, parent, title, address, added = (this.clock += 1000) }) {
    const folder = this.all.get(parent)
    if (!folder?.isFolder || this.all.has(id)) throw new Error('This cannot be there')
    const isFolder = address === undefined
    this.all.set(id, { id, parent, title, address, added, isFolder, children: isFolder ? [] : undefined })
    folder.children.push(id)
    return id
  }

  isIn(id, folder) {
    return id === folder || (this.all.has(id) && this.isIn(this.all.get(id).parent, folder))
  }

  #leave({ id, parent }) {
    const { children } = this.all.get(parent)
    children.splice(children.indexOf(id), 1)
  }

  move(id, parent) {
    if (!this.all.get(parent)?.isFolder || this.isIn(parent, id)) throw new Error('This cannot go there')
    const one = this.all.get(id)
    this.#leave(one)
    one.parent = parent
    this.all.get(parent).children.push(id)
  }

  remove(id) {
    const one = this.all.get(id)
    for (const child of [...(one.children ?? [])]) this.remove(child)
    this.#leave(one)
    this.all.delete(id)
  }

  /** Takes this one out, with everything in it. Gives back what puts it back as it was, which is what somebody does with «Αναίρεση». */
  takeOut(id) {
    const everyone = at => [this.all.get(at), ...(this.all.get(at).children ?? []).flatMap(everyone)]
    const all = everyone(id).map(({ children, ...one }) => one)
    this.remove(id)
    return () => {
      for (const one of all) if (!this.all.has(one.id)) this.add({ ...one, parent: this.all.has(one.parent) ? one.parent : 'other' })
    }
  }

  /** How it stands now, and what makes it so again. The clock goes on. */
  copy() {
    const [all, count] = [[...this.all].map(([id, one]) => [id, { ...one, children: one.children && [...one.children] }]), this.count]
    return () => Object.assign(this, { all: new Map(all), count })
  }

  /** As a flat list, in which each has its name under this one. */
  list(name) {
    const walk = id =>
      this.all.get(id).children.flatMap(child => {
        const { title, address, added, isFolder, parent } = this.all.get(child)
        return [{ [name]: child, parent, title, address, added, isFolder }, ...(isFolder ? walk(child) : [])]
      })
    return [...this.all.values()].filter(({ isPlace }) => isPlace).flatMap(({ id }) => walk(id))
  }

  /** As an extension gets it. */
  places() {
    const give = id => {
      const { title, address, added, children } = this.all.get(id)
      return { id, title, dateAdded: added, ...(children ? { children: children.map(give) } : { url: address }) }
    }
    return Object.fromEntries([...this.all.values()].filter(({ isPlace }) => isPlace).map(({ id }) => [id, give(id)]))
  }

  /** What an extension can do. `before` can say no each time, and `after` hears of what was made. */
  bookmarks(before = () => {}, after = () => {}) {
    const give = id => {
      const one = this.all.get(id)
      if (!one || one.isPlace) throw new Error(`Can't find ${id}`)
      return { id, parentId: one.parent, title: one.title, url: one.address, dateAdded: one.added }
    }
    const asOne = title => title.replace(/\n/g, ' ')
    return {
      get: async id => [give(id)],
      getChildren: async id => this.all.get(id).children.map(give),
      create: async ({ parentId, title, url }) => {
        await before()
        const id = this.add({ parent: parentId, title: asOne(title), address: url })
        await after()
        return give(id)
      },
      update: async (id, { title, url }) => (await before(), Object.assign(this.all.get(id), title === undefined ? {} : { title: asOne(title) }, url === undefined ? {} : { address: url })),
      move: async (id, { parentId }) => (await before(), this.move(id, parentId)),
      async remove(id) {
        await before()
        if ((await this.getChildren(id).catch(() => [])).length) throw new Error('Something is in there')
        this.take(id)
      },
      take: id => this.remove(id),
    }
  }

  /** Everything gets another name, or only some of it, or all of them get these `names`. */
  rename(isWanted = () => true, names = new Map([...this.all.values()].map(({ id, isPlace }) => [id, isPlace || !isWanted() ? id : `${this.prefix}9${this.count++}`]))) {
    this.all = new Map([...this.all.values()].map(one => [names.get(one.id), { ...one, id: names.get(one.id), parent: names.get(one.parent), children: one.children?.map(child => names.get(child)) }]))
  }

  /** What counts, each with its whole way. A folder of which the other side can use nothing (`odd`) is only there on its own. */
  picture(odd) {
    const { all } = thoseThatCount(this.list('id'), 'id')
    const numberOf = title => /#(\d+)/.exec(title)?.[1]
    const wayOf = one => (one ? [...wayOf(all.get(one.parent)), one] : [])
    return [...all.values()]
      .map(wayOf)
      .filter(way => !way.some(({ isFolder, title }) => isFolder && odd.has(numberOf(title))))
      .map(way => [way[0].parent, ...way.map(({ title, address }) => `${title.replace(/\s+/g, ' ')} ${address ?? ''}`)].join(' > '))
      .sort()
  }

  odd() {
    return [...thoseThatCount(this.list('id'), 'id').odd].map(({ title }) => /#(\d+)/.exec(title)?.[1])
  }
}

const quietly = async work => {
  const { error } = console
  console.error = () => {}
  try {
    return await work()
  } finally {
    console.error = error
  }
}

/** Does what stands in the steps for this side. Gives back those that did not work. */
function doHere(side, steps, before = () => {}) {
  const work = {
    make: ({ guid, ...one }) => side.add({ id: guid, ...one }),
    change: ({ guid, what: _, ...looks }) => Object.assign(side.all.get(guid), looks),
    move: ({ guid, parent }) => side.move(guid, parent),
    remove({ guid }) {
      if (side.all.get(guid).children?.length) throw new Error('Something is in there')
      side.remove(guid)
    },
  }
  const failed = new Set()
  for (const step of steps) {
    try {
      before()
      work[step.what](step)
    } catch {
      failed.add(step)
    }
  }
  return failed
}

/** What bridge.sys.mjs and the extension do together. */
class Bridge {
  pairs = []

  constructor(ours, theirs, options = {}) {
    Object.assign(this, { ours, theirs, options })
  }

  /** One letter from there, and one back. `between` happens after the first was read, and `after` when the second was carried out, but
   * nobody here knows of it yet. `trouble` says no from time to time (`fails`), or the other browser is closed after so many steps
   * (`endsAfter`), perhaps before it has written down what it did (`forgets`). Gives back how many steps there were. */
  async round({ between = () => {}, after = () => {}, trouble } = {}) {
    const { ours, theirs, options } = this
    // It does the last letter again from its beginning, and knows what it had made already.
    if (this.isCut) this.back = await carryOut(this.letter.steps, { places: theirs.places(), bookmarks: theirs.bookmarks(), made: this.made })
    const list = listOf(theirs.places()).map(one => ({ ...one, isFolder: one.address === undefined }))
    if (this.letter) this.pairs = agree(this.pairs, this.letter, this.back, list)
    const nameOf = ({ address, title, added }, count) => `mv ${address ?? title} ${added} ${count}`
    const { steps, sent, pairs, held } = compare(ours.list('guid'), list, this.pairs, {
      places: Object.keys(theirs.places()),
      before: this.held,
      candidatesOf: one => [0, 1, 2].map(count => nameOf(one, count)),
      newNameFor: (one, isTaken) => nameOf(one, [0, 1, 2, 3, 4, 5, 6, 7, 8].find(count => !isTaken(nameOf(one, count)))),
      ...options,
    })
    const check = () => {
      if (trouble?.fails()) throw new Error('Not now')
    }
    const failed = doHere(ours, steps.here, check)
    // All of it is written down and read again on the way.
    const written = one => JSON.parse(JSON.stringify(one))
    this.pairs = written(settle(pairs, { steps: steps.here, failed, now: ours.list('guid'), before: this.pairs }))
    this.letter = written({ steps: steps.there.slice(0, options.most), sent })
    this.held = held
    between()
    let left = trouble?.endsAfter ?? Infinity
    const mayEnd = async () => void (left-- <= 0 && (await new Promise(() => {})))
    const bookmarks = theirs.bookmarks(async () => (await mayEnd(), check()), mayEnd)
    const asBefore = theirs.copy()
    this.made = {}
    this.isCut = true
    // Not each of them is noted at once.
    const isNoted = trouble?.isNoted ?? (() => true)
    const work = carryOut(this.letter.steps, { places: theirs.places(), bookmarks, note: async made => void (isNoted() && (this.made = { ...made })) }).then(back => Object.assign(this, { back, isCut: false }))
    if (trouble?.endsAfter === undefined) await work
    else for (let n = 0; n < 3000 && this.isCut; n++) await null
    if (this.isCut && trouble.forgets) asBefore()
    after()
    return steps.here.length + steps.there.length
  }
}

/** One story: many changes on both sides, and after each few of them the two come together. */
async function story(seed, kind) {
  const { next, below, pick } = chance(seed * 7919)
  const ours = new Side('g')
  const theirs = new Side('', next() < 0.8 ? PLACES : ['bar', 'other'])
  let last = 0
  const numberOf = ({ title }) => /#(\d+)/.exec(title)[1]
  /** What was deleted, each time once: its number → on how many sides. */
  let deleted = new Map()
  const note = (numbers, more) => numbers.forEach(number => deleted.set(number, (deleted.get(number) ?? 0) + more))
  /** What somebody can still take back, and the numbers of all that ever was. */
  let undo = []
  const isBack = new Set()

  function change(side) {
    const all = [...side.all.values()]
    const folders = all.filter(({ isFolder }) => isFolder)
    const things = all.filter(({ isPlace }) => !isPlace)
    const what = next()
    if (what < 0.4 || things.length < 4) {
      const number = ++last
      const isFolder = next() < 0.25
      const address = next() < 0.08 ? `javascript:${number}` : `https://x.test/${number}`
      side.add({ parent: pick(folders).id, title: `${isFolder ? 'F' : 'P'} #${number}${next() < 0.1 ? '\nline' : ''}`, address: isFolder ? undefined : address })
      return
    }
    const one = pick(things)
    if (what < 0.55) one.title = `${one.title[0]} #${numberOf(one)} ${below(1000)}`
    else if (what < 0.62) {
      if (/^https/.test(one.address ?? '')) one.address = `https://x.test/${numberOf(one)}?${below(1000)}`
    } else if (what < 0.85) {
      const folder = pick(folders)
      if (!side.isIn(folder.id, one.id) && one.parent !== folder.id) side.move(one.id, folder.id)
    } else {
      const numbers = all.filter(each => !each.isPlace && side.isIn(each.id, one.id)).map(numberOf)
      note(numbers, 1)
      const back = side.takeOut(one.id)
      // Whoever deletes the same on both sides and takes both back has it twice, and that is what they asked for.
      const takeBack = () => {
        back()
        note(numbers, -1)
        for (const number of numbers) isBack.add(number)
      }
      if (kind === 'undo') undo.push(() => numbers.some(number => deleted.get(number) > 1) || takeBack())
    }
  }
  const some = count => {
    for (let n = 0; n < count; n++) change(next() < 0.5 ? ours : theirs)
  }
  /** Somebody takes back some of what they have deleted, at any moment. */
  const takeBack = () => {
    for (const one of undo.splice(0)) next() < 0.4 ? one() : undo.push(one)
  }
  /** What is new there comes here by another way too, and before the letter (follow.sys.mjs). */
  function comeByFile() {
    for (const { id, parent, title, address, added, isFolder } of [...theirs.all.values()]) {
      const name = `mv ${address ?? title} ${added} 0`
      const isKnown = bridge.pairs.some(pair => pair.id === id) || Object.values(bridge.made ?? {}).some(one => one.id === id)
      if (id && !isFolder && PLACES.includes(parent) && /^https/.test(address) && !isKnown && !ours.all.has(name) && next() < 0.7) ours.add({ id: name, parent, title: title.replace(/\s+/g, ' '), address, added })
    }
  }

  const bridge = new Bridge(ours, theirs, { answers: { here: { what: 'remove', count: Infinity }, there: { what: 'remove', count: Infinity } } })
  for (let n = 0; n < 12; n++) for (const side of [ours, theirs]) change(side)
  for (let part = 0; part < 6; part++) {
    deleted = new Map()
    undo = []
    const count = part ? below(8) : 0
    some(count)
    if (kind === 'trouble' && !bridge.isCut && next() < 0.15) theirs.rename()
    if (kind === 'names' && !count && next() < 0.6) ours.rename(() => next() < 0.7)
    const pages = side => [...side.all.values()].filter(({ address }) => /^https/.test(address ?? '')).map(numberOf)
    const before = [...pages(ours), ...pages(theirs)]
    const isWild = kind !== 'calm' && next() < 0.5
    const trouble = kind === 'trouble' && next() < 0.7 ? { fails: () => next() < 0.15, isNoted: () => next() < 0.5, endsAfter: next() < 0.4 ? below(9) : undefined, forgets: next() < 0.5 } : undefined
    if (kind === 'file' && !bridge.isCut) comeByFile()
    const meanwhile = () => (isWild && some(3), kind === 'undo' && takeBack(), kind === 'file' && !bridge.isCut && next() < 0.5 && comeByFile())
    await bridge.round({ between: meanwhile, after: meanwhile, trouble })
    let rounds = 0
    for (let isOpen = true; isOpen && rounds < 12; rounds++) {
      // After a while nobody wants anything back any more.
      if (rounds > 5) undo = []
      const canTakeBack = undo.length > 0
      const steps = await bridge.round({ after: takeBack })
      isOpen = steps > 0 || canTakeBack
    }
    const where = `story ${seed} (${kind}), part ${part}`
    assert.ok(rounds < 12, `${where} does not come to an end`)

    const odd = new Set([...ours.odd(), ...theirs.odd()])
    const hasPhone = theirs.all.has('phone')
    const [mine, other] = [ours, theirs].map(side => side.picture(odd).map(line => (hasPhone ? line : line.replace(/^phone > /, 'other > '))).sort())
    assert.deepEqual(mine, other, `${where}: the two are not the same`)
    // One that was deleted there but changed here was made again there. Whoever takes the deletion back after that has two of it.
    const once = mine.filter(line => !isBack.has(/.*#(\d+)/.exec(line)[1]))
    assert.equal(new Set(once).size, once.length, `${where}: something is there twice`)
    for (const side of [ours, theirs]) {
      const now = new Set(pages(side))
      assert.deepEqual(before.filter(number => !deleted.get(number) && !now.has(number)), [], `${where}: lost, and nobody has deleted it`)
    }
  }
}

for (const [kind, about] of Object.entries({
  calm: 'whatever somebody changes on both sides, in the end both are the same',
  wild: 'also when something changes in the middle of a letter',
  trouble: 'also with errors, with a browser that is closed on the way, and when everything there gets another number',
  names: 'also when an account at Mozilla gives those here other names',
  undo: 'also when somebody deletes something and takes that back, whenever they do it',
  file: 'also when the same comes here out of the file of that browser first',
})) {
  test(about, { timeout: 60_000 }, () =>
    quietly(async () => {
      for (let seed = 1; seed <= 700; seed++) await story(seed, kind)
    }),
  )
}

/** Both sides after they were put together, and what brings them together again. */
async function together(ours, theirs, options) {
  const [here, there] = [new Side('g'), new Side('')]
  const put = (side, list, parent) => {
    for (const { title, address, children } of list) {
      const id = side.add({ parent, title, address })
      put(side, children ?? [], id)
    }
  }
  for (const [place, list] of Object.entries(ours)) put(here, list, place)
  for (const [place, list] of Object.entries(theirs)) put(there, list, place)
  const bridge = new Bridge(here, there, options)
  const settled = async () => {
    for (let n = 0; n < 6 && (await bridge.round()); n++);
  }
  await settled()
  const find = (side, title) => [...side.all.values()].find(one => one.title === title)
  return { here, there, bridge, settled, find, names: side => [...side.all.values()].filter(({ isPlace }) => !isPlace).map(({ title }) => title).sort() }
}
const page = title => ({ title, address: `https://${title.toLowerCase()}.test/` })

test('when both have changed the same thing the one here stays, and what was deleted there but changed here comes back there', async () => {
  const { here, there, settled, find } = await together({ bar: [page('Bread'), page('Milk')] }, {})
  find(here, 'Bread').title = 'Fresh bread'
  find(there, 'Bread').title = 'Old bread'
  there.remove(find(there, 'Milk').id)
  find(here, 'Milk').title = 'Goat milk'
  await settled()
  assert.deepEqual([...here.all.values()].slice(3).map(({ title }) => title), ['Fresh bread', 'Goat milk'])
  assert.ok(find(there, 'Fresh bread') && find(there, 'Goat milk') && !find(there, 'Old bread'))
})

test('two folders that were put into each other, one on each side, make no circle', async () => {
  const { here, there, settled, find } = await together({ bar: [{ title: 'A', children: [page('One')] }, { title: 'B', children: [page('Two')] }] }, {})
  here.move(find(here, 'A').id, find(here, 'B').id)
  there.move(find(there, 'B').id, find(there, 'A').id)
  await settled()
  for (const side of [here, there]) assert.equal(find(side, 'A').parent, find(side, 'B').id)
  assert.equal(find(there, 'B').parent, 'bar')
})

test('numbers that belong to something else there by now are not believed', async () => {
  const { here, there, bridge, settled, find, names } = await together({ bar: [page('Bread'), page('Milk')], other: [page('Soup')] }, {})
  const [bread, milk, soup] = ['Bread', 'Milk', 'Soup'].map(title => find(there, title).id)
  const all = new Map([...there.all.keys()].map(id => [id, id]))
  for (const [id, now] of [[bread, milk], [milk, soup], [soup, bread]]) all.set(id, now)
  there.rename(undefined, all)
  const ways = () => [here, there].map(side => side.picture(new Set()))
  const before = ways()
  assert.equal(await bridge.round(), 0)
  find(there, 'Bread').title = 'Fresh bread'
  await settled()
  assert.deepEqual([names(here), find(here, 'Fresh bread').address, before[0]], [['Fresh bread', 'Milk', 'Soup'], 'https://bread.test/', before[1]])
})

test('nothing goes when very many are gone at once, until somebody has said so', async () => {
  const many = Array.from({ length: 40 }, (_, n) => page(`Page${n}`))
  const { here, there, bridge, settled, find, names } = await together({ bar: [{ title: 'Many', children: many }, page('Bread')] }, {})
  there.remove(find(there, 'Many').id)
  there.add({ parent: 'bar', ...page('New') })
  await settled()
  assert.deepEqual([names(here).length, names(there), bridge.held], [43, ['Bread', 'New'], { here: 0, there: 40 }])
  bridge.options = { answers: { there: { what: 'bring' } } }
  await settled()
  assert.deepEqual(names(there), names(here))
  bridge.options = {}
  there.remove(find(there, 'Many').id)
  await settled()
  assert.equal(names(here).length, 43)
  // Somebody has read that thirty are gone. By now there are more.
  bridge.options = { answers: { there: { what: 'remove', count: 30 } } }
  await settled()
  assert.equal(names(here).length, 43)
  bridge.options = { answers: { there: { what: 'remove', count: 40 } } }
  await settled()
  assert.deepEqual([names(here), names(there)], [['Bread', 'New'], ['Bread', 'New']])
  // All of a few are many too: the other side can be empty for another reason.
  bridge.options = {}
  here.add({ parent: 'bar', ...page('Milk') })
  await settled()
  for (const name of names(there)) there.remove(find(there, name).id)
  await settled()
  assert.deepEqual([names(here).length, bridge.held.there], [3, 3])
  // The question stays until somebody has answered it, also when it would not be asked any more for so many.
  for (let n = 0; n < 30; n++) here.add({ parent: 'bar', ...page(`More${n}`) })
  there.add({ parent: 'bar', ...page('Again') })
  await settled()
  assert.deepEqual([names(here).length, names(there).length, bridge.held.there], [34, 31, 3])
})

test('what came from there and was not touched here takes the newer looks from there at the first time', () => {
  const here = [{ guid: 'mv 1', parent: 'bar', title: 'Old name', address: 'https://x.test/', added: 1, isFolder: false }]
  const there = [{ id: '7', parent: 'other', title: 'New name', address: 'https://x.test/', added: 1, isFolder: false }]
  const first = isUntouched => compare(here, there, [], { candidatesOf: () => ['mv 1'], newNameFor: () => 'new', isUntouched }).steps
  assert.deepEqual(first(() => true), { here: [{ what: 'change', guid: 'mv 1', title: 'New name' }, { what: 'move', guid: 'mv 1', parent: 'other' }], there: [] })
  assert.deepEqual(first(() => false).there.map(({ what, id, title, parent }) => [what, id, title ?? parent]), [['change', '7', 'Old name'], ['move', '7', 'bar']])
})

test('one that was deleted and taken back is there once on both sides, also when the other browser was told of it already', async () => {
  const { here, there, bridge, settled, find, names } = await together({ bar: [page('Bread'), page('Milk'), { title: 'Trips', children: [page('Crete'), page('Athens')] }] }, {})
  const all = names(here)
  for (const side of [here, there]) {
    for (const title of ['Bread', 'Trips']) {
      // Right away, after the letter was written, after it was done, and long after.
      for (const when of ['before', 'between', 'after', 'late']) {
        const back = side.takeOut(find(side, title).id)
        if (when === 'before') back()
        await bridge.round({ [when]: back })
        if (when === 'late') {
          await settled()
          assert.equal(find(side === here ? there : here, title), undefined)
          back()
        }
        await settled()
        assert.deepEqual([names(here), names(there)], [all, all], `${title}, ${when}`)
      }
    }
  }
  assert.equal(find(there, 'Crete').parent, find(there, 'Trips').id)
})

test('what is changed there before anybody here has heard that a letter was done comes here too', async () => {
  const { here, there, bridge, settled, find } = await together({ bar: [page('Bread'), page('Milk'), page('Soup'), { title: 'Trips', children: [] }] }, {})
  const trips = find(there, 'Trips').id
  // One is new here, one gets another name and one another place, and right after that the same are changed there.
  here.add({ parent: 'bar', ...page('Boats') })
  find(here, 'Bread').title = 'Fresh bread'
  here.move(find(here, 'Milk').id, 'other')
  await bridge.round({
    after() {
      Object.assign(find(there, 'Boats'), { title: 'Ships', address: 'https://ships.test/' })
      there.move(find(there, 'Ships').id, trips)
      find(there, 'Fresh bread').title = 'Dark bread'
      there.move(find(there, 'Milk').id, 'phone')
      find(there, 'Soup').title = 'Hot soup'
    },
  })
  await settled()
  assert.deepEqual(
    ['Ships', 'Dark bread', 'Milk', 'Hot soup'].map(title => [title, find(here, title)?.address, here.all.get(find(here, title)?.parent)?.title ?? find(here, title)?.parent]),
    [['Ships', 'https://ships.test/', 'Trips'], ['Dark bread', 'https://bread.test/', 'bar'], ['Milk', 'https://milk.test/', 'phone'], ['Hot soup', 'https://soup.test/', 'bar']],
  )
  assert.equal(here.all.size, there.all.size)
})

/** The favourites of a Chrome, as an extension gets them: { bar, other, phone } in the account, and the same only on this computer. */
function placesWith(account, computer) {
  let count = 1
  const all = new Map()
  const put = ({ title = '', address, children, id = String(count++) }, parentId = '0') => {
    const one = { id, parentId, title, dateAdded: count * 1000, ...(address === undefined ? { children: [] } : { url: address }) }
    all.set(id, one)
    for (const child of children ?? []) one.children.push(put(child, id))
    return one
  }
  const [places, beside] = [account, computer].map(lists => Object.fromEntries(Object.entries(lists).map(([name, children]) => [name, put({ children })])))
  const leave = one => {
    const { children } = all.get(one.parentId)
    children.splice(children.indexOf(one), 1)
  }
  const give = ({ children, ...one }) => one
  const bookmarks = {
    get: async id => [give(all.get(id))],
    getChildren: async id => all.get(id).children.map(give),
    create: async ({ parentId, title, url }) => {
      const one = put({ title, address: url }, parentId)
      all.get(parentId).children.push(one)
      return give(one)
    },
    async move(id, { parentId }) {
      const one = all.get(id)
      leave(one)
      one.parentId = parentId
      all.get(parentId).children.push(one)
    },
    async remove(id) {
      assert.equal(all.get(id).children?.length ?? 0, 0)
      leave(all.get(id))
      all.delete(id)
    },
  }
  const lines = some => listOf(some).map(({ id, title, parent }) => `${all.get(parent)?.title ?? parent} > ${title} ${id}`)
  return { places, beside, bookmarks, lines }
}

test('what is there already is not made a second time, and two that are the same stay two', async () => {
  const { places, bookmarks, lines } = placesWith({ bar: [page('Bread'), page('Bread'), page('Milk'), { title: 'Trips', children: [page('Crete')] }] }, {})
  const make = (key, parent, one, like) => ({ what: 'make', key, parent, ...one, ...(like ? { like } : {}) })
  // The other side knew of one Bread, and has two more now. Somebody has kept one of them here meanwhile.
  const steps = [make('a', 'bar', page('Bread'), 1), make('b', 'bar', page('Bread'), 1), make('c', 'bar', page('Milk')), make('d', 'bar', { title: 'Trips' }), make('e', 'd', page('Crete')), make('f', 'd', page('Athens'))]
  const { made, left } = await carryOut(steps, { places, bookmarks })
  assert.deepEqual([left, Object.keys(made).length], [[], 6])
  assert.deepEqual(lines(places).map(line => line.replace(/ \d+$/, '')).sort(), ['Trips > Athens', 'Trips > Crete', 'bar > Bread', 'bar > Bread', 'bar > Bread', 'bar > Milk', 'bar > Trips'])

  // This browser was closed before it had written that down. What it has made is gone, and its numbers belong to others by now.
  const again = placesWith({ bar: [page('Bread'), { title: 'Trips', children: [] }] }, {})
  const forgotten = { a: { id: again.places.bar.children[0].id, added: 7 }, b: { id: '99', added: 8 } }
  const { made: now } = await carryOut([make('a', 'bar', page('Soup')), make('b', 'bar', page('Boats'))], { ...again, made: forgotten })
  assert.deepEqual(again.lines(again.places).map(line => line.replace(/ \d+$/, '')), ['bar > Bread', 'bar > Trips', 'bar > Soup', 'bar > Boats'])
  assert.notEqual(now.a.id, forgotten.a.id)
})

test('one that stands there only on this computer goes into the account, and nobody has it twice', async () => {
  const { places, beside, bookmarks, lines } = placesWith(
    { bar: [page('From the phone')], other: [] },
    { bar: [page('Bank'), page('Mail'), { title: 'Recipes', children: [page('Bread'), page('Secret')] }, { title: 'Trips', children: [{ title: 'Crete', children: [page('Boats')] }] }], other: [page('Bank')] },
  )
  const numbers = new Map(listOf(beside).map(({ id, title }) => [title, id]))
  const make = (key, parent, one) => ({ what: 'make', key, parent, ...one })
  const { made, left } = await carryOut(
    [make('a', 'bar', page('Bank')), make('b', 'bar', { title: 'Recipes' }), make('c', 'b', page('Bread')), make('d', 'bar', { title: 'Trips' }), make('e', 'd', { title: 'Crete' }), make('f', 'e', page('Boats')), make('g', 'bar', page('New'))],
    { places, beside, bookmarks },
  )
  assert.deepEqual(left, [])
  assert.deepEqual(lines(places).map(line => line.replace(/ \d+$/, '')).sort(), ['Crete > Boats', 'Recipes > Bread', 'Trips > Crete', 'bar > Bank', 'bar > From the phone', 'bar > New', 'bar > Recipes', 'bar > Trips'])
  // They are the very same ones, and whatever the other browser does not have stays where it was. An empty folder does not.
  for (const [key, title] of [['c', 'Bread'], ['f', 'Boats']]) assert.equal(made[key].id, numbers.get(title))
  assert.deepEqual(lines(beside).map(line => line.replace(/ \d+$/, '')), ['bar > Mail', 'bar > Recipes', 'Recipes > Secret', 'other > Bank'])
})

test('what was deleted here while everything there got other numbers goes there too, also out of a folder', async () => {
  const { here, there, settled, find, names } = await together({ bar: [page('Bread'), { title: 'Trips', children: [page('Crete'), page('Athens'), { title: 'Islands', children: [page('Paros')] }] }, { title: 'Recipes', children: [page('Soup')] }], other: ['Milk', 'Salt', 'Tea'].map(page) }, {})
  for (const title of ['Bread', 'Crete', 'Recipes']) here.remove(find(here, title).id)
  there.rename()
  await settled()
  for (const side of [here, there]) assert.deepEqual(names(side), ['Athens', 'Islands', 'Milk', 'Paros', 'Salt', 'Tea', 'Trips'])
  // What was put somewhere else there meanwhile was still changed there.
  here.remove(find(here, 'Paros').id)
  there.move(find(there, 'Paros').id, find(there, 'Trips').id)
  there.rename()
  await settled()
  for (const side of [here, there]) assert.equal(find(side, 'Paros').parent, find(side, 'Trips').id)
})

test('whoever has agreed to very many is not asked again for those that did not fit into the first letter', async () => {
  const many = Array.from({ length: 40 }, (_, n) => page(`Page${n}`))
  const { here, there, bridge, settled, find, names } = await together({ bar: [{ title: 'Many', children: many }, page('Bread')] }, {})
  here.remove(find(here, 'Many').id)
  await bridge.round()
  assert.deepEqual([bridge.held, names(there).length], [{ here: 40, there: 0 }, 42])
  bridge.options = { most: 15, answers: { here: { what: 'remove', count: 40 } } }
  await bridge.round()
  bridge.options = { most: 15 }
  assert.equal(names(there).length, 27)
  await bridge.round()
  assert.deepEqual(bridge.held, { here: 0, there: 0 })
  await settled()
  assert.deepEqual(names(there), ['Bread'])
})

test('a new folder that is called like one that came there meanwhile keeps its pages for itself', async () => {
  const trips = (...titles) => ({ title: 'Trips', children: titles.map(page) })
  const { here, there, bridge, settled, find } = await together({ bar: [page('Bread')], other: [trips('Crete', 'Athens')] }, {})
  const old = find(there, 'Trips').id
  const id = here.add({ parent: 'bar', title: 'Trips' })
  for (const title of ['Paros', 'Naxos']) here.add({ parent: id, ...page(title) })
  await bridge.round({ between: () => there.move(old, 'bar') })
  await settled()
  await settled()
  const picture = side => side.picture(new Set())
  assert.deepEqual(picture(here), picture(there))
  const inside = side => [...side.all.values()].filter(({ title }) => title === 'Trips').map(({ children }) => children.map(one => side.all.get(one).title).sort().join()).sort()
  for (const side of [here, there]) assert.deepEqual(inside(side), ['Athens,Crete', 'Naxos,Paros'])
})

test('one that was put into another folder there meanwhile is not taken for a new one from here', async () => {
  const { here, there, settled, find, names } = await together({ bar: [page('Bread'), page('Milk')] }, {})
  // Somebody has the same page a second time here, in another folder. Before that is there, the one that is there goes into that folder too.
  here.add({ parent: 'other', ...page('Bread') })
  const bridge = new Bridge(here, there)
  bridge.pairs = listOf(there.places()).map(one => ({ guid: find(here, one.title).id, id: one.id, added: one.added, isFolder: false, here: { ...one, parent: 'bar' }, there: { ...one } }))
  await bridge.round({ between: () => there.move(find(there, 'Bread').id, 'other') })
  for (let n = 0; n < 6 && (await bridge.round()); n++);
  await settled()
  for (const side of [here, there]) assert.deepEqual([names(side), side.picture(new Set())], [['Bread', 'Bread', 'Milk'], ['bar > Milk https://milk.test/', 'other > Bread https://bread.test/', 'other > Bread https://bread.test/']])
})

test('one that was deleted here but changed there comes back under its old name', async () => {
  const { here, there, settled, find } = await together({ bar: [page('Bread'), page('Milk')] }, {})
  const { id } = find(here, 'Bread')
  const back = here.takeOut(id)
  find(there, 'Bread').title = 'Dark bread'
  await settled()
  assert.equal(find(here, 'Dark bread').id, id)
  // So whoever takes the deletion back after all does not have it twice.
  back()
  await settled()
  assert.equal(here.all.size, there.all.size)
  assert.equal(here.all.size, 5)
})

test('a folder that had to stay here follows its folder when that comes back there', async () => {
  const { here, there, bridge, settled, find } = await together({ bar: [page('Bread'), { title: 'Old', children: [{ title: 'Inner', children: [page('Milk')] }] }] }, {})
  // What opens nothing in the other browser keeps one folder here, and a new page the other one.
  here.add({ parent: find(here, 'Inner').id, title: 'Small program', address: 'javascript:1' })
  const back = there.takeOut(find(there, 'Old').id)
  here.add({ parent: find(here, 'Old').id, ...page('Soup') })
  await bridge.round()
  back()
  await settled()
  const picture = side => side.picture(new Set()).filter(line => !line.includes('javascript'))
  assert.deepEqual(picture(here), picture(there))
})
