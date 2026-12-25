/* What the extension does, in plain words, and the one question before it does anything. */

import { placesOf } from './favourites.js'

const { i18n, permissions, runtime, storage } = chrome
const words = (name, ...more) => i18n.getMessage(name, more)
const byId = id => document.getElementById(id)
const ask = question => runtime.sendMessage(question)

/** Both together let it see the favourites, and go on while no window of this browser is open. */
const NEEDS = { permissions: ['bookmarks', 'background'] }

const line = (sentence, isSoft = false) => Object.assign(document.createElement('p'), { textContent: sentence, className: isSoft ? 'soft' : '' })
/** Whether somebody has just pressed something. Only then the keyboard goes to what comes next. */
let hasPressed = false
const button = (label, press, isMain = false) => {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className: isMain ? 'main' : '' })
  one.addEventListener('click', () => {
    hasPressed = true
    press()
  })
  return one
}
const buttons = (...all) => {
  const row = Object.assign(document.createElement('div'), { className: 'buttons' })
  row.append(...all)
  return row
}
/** What stands there now: its name, and the words of it. */
let shown = ''
let written = ''
/** What says the same as before stays as it is: somebody may be about to press something there. */
function show(name, ...parts) {
  const all = parts.filter(Boolean)
  const now = all.map(({ textContent }) => textContent).join('\n')
  if (shown === name && written === now) return
  shown = name
  written = now
  byId('place').replaceChildren(...all)
  if (hasPressed) byId('place').querySelector('button')?.focus()
  hasPressed = false
}

/** Without somebody who is signed in nothing goes to a phone from here. Only Chrome itself says that in this way: its relatives have accounts
 * of their own. */
async function phoneNote() {
  const isChrome = navigator.userAgentData?.brands.every(({ brand }) => /chrom|not.*brand/i.test(brand))
  if (!chrome.bookmarks || !isChrome) return null
  const { set } = placesOf(await chrome.bookmarks.getTree())
  return set === 'account' ? null : line(words('noAccount'), true)
}

/** Nothing of this browser has to stay open for it any more, and nothing here is seen. */
const giveBack = () => permissions.remove(NEEDS).catch(() => {})

/** It asks once more. What is just being redrawn does not take the question away. */
const stop = () =>
  button(words('stop'), () =>
    show(
      'sure',
      line(words('sure')),
      buttons(
        button(words('no'), () => {
          shown = ''
          draw()
        }),
        button(words('stopYes'), async () => {
          await ask({ do: 'stop' })
          await giveBack()
          hasPressed = true
          show('stopped', line(words('stopped')), buttons(button(words('yes'), begin, true)))
        }),
      ),
    ),
  )

const clock = new Intl.DateTimeFormat(i18n.getUILanguage(), { hour: '2-digit', minute: '2-digit', hour12: false })

async function again() {
  show('trying', line(words('trying')))
  hasPressed = true
  await showOn(await ask({ do: 'again' }))
}

async function showOn({ name, last, isJoined, trouble }) {
  if (trouble) return show('trouble', line(words('trouble')), line(words('troubleHint'), true), buttons(button(words('again'), again, true), stop()))
  // How much comes and goes the first time stands in the other browser, and there somebody has to agree to it.
  if (!isJoined) return show('next', line(words('next')), line(words('nextHint'), true), buttons(stop()))
  show('on', line(name ? words('onFor', name) : words('on')), last ? line(words('last', clock.format(last)), true) : null, await phoneNote(), buttons(stop()))
}

/** Has to come right after a press: only then may an extension ask for more. */
async function begin() {
  if (!(await permissions.request(NEEDS).catch(() => false))) return show('refused', line(words('refused')), buttons(button(words('again'), begin, true)))
  const { boxes = [] } = await ask({ do: 'look' })
  // As long as nobody is there this browser does not have to stay open for it.
  if (!boxes.length) await giveBack()
  if (!boxes.length) return show('nobody', line(words('nobody')), line(words('nobodyHint'), true), buttons(button(words('again'), begin, true)))
  const go = async ({ box, name }) => {
    const now = await ask({ do: 'begin', box, name })
    return now.error ? showOn({ trouble: now.error }) : showOn(now)
  }
  // Another account of this browser, or an earlier time, can have it already. Then somebody has to say that this one shall have it now.
  if (boxes.length === 1 && !boxes[0].isTaken) return go(boxes[0])
  const isSeveral = boxes.length > 1
  show('whose', line(words(isSeveral ? 'whose' : 'taken')), boxes.some(({ isTaken }) => isTaken) ? line(words('takenHint'), true) : null, buttons(...boxes.map(one => button(isSeveral ? one.name || one.box : words('yes'), () => go(one), !isSeveral))))
}

async function draw() {
  const now = await storage.local.get({ box: '', name: '', last: 0, isJoined: false, trouble: '' })
  if (['sure', 'stopped', 'refused', 'nobody', 'whose'].includes(shown) && !(shown === 'whose' && now.box)) return
  if (now.box && (await permissions.contains(NEEDS))) return showOn(now)
  show('off', line(words('what')), line(words('where'), true), line(words('stays'), true), buttons(button(words('yes'), begin, true)))
}

document.documentElement.lang = i18n.getUILanguage()
document.title = byId('title').textContent = words('title')
storage.onChanged.addListener(draw)
draw()
