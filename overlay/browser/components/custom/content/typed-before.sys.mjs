/* What was typed before is found without accents too, because most people leave them out. For Firefox «αθη» does not begin
 * «Αθήνα», and the line would go away with the third letter. This runs once for the whole program. */

import { FormHistoryParent } from 'resource://gre/actors/FormHistoryParent.sys.mjs'
import { begins, plain } from './words.mjs'

/** One letter alone only counts at the beginning, as for Firefox. */
const fits = (search, text) => (plain(search).length > 1 ? begins(search, text) : plain(text).startsWith(plain(search)))

const { prototype } = FormHistoryParent
const { searchAutoCompleteEntries: find } = prototype

prototype.searchAutoCompleteEntries = async function (search, about) {
  const found = await find.call(this, search, about)
  if (!search.trim()) return found
  // Asked last, this also keeps Firefox from looking only through what it found with the letters before.
  const { formHistoryEntries: all } = await find.call(this, '', about)
  const known = new Set(found.formHistoryEntries.map(({ guid }) => guid))
  return { ...found, formHistoryEntries: [...found.formHistoryEntries, ...all.filter(({ guid, text }) => !known.has(guid) && fits(search, text))] }
}
