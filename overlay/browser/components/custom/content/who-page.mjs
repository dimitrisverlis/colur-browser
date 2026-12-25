/* Who is there? This stands before anybody's browser is open, so there are no settings yet: the language and the people come from what the
 * browsers have noted for each other (people.sys.mjs). The answer goes back to the engine, which then starts with the folder of that person. */

import { icon, make } from './make.mjs'

const { everybodyAtStart } = ChromeUtils.importESModule('resource://custom/people.sys.mjs')

const WORDS = {
  el: { title: 'Ποιος είναι;', again: 'Να ρωτά κάθε φορά που ανοίγει ο browser' },
  en: { title: 'Who is there?', again: 'Ask every time the browser opens' },
}
const byId = id => document.getElementById(id)

/** What the engine waits for: how to go on, with which folders, and nothing else to open. */
const asked = window.arguments[0].QueryInterface(Ci.nsIDialogParamBlock)

const { people, language, folders, usual, askAgain } = await everybodyAtStart()
const words = WORDS[language] ?? WORDS.en

async function goOn(person) {
  if (byId('again').checked === false) await askAgain(false).catch(console.error)
  const [root, local] = await folders(person)
  asked.SetInt(0, Ci.nsIToolkitProfileService.launchWithProfile)
  asked.SetInt(1, 0)
  asked.SetInt(2, 0)
  asked.objects.insertElementAt(root, 0)
  asked.objects.insertElementAt(local, 1)
  window.close()
}

document.documentElement.lang = language
document.title = document.querySelector('h1').textContent = words.title
byId('again-words').textContent = words.again
byId('people').ariaLabel = words.title

const faces = people.map(person => {
  const { name, colour, picture } = person
  const face = make('span', { className: 'person-face', 'aria-hidden': 'true' }, picture ? icon(picture) : ([...name][0] ?? '').toLocaleUpperCase(language))
  face.style.setProperty('--face', colour)
  return make('button', { type: 'button', on: { click: () => goOn(person) } }, face, make('span', {}, name))
})
byId('people').append(...faces)
byId('people').addEventListener('keydown', ({ key }) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key]
  if (step) faces.at((faces.indexOf(document.activeElement) + step) % faces.length)?.focus()
})
addEventListener('keydown', ({ key }) => key === 'Escape' && window.close())
// Without anybody to choose from it goes on as if nobody had asked.
if (!people.length) goOn(usual)
else (faces[people.indexOf(usual)] ?? faces[0]).focus()
