// The name, the version, the colours and the addresses of the browser. They exist only in brand.json.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { root } from '../moz.mjs'

/** Windows wants four numbers. */
export const fourNumbers = version => [...version.split('.').map(part => Number.parseInt(part, 10) || 0), 0, 0, 0, 0].slice(0, 4).join(',')

const inFile = JSON.parse(readFileSync(path.join(root, 'brand.json'), 'utf8'))
export const brand = { ...inFile, fourNumbers: fourNumbers(inFile.version) }

/** Replaces words like {{name}} with their value from brand.json. An unknown word is an error. */
export const fill = (text, values = brand) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`brand.json has no "${key}"`)
    return values[key]
  })
