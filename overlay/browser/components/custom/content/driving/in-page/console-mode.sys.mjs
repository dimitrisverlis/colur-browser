/* The console mode of a script (replMode of Runtime.evaluate): await may stand outside of a function, a name may be declared again, and the
 * value of the last statement comes back, whatever kind of statement it is. The engine knows nothing like it. So its own parser says what
 * stands where in the text, and a few words go in between. Lines stay as they are, so errors still name the right one. */

import { Reflect as Parser } from 'resource://gre/modules/reflect.sys.mjs'

const HEAD = '(async()=>{'
/** Statements that give undefined when nothing in them has given a value. */
const OPEN = /^(DoWhile|For|ForIn|ForOf|If|Switch|Try|While|With)Statement$/

const isClass = ({ type }) => /^Class(Declaration|Statement)$/.test(type)
const isLexical = ({ kind, type }) => type === 'VariableDeclaration' && /^(const|let)$/.test(kind)

/** All names in what is declared, for example { a, b: [c = 1] }. */
function* namesIn(pattern) {
  if (!pattern) return
  if (pattern.type === 'Identifier') yield pattern.name
  else if (pattern.type === 'ArrayPattern') for (const one of pattern.elements) yield* namesIn(one)
  else if (pattern.type === 'ObjectPattern') for (const one of pattern.properties) yield* namesIn(one.value ?? one.expression)
  else yield* namesIn(pattern.left ?? pattern.expression)
}

/** A text into which words are put. The parser counts lines and columns from 1 (ReflectParse.cpp). */
class Draft {
  #changes = []

  constructor(text) {
    this.text = text
    this.lines = [0, ...Array.from(text.matchAll(/\r\n|[\n\r\u2028\u2029]/g), ({ index, 0: end }) => index + end.length)]
  }

  #place = ({ line, column }) => this.lines[line - 1] + column - 1
  begin = ({ loc }) => this.#place(loc.start)
  end = ({ loc }) => this.#place(loc.end)

  /** The parser leaves the brackets around an expression out, those in front of it and those behind it. */
  beginOutside(node) {
    for (let at = this.begin(node); ; ) {
      const before = this.text.slice(0, at).trimEnd()
      if (!before.endsWith('(')) return at
      at = before.length - 1
    }
  }
  endOutside(node) {
    // One step at a time. A single pattern for all of it would try a line full of slashes in every possible way.
    const step = /\s+|\/\*[^]*?\*\/|\/\/.*|\)/y
    let end = (step.lastIndex = this.end(node))
    for (let found; (found = step.exec(this.text)); ) if (found[0] === ')') end = step.lastIndex
    return end
  }

  /** Puts words in, in the place of the next `gone` letters. */
  put(at, words, gone = 0) {
    this.#changes.push({ at, gone, words })
  }

  /** All of it between two places, with the changes. */
  finish(from, to) {
    let [text, done] = ['', from]
    for (const { at, gone, words } of this.#changes.sort((one, other) => one.at - other.at)) {
      text += this.text.slice(done, at) + words
      done = at + gone
    }
    return text + this.text.slice(done, to)
  }
}

/** What stands in a part of a text, without what belongs to a function in it. */
function partsOf(node) {
  if (Array.isArray(node)) return node
  if (isClass(node) || node.type === 'ClassExpression') return [node.superClass]
  if (/Function/.test(node.type)) return []
  const { loc, type, ...parts } = node
  return Object.values(parts)
}

/** Calls `see(node, list, isTop)` for everything that belongs to the text itself, in its order. `list` is where a statement stands beside others,
 * so that one more can go in there. It does not call itself for what is inside, because a sum of ten thousand parts is as deep. */
function walk(body, see) {
  const rest = [{ node: body, isTop: true }]
  while (rest.length) {
    const { isTop = false, list = null, node } = rest.pop()
    if (!node || typeof node !== 'object') continue
    const isList = Array.isArray(node)
    if (!isList) see(node, list, isTop)
    const parts = partsOf(node)
    for (let at = parts.length - 1; at >= 0; at--) rest.push({ node: parts[at], ...(isList ? { isTop, list: node } : {}) })
  }
}

/** What `let a, b = 2` says, without the word. Without a value a name is undefined again. */
const giveValues = (draft, { declarations }) => declarations.forEach(one => one.init || draft.put(draft.end(one), '=void 0'))

