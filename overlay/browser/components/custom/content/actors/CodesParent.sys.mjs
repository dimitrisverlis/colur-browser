/* The browser's side of a field for a one-time code (vault-codes.sys.mjs). The engine asks it as it asks the one for passwords. */

import { linesFor, take } from '../vault-codes.sys.mjs'

export class CustomCodesParent extends JSWindowActorParent {
  async searchAutoCompleteEntries(_typed, options) {
    const lines = await linesFor(this, options)
    return lines && { lines }
  }

  onAutoCompleteEntrySelected(what, more) {
    return take(this, what, more).catch(console.error)
  }
}
