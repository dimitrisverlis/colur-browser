# The account at Mozilla

Whoever has Firefox on their phone or on another computer, or this browser there too, can have the same favourites, history, passwords and addresses on all of them, see the pages that are open there, and send one across. That goes through an account at Mozilla, who make our engine. It has nothing to do with Google or Chrome, and nobody is asked to make one.

The engine does all of the work (`services/fxaccounts`, `services/sync`). `account.sys.mjs` is the only place of ours that talks with it, and `account.mjs` has the window. As long as nobody signs in none of it runs, and Mozilla hears nothing.

## What is different from Firefox

| | Why |
|---|---|
| No settings travel (`services.sync.registerEngines` without `Prefs`) | Both programs have the same mark at Mozilla, so ours and those of somebody's Firefox would overwrite each other, also the answer about crash reports |
| No extensions, no looks | They come without a question. The one against adverts that somebody chose here would land in their Firefox |
| No cards | Nobody has asked for it yet |
| What somebody turns off here is only unknown here (`choose`) | The engine's own switch would delete it at Mozilla for all of their devices. The next long-support version has a choice for each device |
| Nothing is deleted at Mozilla because a kind is off (`patches/account.patch`) | The same, for a password for all passwords that nobody has typed yet |
| The other devices see this computer under our name | Firefox takes the name of the person in Windows, and that of the computer. What somebody is called under «Άτομα» does not go there either |
| Kinds that this browser does not know stand in the list of a new account all the same (`patches/account.patch`) | Another Firefox takes a kind that is missing there for turned off, and stops sending it |
| A deletion elsewhere wins over what this computer has never sent, as long as it is about a few | Two computers can have brought the same favourites from the same Chrome. What was deleted on one would come back from the other. When it is about very many, somebody has taken back there what came from Chrome, and nobody has meant this computer |
| What somebody takes back here goes on the other devices too, and can still come again | The question before it says so. For Mozilla it is deleted, so this browser remembers which ones it were |
| What was cleared from the history here does not come back (`keepCleared`) | Another device sends the older visits to a page again each time. What it keeps itself is its own, and the window says so |
| Passwords from a file without dates count as very old until the first look at an account is over, also when the browser was closed meanwhile or another file came | The newer one counts on all devices, and an old one out of a file would be from today |
| A page that was private on the other device opens in a private window | The same as in Firefox |
| This computer does not say that it closes pages for others | Nobody here could take that back |
| None of the engine's messages, menus and questions | They look like Firefox. Ours stand in their place (`replaceHelpers`, `gSync.init`, and `AccountsGlue` does not start) |

Favourites that came from Chrome have the same names on every computer (`mv-…`), so two computers that have both brought them do not have them twice.

Once somebody has signed in, the switch `identity.fxaccounts.enabled` cannot be turned off again in a later version without signing everybody out.

## Mozilla's side

- There is no formal permission. Zen, Floorp and Waterfox use the same servers. On 1 December 2026 Mozilla told another browser that it [does not support that](https://bugzilla.mozilla.org/show_bug.cgi?id=2098724). It has not forbidden it, and can end it at any time. So nothing here may depend on it.
- Its [terms for programs of others](https://mozilla-services.github.io/syncstorage-rs/terms-of-service.html) want: a page about privacy of our own that is easy to find, only locked data, no hidden name, nothing that lets people believe Mozilla stands behind us. The window says that last thing in its own words.
- The page on which somebody signs in is Mozilla's, and so are the emails. They say Firefox. An account needs a password there: with Google alone it does not work.
- It is for people from 13 years on, and what is stored lies in the USA, locked with that password. Whoever forgets it can lose what is in the account.

## What only a real account can show

Everything was tried with a Mozilla of our own (`tests/lib/mozilla.mjs`). Not known yet:

- whether Mozilla's page lets the packed browser in, with its check against robots
- whether pages sent from a phone arrive at once, or only with the next look
- how Mozilla shows this browser in its list of devices and in its emails
- how this browser and a Firefox from version 163 on get along in one account when somebody changes there what travels
- when Mozilla stops taking the older way in which this engine signs its questions

## Before everybody gets it

The owner decides whether to rely on Mozilla's servers without a formal permission. If so, the browser and its download page need a page about privacy that names Mozilla, and somebody tries it once with an account made for that.
