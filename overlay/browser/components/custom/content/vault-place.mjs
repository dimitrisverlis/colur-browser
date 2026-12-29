/* What somebody hears when something is wrong with the place of the locked file: it has gone from there, or something else lies there now. Until they do
 * something about it everything goes on with what was here last, and whatever is new stays only on this computer (keys/src/keeper.rs). */

import { icon, make, wordButton } from './make.mjs'
import { onceRead, pressOnce } from './setting-rows.mjs'
import { brand, language } from './texts.mjs'
import { say } from './toast.mjs'
import { askOther, askToOpen, chooseFile, sayBack, showLastCopy } from './vault-open.mjs'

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
    renewed: { title: when => `Ο κύριος κωδικός άλλαξε στις ${when}, χωρίς τον προηγούμενο`, hint: 'Έγινε με το δάχτυλο, το πρόσωπο ή το PIN των Windows. Αν δεν ήσασταν εσείς, κάποιος ξέρει το PIN σας: αλλάξτε το πρώτα. Τα παλιότερα αντίγραφα ανοίγουν με τον κωδικό που είχατε.', copies: 'Παλιότερα αντίγραφα' },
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
    renewed: { title: when => `The main password was changed on ${when}, without the one before`, hint: 'With the finger, the face or the PIN of Windows. If it was not you, somebody knows your PIN: change that first. Older copies open with the password that you had.', copies: 'Older copies' },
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

const day = new Intl.DateTimeFormat(language, { dateStyle: 'long' })

/** Somebody has chosen another main password with nothing but what opens Windows, and it can have been somebody else (keys/src/desk.rs). */
function rowForRenewed(when) {
  const { title, hint, copies } = words.renewed
  return make('div', { className: 'set-row' }, icon('triangle-alert'), make('div', { className: 'set-words' }, make('strong', {}, title(day.format(when * 1000))), make('span', { className: 'set-hint' }, hint)), make('span', { className: 'set-actions' }, wordButton(copies, () => showLastCopy().catch(console.error))))
}

/** For the top of a window: there as long as something is wrong. */
export function placeBar(signal) {
  const { CHANGED, state } = lazy.vault
  const bar = pressOnce(make('div', { className: 'set-panel vault-place', role: 'status', hidden: true }), signal)
  let last = ''
  const hear = () => {
    const { trouble, file, renewed } = state() ?? {}
    const now = [trouble, renewed].join()
    if (last === now) return
    last = now
    bar.hidden = !trouble && !renewed
    bar.replaceChildren(...(trouble ? [rowFor(trouble, file)] : []), ...(renewed ? [rowForRenewed(renewed)] : []))
  }
  Services.obs.addObserver(hear, CHANGED)
  signal.addEventListener('abort', () => Services.obs.removeObserver(hear, CHANGED))
  hear()
  return bar
}

/** Also those hear it who open their passwords and never look into that window. */
export const sayRenewed = (when, open) => say(words.renewed.title(day.format(when * 1000)), { picture: 'triangle-alert', isUnasked: true, button: [words.look, open] })

/** Whoever is doing something else hears it once, and `open` leads to that bar. */
export const sayTrouble = (trouble, open) => say(words[trouble].title, { picture: 'triangle-alert', stays: true, isUnasked: true, button: [words.look, open] })
