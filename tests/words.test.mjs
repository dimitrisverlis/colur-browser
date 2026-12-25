// The words of everything that people see stand beside the code that shows them, in Greek and in English. Here all of these lists are
// compared, and nobody has to open every window for it.
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { root } from '../scripts/moz.mjs'
import { launch } from './lib/browser.mjs'

test('both languages have the same words, and none of them stands twice in the same list', { timeout: 60_000 }, async t => {
  const names = readdirSync(path.join(root, 'overlay/browser/components/custom/content'), { recursive: true })
    .filter(name => /\.m?js$/.test(name))
    .map(name => name.replaceAll('\\', '/'))
  const browser = await launch()
  t.after(() => browser.close())
  const { wrong, lists } = await browser.chrome(
    `const { Reflect: Reader } = ChromeUtils.importESModule('resource://gre/modules/reflect.sys.mjs')
     const wrong = []
     let lists = 0
     const nameOf = ({ key }) => key.name ?? key.value
     const all = one => (one.type === 'ObjectExpression' ? one.properties.filter(({ type, computed }) => type === 'Property' && !computed) : [])
     // The day has other parts in each language.
     const OWN = ['calendar-words.mjs.parts', 'home-page.mjs.greetings']
     /** What one language has and the other does not. */
     const compare = (el, en, where) => {
       if (el?.type === 'ObjectExpression' && en?.type === 'ObjectExpression') {
         const [ours, theirs] = [el, en].map(one => new Map(all(one).map(property => [nameOf(property), property.value])))
         for (const name of new Set([...ours.keys(), ...theirs.keys()])) {
           if (!ours.has(name) || !theirs.has(name)) wrong.push(where + '.' + name + ' is missing in ' + (ours.has(name) ? 'en' : 'el'))
           else compare(ours.get(name), theirs.get(name), where + '.' + name)
         }
       } else if (el?.type === 'ArrayExpression' && en?.type === 'ArrayExpression') {
         if (OWN.includes(where)) return
         if (el.elements.length !== en.elements.length) wrong.push(where + ' has another length')
         else el.elements.forEach((one, at) => compare(one, en.elements[at], where + '[' + at + ']'))
       }
     }
     const look = (one, name) => {
       if (!one || typeof one !== 'object') return
       if (Array.isArray(one)) return one.forEach(part => look(part, name))
       const known = new Map(all(one).map(property => [nameOf(property), property]))
       const seen = new Set()
       for (const property of all(one)) {
         const word = nameOf(property)
         // A getter and a setter are two halves of the same thing.
         if (seen.has(word) && property.kind === 'init') wrong.push(name + ':' + property.loc?.start.line + ' has ' + word + ' twice')
         seen.add(word)
       }
       if (known.has('el') && known.has('en') && known.get('el').value.type === 'ObjectExpression') { lists++; compare(known.get('el').value, known.get('en').value, name) }
       for (const [key, part] of Object.entries(one)) if (key !== 'loc') look(part, name)
     }
     for (const name of args[0]) {
       const code = await (await fetch('chrome://custom/content/' + name)).text()
       let tree
       try { tree = Reader.parse(code, { target: 'module' }) } catch { tree = Reader.parse(code) }
       look(tree, name)
     }
     return { wrong, lists }`,
    names,
  )
  t.diagnostic(`${lists} lists of words in ${names.length} files`)
  assert.deepEqual(wrong, [])
  assert.ok(lists > 30)
})
