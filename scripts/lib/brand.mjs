// The name, colours and addresses of the browser. They exist only in brand.json.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { root } from '../moz.mjs'

export const brand = JSON.parse(readFileSync(path.join(root, 'brand.json'), 'utf8'))

/** Replaces words like {{name}} with their value from brand.json. An unknown word is an error. */
export const fill = (text, values = brand) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`brand.json has no "${key}"`)
    return values[key]
  })