/** Without await the text stays a script. What it declares goes into a block, and there it leaves the value of the script alone. */
function asScript(draft, body, last) {
  for (const node of body) {
    if (!isClass(node) && !isLexical(node)) continue
    if (isClass(node)) draft.put(draft.begin(node), `{let ${last}=(${node.id.name}=`)
    else {
      draft.put(draft.begin(node), `{let ${last}=(0,`, node.kind.length)
      giveValues(draft, node)
    }
    draft.put(draft.endOutside(node), ')}')
  }
}

/** With await it becomes a function. Every expression that is a statement writes down its value, and what stays in a script (var and
 * functions) is declared outside. Gives back the names of all that. */
function asFunction(draft, body, last, global) {
  const names = new Set()
  const each = new Set()
  walk(body, (node, list, isTop) => {
    const { type } = node
    if (type === 'FunctionDeclaration') {
      names.add(node.id.name)
      if (list) draft.put(draft.end(node), `;${global}[${JSON.stringify(node.id.name)}]=${node.id.name};`)
    }
    if (isTop && isClass(node)) {
      draft.put(draft.begin(node), `${node.id.name}=`)
      draft.put(draft.end(node), ';')
    }
    if (type === 'ExpressionStatement') {
      const { expression } = node
      const isRule = body[0] === node && /^(['"])use strict\1/.test(draft.text.slice(draft.begin(node)))
      if (!isRule) draft.put(draft.beginOutside(expression.type === 'SequenceExpression' ? expression.expressions.at(-1) : expression), `${last}=`)
    }
    if (list && OPEN.test(type)) draft.put(draft.begin(node), `${last}=void 0;`)
    if (/^For(In|Of)Statement$/.test(type)) each.add(node.left)
    if (type === 'VariableDeclaration' && (node.kind === 'var' || (isTop && isLexical(node)))) {
      draft.put(draft.begin(node), each.has(node) ? '' : '0,', node.kind.length)
      if (isLexical(node)) giveValues(draft, node)
      else for (const { id } of node.declarations) for (const name of namesIn(id)) names.add(name)
    }
  })
  return [...names]
}

/** What to run for a text of the console: { code, names, isAsync }. With `isAsync` the code gives a function. It has to be called with the global,
 * and gives a promise of { value }.
 * `names` are declared by the text with let, const or class, and here they only get their values. Whoever runs the code declares them before
 * it with let, unless the console has done it already. They must not become var: `const name = {}` would write into window.name, and
 * `const location = 'x'` would leave the page. */
export function consoleCode(source) {
  const asIs = { code: source, names: [], isAsync: false }
  if (!/\b(?:await|class|const|let)\b/.test(source)) return asIs
  const draft = new Draft(`${HEAD}${source}\n})`)
  let body
  try {
    body = Parser.parse(draft.text).body[0].expression.body.body
  } catch {
    // There is a mistake in it. The engine shall say which one, and not that await stands in the wrong place.
    return /\bawait\b/.test(source) ? { ...asIs, code: draft.text, isAsync: true } : asIs
  }
  let hasReturn = false
  let isAsync = false
  walk(body, node => {
    const { operator, type } = node
    hasReturn ||= type === 'ReturnStatement'
    isAsync ||= type === 'UnaryExpression' && operator === 'await'
    // The parser does not say it of these.
    isAsync ||= type === 'ForOfStatement' && /^for\s+await\b/.test(draft.text.slice(draft.begin(node)))
  })
  // Together with await the engine would complain about await first. Extensions wait for the words about the return.
  if (hasReturn) return isAsync ? { ...asIs, code: 'return' } : asIs
  const names = body.flatMap(node => {
    if (isClass(node)) return [node.id.name]
    return isLexical(node) ? node.declarations.flatMap(({ id }) => [...namesIn(id)]) : []
  })
  if (!isAsync && !names.length) return asIs

  /** Names of our own must not be names of the text. */
  const free = name => (source.includes(name) ? free(`${name}_`) : name)
  const last = free('__last')
  const [from, to] = [HEAD.length, draft.text.length - 3]
  if (!isAsync) {
    asScript(draft, body, last)
    return { code: draft.finish(from, to), names, isAsync }
  }
  const global = free('__global')
  const outside = asFunction(draft, body, last, global)
  const code = `${outside.length ? `var ${outside.join(',')};` : ''}(async(${global},${last})=>{${draft.finish(from, to)}\nreturn{value:${last}}})`
  return { code, names, isAsync }
}
