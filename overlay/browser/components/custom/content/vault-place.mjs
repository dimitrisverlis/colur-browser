/* What somebody hears when something is wrong with the place of the locked file: it has gone from there, or something else lies there now. Until they do
 * something about it everything goes on with what was here last, and whatever is new stays only on this computer (keys/src/keeper.rs). */

import { icon, make, wordButton } from './make.mjs'
import { onceRead, pressOnce } from './setting-rows.mjs'
import { brand, language } from './texts.mjs'
import { say } from './toast.mjs'
import { askOther, askToOpen, chooseFile, sayBack, showCopyBefore } from './vault-open.mjs'
import { words as vaultWords } from './vault-words.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))

/** For each trouble: what it is, what it means, and what somebody can do about it. The last button is the one that most people want. */
const WORDS = {
  el: {
    here: 'Μέχρι να λυθεί αυτό, ό,τι αλλάζετε μένει μόνο σε αυτόν τον υπολογιστή.',
    noFile: { title: 'Το αρχείο με τους κωδικούς δεν είναι πια στη θέση του', hint: file => `Ήταν εδώ: ${file}. Τους κωδικούς σας τους έχετε όλους.`, do: { elsewhere: 'Το έβαλα αλλού…', back: 'Βάλτε το πίσω' } },
    otherPassword: { title: 'Το αρχείο με τους κωδικούς έχει τώρα άλλον κύριο κωδικό', hint: () => 'Αν τον αλλάξατε εσείς σε άλλη συσκευή, γράψτε τον καινούριο.', do: { back: 'Δεν τον άλλαξα εγώ', type: 'Να τον γράψω' } },
    stranger: { title: 'Στο αρχείο με τους κωδικούς μπήκαν πολλά καινούρια μαζί', hint: () => 'Είναι κλειδωμένο με τον προηγούμενο κύριο κωδικό σας. Αν δεν τα βάλατε εσείς, τα έβαλε κάποιος που τον ξέρει.', do: { back: 'Δεν είναι δικά μου', takeIn: 'Είναι δικά μου' } },
    newer: { title: 'Το αρχείο με τους κωδικούς το έγραψε νεότερο πρόγραμμα', hint: () => `Ανοίγει μόλις ενημερωθεί το ${brand} και εδώ.`, do: { back: 'Να μπει αυτό που είχα' } },
    tooLarge: { title: 'Στη θέση του αρχείου με τους κωδικούς υπάρχει άλλο, πολύ βαρύ', hint: () => 'Αν το αλλάξατε εσείς με άλλο πρόγραμμα, ξεκλειδώστε το ξανά. Μπορεί να πάρει ένα λεπτό.', do: { back: 'Δεν το άλλαξα εγώ', type: 'Ξεκλείδωμα' } },
    disk: { title: 'Το αρχείο με τους κωδικούς δεν γράφεται τώρα', hint: () => 'Ίσως το κρατά άλλο πρόγραμμα. Θα δοκιμάσουμε ξανά μόνοι μας.', do: { again: 'Δοκιμή ξανά' } },
    look: 'Δείτε γιατί',
    follows: 'Το αρχείο σας είναι τώρα εκεί που το βάλατε',
    there: 'Εκεί το αρχείο έχει άλλον κύριο κωδικό. Γράψτε τον.',
    notTheSame: 'Αυτό είναι άλλο αρχείο, όχι το δικό σας',
    failed: 'Δεν έγινε. Αν το αρχείο είναι σε άλλον δίσκο, συνδέστε τον πρώτα',
    twins: {
      title: 'Μπήκαν εδώ και όσα είχε ένα δεύτερο αρχείο κωδικών',
      hint: names => `Δίπλα στο αρχείο σας υπάρχει και το ${names}, όπως το αφήνει ένα cloud όταν δύο συσκευές γράφουν την ίδια στιγμή. Ό,τι καινούριο είχε ήρθε εδώ, και τίποτα δικό σας δεν σβήστηκε. Αν δεν το φτιάξατε εσείς για κάποιον λόγο, δεν χρειάζεται πια.`,
      left: count => `${count === 1 ? 'Ένα πράγμα είχε αλλάξει και εδώ και εκεί, και έμεινε' : `${count} πράγματα είχαν αλλάξει και εδώ και εκεί, και έμειναν`} όπως τα έχετε εδώ. Αν ο κωδικός εκεί ήταν άλλος, τον βρίσκετε στους «Παλιότερους κωδικούς».`,
      keep: 'Να μείνει',
      away: 'Να φύγει',
    },
  },
  en: {
    here: 'Until this is sorted out, whatever you change stays only on this computer.',
    noFile: { title: 'The file with your passwords is not in its place any more', hint: file => `It was here: ${file}. You still have all of your passwords.`, do: { elsewhere: 'I have put it elsewhere…', back: 'Put it back' } },
    otherPassword: { title: 'The file with your passwords has another main password now', hint: () => 'If you have changed it on another device, type the new one.', do: { back: 'I have not changed it', type: 'Type it' } },
    stranger: { title: 'Many new things have come into the file with your passwords at once', hint: () => 'It is locked with your earlier main password. If you have not put them there, somebody who knows that one has.', do: { back: 'They are not mine', takeIn: 'They are mine' } },
    newer: { title: 'A newer program has written the file with your passwords', hint: () => `It opens as soon as ${brand} is up to date here, too.`, do: { back: 'Put mine there' } },
    tooLarge: { title: 'Another file is in the place of the one with your passwords, and it is very heavy', hint: () => 'If you have changed it with another program, unlock it again. That can take a minute.', do: { back: 'I have not changed it', type: 'Unlock' } },
    disk: { title: 'The file with your passwords cannot be written now', hint: () => 'Another program may be holding it. We will try again by ourselves.', do: { again: 'Try again' } },
    look: 'See why',
    follows: 'Your file is where you have put it now',
    there: 'The file there has another main password. Type it.',
    notTheSame: 'This is another file, and not yours',
    failed: 'That did not work. If the file is on another disk, connect that first',
    twins: {
      title: 'What a second file with your passwords had is here now, too',
      hint: names => `Beside your file lies ${names}, as a cloud leaves it when two devices write at the same moment. Whatever was new in it has come here, and nothing of yours has gone. Unless you have made it yourself for some reason, nobody needs it any more.`,
      left: count => `${count === 1 ? 'One thing had been changed both here and there, and stays' : `${count} things had been changed both here and there, and stay`} as you have it here. If the password was another one there, you find it under “Earlier passwords”.`,
      keep: 'Keep it',
      away: 'Take it away',
    },
  },
}
const words = WORDS[language]

