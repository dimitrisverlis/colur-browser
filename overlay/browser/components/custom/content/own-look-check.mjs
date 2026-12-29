/* Whether somebody's own styles may be used. They belong to the window alone, and may not ask for anything on the internet: whoever answers there
 * would hear each time when this browser opens.
 *
 * The engine itself cuts the text into its pieces here (InspectorCSSParser), as it does when it uses it. So nothing can be written in a way that is
 * read as one thing here and as another one there, with a comment inside of a word, a letter written as a number, or a quotation mark left open. */

/** So long all of them together can be. */
export const MOST = 100_000

/** Pictures and letters that are in the text itself, and ours. With a # in it a drawing would be a document of its own, and that one could ask for
 * more. A # alone means something in the window. */
const HERE = /^(?:data:(?:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)|font\/(?:woff2?|ttf|otf)|application\/(?:x-)?font-(?:woff2?|ttf|otf))[;,][^#]*|#[^#]*|chrome:\/\/custom\/content\/icons\/[\w-]+\.svg)$/i
const isHere = address => HERE.test(address.trim())

/** These take an address also as a plain word between quotation marks. */
const SETS = ['image-set', 'image', 'cross-fade']
const nameOf = value => value.toLowerCase().replace(/^-(webkit|moz)-/, '')

function piecesOf(css) {
  const parser = new InspectorCSSParser(css)
  const all = []
  for (let token = parser.nextToken(); token; token = parser.nextToken()) if (token.tokenType !== 'WhiteSpace' && token.tokenType !== 'Comment') all.push(token)
  return all
}

/** «@namespace url("http://…");» names a kind of document and asks for nothing. Gives back how many pieces of the text it is, or 0. */
function namespaceAt(all, at) {
  const type = by => all[at + by]?.tokenType
  if (type(0) !== 'AtKeyword' || all[at].value.toLowerCase() !== 'namespace') return 0
  const from = type(1) === 'Ident' ? 2 : 1
  const isCall = type(from) === 'Function' && nameOf(all[at + from].value) === 'url' && type(from + 1) === 'QuotedString' && type(from + 2) === 'CloseParenthesis'
  const to = isCall ? from + 3 : ['UnquotedUrl', 'QuotedString'].includes(type(from)) ? from + 1 : 0
  return to && type(to) === 'Semicolon' ? to : 0
}

/** Nothing when it can be used, or what is wrong and where: { kind, what }. */
export function whatIsWrong(css) {
  if (css.length > MOST) return { kind: 'long' }
  const all = piecesOf(css)
  const asks = (...some) => ({ kind: 'asks', what: some.map(one => one?.text ?? '').join(' ').slice(0, 80) })
  /** What stands open around this place: the name of a function, or nothing for a bracket, and what closes it. Any other end does nothing. */
  const around = []
  let hasRule = false
  for (let at = 0; at < all.length; at++) {
    const { tokenType: type, value } = all[at]
    if (!around.length) at += namespaceAt(all, at)
    if (type === 'AtKeyword' && value.toLowerCase() === 'import') return asks(all[at], all[at + 1], all[at + 2])
    if (type === 'BadUrl' || (type === 'UnquotedUrl' && !isHere(value))) return asks(all[at])
    const isInSet = around.some(({ name }) => SETS.includes(name))
    if (type === 'QuotedString' && isInSet && around.at(-1).name !== 'type' && !isHere(value)) return asks(all[at])
    if (type === 'Function') {
      const name = nameOf(value)
      const next = all[at + 1]
      if (['url', 'src'].includes(name) && !(next?.tokenType === 'QuotedString' && isHere(next.value))) return asks(all[at], next)
      // Whatever else could give them a word comes from somewhere else in the text.
      if (isInSet && !['url', 'type'].includes(name)) return asks(all[at])
      around.push({ name, end: 'CloseParenthesis' })
    } else if (type.endsWith('Block')) {
      around.push({ end: `Close${type.replace('Block', '')}` })
      hasRule ||= type === 'CurlyBracketBlock'
    } else if (around.at(-1)?.end === type) around.pop()
  }
  return all.length && !hasRule ? { kind: 'nothing' } : null
}
