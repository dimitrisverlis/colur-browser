// Stands where Mozilla's script for updates (tools/update-packaging) expects the small program «mar», and understands the words with which that script calls it.
// Usage: node scripts/pack-mar.mjs -V <version> -H <channel> -C <folder> -c <new file in it> <files in it…>
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { pack } from './lib/mar.mjs'

const words = process.argv.slice(2)
const how = {}
while (/^-[VHCc]$/.test(words[0] ?? '')) how[words.shift()[1]] = words.shift()
if (!how.V || !how.H || !how.C || !how.c || !words.length) {
  console.error('Usage: node scripts/pack-mar.mjs -V <version> -H <channel> -C <folder> -c <new file in it> <files in it…>')
  process.exit(2)
}
writeFileSync(path.join(how.C, how.c), pack(how.C, words, { channel: how.H, version: how.V }))