const WORK = {
  async back() {
    sayBack(await lazy.vault.ask('restore'))
  },
  async elsewhere() {
    const file = await chooseFile()
    if (!file) return
    const follow = password => lazy.vault.ask('followTo', { file, password })
    try {
      await follow()
    } catch (error) {
      if (error.wrong !== 'otherPassword') throw error
      if (!(await askOther(words.there, follow))) return
    }
    say(words.follows, { picture: 'circle-check' })
  },
  /** It opens with the new one, and then whatever was new here goes there. Whoever had their passwords in front of them has them again afterwards. */
  async type() {
    const wasThere = document.getElementById('vault')
    await lazy.vault.ask('lock')
    if ((await askToOpen()) && wasThere) (await import('./vault.mjs')).openVault()
  },
  takeIn: () => lazy.vault.ask('look', { whose: 'ours' }),
  again: () => lazy.vault.ask('look'),
}

function rowFor(trouble, file) {
  const { title, hint, do: ways } = words[trouble]
  const buttons = Object.entries(ways).map(([way, label], at, all) => {
    const press = onceRead(async () => {
      button.disabled = true
      try {
        await WORK[way]()
      } catch (error) {
        console.error(error)
        say(error.wrong === 'stranger' ? words.notTheSame : words.failed, { picture: 'triangle-alert' })
      } finally {
        button.disabled = false
      }
    })
    const button = wordButton(label, press, at === all.length - 1 ? { className: 'glass-button primary' } : {})
    return button
  })
  return make('div', { className: 'set-row' }, icon('triangle-alert'), make('div', { className: 'set-words' }, make('strong', {}, title), make('span', { className: 'set-hint' }, `${hint(file)} ${words.here}`)), make('span', { className: 'set-actions' }, ...buttons))
}

/** Somebody has chosen another main password with nothing but what opens Windows, and it can have been somebody else (keys/src/desk.rs). */
function rowForRenewed(when, hasCopy) {
  const { title, hint, copyHint, copy } = vaultWords.renewed
  const show = hasCopy ? make('span', { className: 'set-actions' }, wordButton(copy, () => showCopyBefore().catch(console.error))) : null
  return make('div', { className: 'set-row' }, icon('triangle-alert'), make('div', { className: 'set-words' }, make('strong', {}, title(when)), make('span', { className: 'set-hint' }, hasCopy ? `${hint} ${copyHint}` : hint)), show)
}

/** A cloud has kept a second file beside ours, and all of it has come in (keys/src/keeper.rs). */
function rowForTwins(twins, count) {
  const { title, hint, left, keep, away } = words.twins
  const names = new Intl.ListFormat(language).format(twins.map(path => `«${PathUtils.filename(path)}»`))
  const end = unwanted => () => lazy.vault.ask('twinsEnd', { unwanted }).catch(console.error)
  return make('div', { className: 'set-row' }, icon('cloud'), make('div', { className: 'set-words' }, make('strong', {}, title), make('span', { className: 'set-hint' }, count ? `${hint(names)} ${left(count)}` : hint(names))), make('span', { className: 'set-actions' }, wordButton(keep, end(false)), wordButton(away, end(true), { className: 'glass-button primary' })))
}

/** For the top of a window: there as long as something is wrong. */
export function placeBar(signal) {
  const { CHANGED, state } = lazy.vault
  const bar = pressOnce(make('div', { className: 'set-panel vault-place', role: 'status', hidden: true }), signal)
  let last = ''
  const hear = () => {
    const { trouble, file, renewed, hasCopyBefore, twins = [], twinsLeft } = state() ?? {}
    const now = [trouble, renewed, hasCopyBefore, twinsLeft, ...twins].join()
    if (last === now) return
    last = now
    bar.hidden = !trouble && !renewed && !twins.length
    bar.replaceChildren(...(trouble ? [rowFor(trouble, file)] : []), ...(renewed ? [rowForRenewed(renewed, hasCopyBefore)] : []), ...(twins.length ? [rowForTwins(twins, twinsLeft)] : []))
  }
  Services.obs.addObserver(hear, CHANGED)
  signal.addEventListener('abort', () => Services.obs.removeObserver(hear, CHANGED))
  hear()
  return bar
}

/** Also those hear it who open their passwords and never look into that window. */
export const sayRenewed = (when, open) => say(vaultWords.renewed.title(when), { picture: 'triangle-alert', stays: true, isUnasked: true, button: [words.look, open] })

/** Nothing was lost, and whoever wants to know more finds it in that bar. */
export const sayTwins = open => say(words.twins.title, { picture: 'cloud', stays: true, isUnasked: true, button: [words.look, open] })

/** Whoever is doing something else hears it once, and `open` leads to that bar. */
export const sayTrouble = (trouble, open) => say(words[trouble].title, { picture: 'triangle-alert', stays: true, isUnasked: true, button: [words.look, open] })
