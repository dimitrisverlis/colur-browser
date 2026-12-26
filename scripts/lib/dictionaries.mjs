// The Greek dictionary, for the lines under misspelled words. Mozilla has it among its translations and puts it only into its own Greek
// Firefox. Ours speaks both languages, so both dictionaries go into every build. The engine reads in a list of its own which ones there are.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { folder as translations } from './translations.mjs'

const MORE = ['el']
const LIST = ['browser', 'chrome', 'browser', 'content', 'browser', 'built_in_addons.json']

/** Puts them into this folder of the program. Without Mozilla's translations, which only a full build needs, there is nothing to put. */
export function addDictionaries(bin) {
  const list = path.join(bin, ...LIST)
  const known = JSON.parse(readFileSync(list, 'utf8'))
  let isNew = false
  for (const language of MORE) {
    const from = path.join(translations, language, 'extensions', 'spellcheck', 'hunspell')
    if (!existsSync(path.join(from, `${language}.dic`))) continue
    for (const [name, called] of [[`${language}.aff`], [`${language}.dic`], ['README.txt', `README_${language}.txt`]]) copyFileSync(path.join(from, name), path.join(bin, 'dictionaries', called ?? name))
    if (known.dictionaries[language]) continue
    known.dictionaries[language] = `dictionaries/${language}.dic`
    isNew = true
  }
  if (isNew) writeFileSync(list, JSON.stringify(known))
}
