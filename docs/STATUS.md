# Status

Only things that were run and seen are marked as working. "Quick" is the build with Mozilla's compiled program, "full" is compiled here, "packed" is what people get.

## What the browser must be able to do (phase 0)

| Check | Result | Notes |
|---|---|---|
| Firefox ESR builds here under our name | full, packed | 2026-12-23: the first full build took 59 minutes |
| Google sign-in | not tested | needs somebody with an account there |
| A Greek bank | not tested | needs somebody with an account there |
| gov.gr | quick | 2026-12-23: the page works and the sign-in page opens. Nobody signed in. |
| YouTube | quick | 2026-12-23: 264 frames shown, 2 lost, while a build was using the computer |
| Locked films, Widevine | full | 2026-12-23: a test film plays |
| Locked films, PlayReady | packed | 2026-12-24: Microsoft's own test film plays in 4K with keys that only the graphics card may open (SL3000), on a desktop that nobody sees (`tests/locked-films.test.mjs`). Mozilla's list allows this lock on Netflix and Canal+ only |
| Netflix | not tested | needs an account. 2026-12-24: for a trailer its page took Google's lock, although Microsoft's was there. Netflix gives Firefox 1080p at most, and 4K on a computer only to Edge, Chrome and its own app. The browser offers Edge there |
| The keys of Chrome | quick | 2026-12-26: every key in Google's own list that has a meaning here was pressed, and did the same as there (`tests/keys.test.mjs`). Left out: those for groups of pages, for the menu of Windows itself (Alt Space), and holding Esc to leave the whole screen |
| Extensions from addons.mozilla.org | quick | 2026-12-23: uBlock Origin, Bitwarden, Dark Reader, Privacy Badger, SponsorBlock, Worldwide Radio, LanguageTool |
| Extensions from the Chrome Web Store | packed | 2026-12-24: in the real store, in Greek. Google Translate came in with our button, translated a word, and was still there after a restart. For GoFullPage the version for Firefox was offered, and it came from Mozilla |
| How many of them start | quick | 2026-12-24: all 113 popular ones that were tried come in, 93 to 99 of them start without an error of their own, without the internet and without signing in. It does not say that everything in them works. Seen at work: uBlock Origin Lite, Dark Reader, Video Speed Controller, GoFullPage, Momentum, Google Translate. What does not work stands in [webstore.md](webstore.md) |
| Extensions that use a page in the place of the person | full | 2026-12-26: with a small extension of our own that sends the same commands as Claude, ChatGPT and others: taking and leaving a page, the sign and the stop, pages and frames, mouse, keys and fingers, scripts, the document, pictures and PDF, requests and cookies, and the way from its button over its panel to a finished action (`tests/driving*.test.mjs`, `tests/webstore-chain.test.mjs`). Not tried: Claude, ChatGPT or any other extension itself, and somebody who is signed in there ([driving.md](driving.md)) |
| Reading aloud in Greek | quick | 2026-12-23: Microsoft Stefanos speaks to the end. Checked by its events, not by ear. |
| Translating a page into Greek | quick, full | 2026-12-23: on this computer, one second for a short page |
| Cookie questions | quick | 2026-12-23: 37 of the 40 known sites that asked got a "no". Not: e-food.gr (its button does nothing), e-shop.gr (asks again after loading), bbc.com (has no "no") |
| Installing, installing again while it is open, and removing | packed | 2026-12-25: with two people who have it open at the same time, both are asked, close, and are there again with their pages. That, and that the letters for Chrome go with the data, was tried under another name, beside a browser that somebody uses. 2026-12-24: for one person, without an administrator, into a folder with Greek letters, keeping what a person put there (`tests/setup.test.mjs`). Broken off at each of its 68 steps, it never lost the browser or a file of the person. Not tried: for everyone, and on a Windows without anything of ours |
| Moving in from Chrome and its relatives | packed | 2026-12-24: favourites with folders, both sets as one, history with every visit, small pictures, settings (size of letters, downloads, search, how it starts, sizes of pages), and addresses. A second time brings only what is new, what was changed or deleted here stays so, and all of it can be taken back (`tests/moving*.test.mjs`). 3,000 favourites and 30,000 visits took 5 to 8 seconds, and 3 to 7 to take them back, depending on what else the computer did. All of this with a folder that the test makes. The files of a real Chrome 158, started with an empty folder of its own, were read as well. 2026-12-24: somebody has brought their own things over and it worked; nobody wrote down from which browser, or how much came |
| Extensions from another browser, or from somebody else here | quick | 2026-12-26: from Chrome, Firefox, Zen and another person, all with one question, out of small stores of our own (`tests/moving-extensions.test.mjs`, `tests/own-extensions.test.mjs`). Settings came for one of Chrome's and one of Firefox's, and only those that are named. A second browser of the same person had all of its extensions with everything that they had stored, except for what looked like a password manager. No real extension of anybody has been tried in this way |
| What is new in Chrome comes by itself, also from the phone | quick | 2026-12-25: favourites, visits and what is open on other devices, within three minutes and without a word, from a folder that the test makes (`tests/follow.test.mjs`, `tests/phone.test.mjs`). It says what is missing for that: Chrome closed, signed out for the moment, a switch that is off, a phrase of one's own, an account from work. One file that cannot be read does not keep the others from coming. Beside 150,000 other pages a new one is found in well under a second. Our reader for its database was compared with Google's own library (`tests/leveldb.test.mjs`) and with the files of a real Chrome 158 in empty folders. No real phone has been tried |
| The file that Google writes about somebody's Chrome | quick | 2026-12-25: found when it has been downloaded, taken in and taken back (`tests/google-archive.test.mjs`). 300,000 visits take about two seconds to read. Made like files from 2024 to 2026 that others have published. No file of a real account has been tried |
| Once a day from the account at Google | quick | 2026-12-25: with a Google of our own that answers as the real one describes it: the whole way, a refusal, only some of it, errors, the end, and going on after a restart (`tests/google-link.test.mjs`). Google's own page: not tested, needs somebody with a project there ([google-link.md](google-link.md) says how) |
| Moving in from Firefox | packed | 2026-12-24: favourites, history and small pictures, from files that our own engine had made. Not tried with a newer Firefox. Into a browser of one's own (see below) all of it comes at once, also passwords and sign-ins: full, 2026-12-25. Open pages do not come |
| Several people, or several accounts, on one computer | full | 2026-12-25: each with a browser of their own. How they are added, renamed and deleted, whose browser opens for a link, the question at the start (since 2026-12-26 it is asked as soon as there are two), a list that was lost or spoiled, the program in another folder, a crash with letters in the folder that Windows writes in its own way, and that all of them close and come back for a new version (`tests/people.test.mjs`). A new version itself was not taken in with two of them open |
| An account at Mozilla | packed | 2026-12-25: with a Mozilla of our own and two browsers: signing in and out, what travels, a page sent from one to the other, also from a private window, deleting on each side, clearing the history, the same favourites and passwords on both beforehand, taking back what came from Chrome, and a browser that is closed before it has looked at the account (`tests/account.test.mjs`). Mozilla's own servers and a Firefox on a phone: not tested ([mozilla-account.md](mozilla-account.md)) |
| The same favourites here and in Chrome | packed | 2026-12-25: with our extension in a real Chromium, from its question about the permissions on, through the entry in the settings of Windows and our small program (`tests/bridge-chrome.test.mjs`). Thousands of stories at random in which somebody changes both sides at once, takes some of it back, or Chrome is ended in the middle end with the same on both and nothing lost (`tests/bridge-compare.test.mjs`). With a Chrome of our own also: somebody else signs in there, one side comes back from an older copy, and favourites that are only on that computer (`tests/bridge.test.mjs`). Google Chrome itself, somebody who is signed in there, and a phone: not tested ([bridge.md](bridge.md)) |
| Passwords from Google's page, without a file | packed | 2026-12-24: with a page of ours that hands its file over as Google's script does. Google's own page: not tested, needs somebody with an account there |
| Passwords and favourites from the file that Chrome writes | packed | 2026-12-24: found by itself in Documents, taken in, and deleted when the person says so. Passwords also from the tables of other programs, with whatever stands between the columns (`tests/moving-files.test.mjs`). How those look comes from what their makers and other importers have published, not from files of theirs. The names of Chrome's buttons come from its public translations, not from looking |
| A crash report reaches a receiver on this computer | packed | 2026-12-23: only the fields of `OurReportFields.txt` arrive, no address, no folder, no memory file (`tests/crash.test.mjs`) |
| Our signed update goes in, a stranger's is refused | packed | 2026-12-25: from our own server, fetched in parts by Windows, with our own version number (`tests/update.test.mjs`) |
| Logos of programs inside macOS disk images | packed | 2026-12-24: the right one for all 46 real images that hold a program with a logo, from 2002 to today, each read in about a tenth of a second or less. Twelve of them were tried in the browser, the others with the same code outside of it (`tests/disk-image.test.mjs` makes small ones of its own) |
| It talks only with those that it needs | packed | 2026-12-23: nine names in the first minute, all of them explained in `tests/quiet.test.mjs`. 2026-12-24: Google now hands out the part for locked films under its main name too |

## Firefox's own parts that ours replaced

Look at the originals after every new Firefox version.

| Part | Ours | Original |
|---|---|---|
| The window: tabs, bar, address field, menus | `main.mjs` and what it imports | `browser/base/content/browser.xhtml`, `browser/themes/` |
| Keys | `keys.mjs`, `patches/keys.patch` | `browser/base/content/browser-sets.inc.xhtml`, `devtools/startup/DevToolsStartup.sys.mjs` |
| Favourites: the window with folders, and the bar under the address | `favourites*`, `kept.sys.mjs` | `browser/components/places/content/` (the Library, the toolbar, the panels) |
| Bringing things from another browser | `moving*`, `old-*.sys.mjs`, `chrome-files.sys.mjs`, `chrome-devices.sys.mjs`, `leveldb.sys.mjs`, `follow.sys.mjs`, `google-*`, `firefox-files.sys.mjs`, `favourites-file.sys.mjs`, `password-file.sys.mjs`, `google-passwords.mjs`, `actors/Passwords*.sys.mjs` | `browser/components/migration/` |
| Bars that say something about a page | `notes.mjs` | `toolkit/content/widgets/notificationbox.js` and its callers |
| Questions of pages | `questions.mjs`, `questions.css` | `toolkit/modules/PopupNotifications.sys.mjs`, `browser/base/content/popup-notifications.inc.xhtml` |
| Messages of pages | `messages.mjs`, `messages.css` | `toolkit/components/prompts/`, `toolkit/modules/SubDialog.sys.mjs` |
| The card of a page in the list, and how much memory the page takes | `memory.mjs`, `hints.css` | `browser/components/tabbrowser/content/tab-hover-preview.mjs` |
| Giving a page to somebody else | `share.*` | `browser/modules/SharingUtils.sys.mjs`, `browser/components/qrcode/` |
| Pictures of downloaded files | `file-picture.mjs`, `file-kinds.mjs`, `inside/` | `browser/components/downloads/DownloadsViewUI.sys.mjs` |
| Extensions | `addons*.mjs`, `groups.mjs`, `webstore*`, `driving/`, `driven.*`, `actors/Driven*.sys.mjs`, `extension-notices.sys.mjs`, `side-panel.mjs`, `side-page.css` | `browser/base/content/browser-addons.js`, `browser/components/extensions/ExtensionControlledPopup.sys.mjs`, `browser/base/content/webext-panels.*` |
| New version | `updates.mjs`, `overlay/toolkit/mozapps/update/updater/progressui_win.cpp` | `browser/components/customizableui/content/panelUI.js`, `toolkit/mozapps/update/UpdateListener.sys.mjs`, `toolkit/mozapps/update/updater/progressui_win.cpp` |
| Translating a page | `translate-page.mjs` | `browser/components/translations/content/fullPageTranslationsPanel.js` |
| Taking a picture of a page | `picture*.mjs`, `picture.css`, `actors/Picture*.sys.mjs` | `browser/components/screenshots/` |
| Pages that cannot be shown | `error*.mjs`, `error.html`, `meant.mjs`, `actors/Error*.sys.mjs` | `toolkit/content/aboutNetError.html`, `toolkit/components/httpsonlyerror/`, `browser/base/content/blockedSite.xhtml`, `aboutRestricted` |
| After a page or the browser stopped | `crashes.sys.mjs`, `crashed*`, `recovery.*`, `restore*`, `restart*`, `actors/Crashed*.sys.mjs` | `aboutTabCrashed`, `aboutFrameCrashed`, `aboutSessionRestore`, `aboutWelcomeBack`, `aboutRestartRequired`, `browser/modules/ContentCrashHandlers.sys.mjs`, `browser/actors/AboutTabCrashedParent.sys.mjs` |
| Only the text of a page, and the voice | `reading*`, `player.mjs`, `voices.mjs`, `patches/reading.patch` | `toolkit/components/reader/`, `toolkit/components/narrate/` |
| PDF files | `pdf*`, `actors/Pdf*.sys.mjs`, `patches/pdf.patch` | `toolkit/components/pdfjs/` |
| Printing, and questions about links and files | `print-*`, `printed.mjs`, `ask*`, `file-question.sys.mjs`, `patches/print.patch` | `toolkit/components/printing/content/`, `toolkit/mozapps/handling/`, `toolkit/mozapps/downloads/` |
| Films: controls, small window, whole screen | `film*`, `whole-screen.*`, `patches/video.patch` | `toolkit/content/widgets/videocontrols.js`, `toolkit/components/pictureinpicture/`, `browser/base/content/browser-fullScreenAndPointerLock.js` |
| What opens at a field of a page | `fields.*`, `suggestions.mjs`, `drop-down.mjs`, `calendar*`, `colours*`, `patches/fields.patch` | `toolkit/content/widgets/autocomplete-*`, `datetimepicker.xhtml`, `colorpicker.html`, `toolkit/actors/Select*.sys.mjs` |
| Several people here, and the question at the start who is there | `people*`, `who*`, `patches/people.patch` | `browser/components/profiles/`, `toolkit/profile/` |
| The account at Mozilla, and what arrives from other devices | `account*`, `patches/account.patch` | `browser/base/content/browser-sync.js`, `browser/components/AccountsGlue.sys.mjs`, `services/fxaccounts/FxAccountsWebChannel.sys.mjs`, `browser/components/preferences/sync.js` |
| A small program that Chrome starts | `overlay/browser/app/nmhproxy/` | `browser/app/nmhproxy/`, `browser/modules/FirefoxBridgeExtensionUtils.sys.mjs` |
| Emptying a private window | `forget-private.mjs` | `browser/components/privatebrowsing/ResetPBMPanel.sys.mjs` |
| Sharing the screen | `sharing.css` | `browser/themes/shared/webRTC-indicator.css`, `browser/base/content/webrtcIndicator.*` |
| Answers to cookie questions | `cookie-answers.sys.mjs`, `patches/cookies.patch` | `toolkit/components/cookiebanners/` |
| Installing, removing, and what Windows knows about the browser | `setup/`, `system.mjs`, `patches/installer.patch` | `browser/installer/windows/nsis/`, `toolkit/mozapps/installer/windows/nsis/`, `browser/components/shell/` |
| After the whole browser fell over | `report.mjs`, `patches/crash-privacy.patch` | `toolkit/crashreporter/client/app/` |

What still has Firefox's own styles is listed in `leftovers.css`: a few rare panels (signing in with an account of another site, keeping an address that was typed). The one for addresses now also comes up in Greece, since they can be kept here.

## Known gaps

- When an extension lets go of a page or is stopped, a page that is busy for more than six seconds at that moment could still take the mouse. Esc gives it back.
- What an extension has written into the memory of a website (`localStorage`) stays there after it has gone, as in every browser.
- Chrome is taking its open file with favourites away. On 2026-12-24 one in a hundred with version 160 had none any more, and half of those with test versions. There the window leads to Chrome's own «Export bookmarks». Look before each release how far it has come: `https://clientservices.googleapis.com/chrome-variations/seed?osname=win&channel=stable&milestone=160`, the entry `EncryptBookmarks`.
- What somebody changes here goes to a phone with Chrome only for favourites, and only with our extension in the Chrome of this computer. It is not in Chrome's store yet, so it has to be added by hand. Before a version for everybody it has to be there, or its number in `brand.json` has to be empty ([bridge.md](bridge.md)). One page at a time also goes with its square code.
- With an account at Mozilla on two computers only one of them should have the same favourites as Chrome. Both together can make a favourite stand there twice when something new arrives on both ways at the same moment. The window says so.
- A page that came from Chrome to two computers, was opened on neither of them since, and is then deleted from the history of one, stays in that of the other, also with an account at Mozilla.
- The folder of a person that somebody has deleted by hand, while links still opened there, ends in a message of the engine.
- There is no icon on the desktop for each person.
- What is open on the phone at this moment needs Chrome on this computer, signed in and running. What was looked at there also comes with the file from Google, or a day later through the link. Google does not know our program yet: only whoever makes a project of their own there can have that link.
- Chrome keeps some people's newest history in a file beside the database (a trial of Google's). Then only a copy of all of it tells what is new, and that is taken every twenty minutes at most.
- Of each browser only one account comes into the same browser here. Another one gets a browser of its own under «Άτομα».
- Sign-ins, passkeys and cards do not come from Chrome. It locks them, and that lock is not ours to open.
- After very much was taken back (30,000 visits) the engine needs up to 14 seconds to close, when that happens right away.
- A favourite whose address was changed in the other browser is still known by its first one. When it then comes by another way too, from a file or after somebody has signed in there, it can stand here twice, or come back once although it was deleted here.
- Google's lock opens films only for programs that one of Google's partners has signed, on most big sites. Ours is not signed. If it ever is, the engine passes the signatures on only with `MOZILLA_OFFICIAL` (`dom/media/gmp/ChromiumCDMAdapter.cpp`), which our build does not set.
- A film with the lock in the graphics card does not start when its first seconds are not locked, as on Netflix with advertising (bug 2071106). Firefox 157 has the repair, the long-support version does not get it.
- An empty window that a page fills with words, without any colour, is dark in dark colours, so black words are hard to read. The engine has this fault too (bug 1860098).

- Giving a page away by email or with another app was not tried: both open on the screen of whoever works at this computer.
- Files that show only the drawing of their kind: disk images from before the middle of 2002 and those that hold a CD, programs for a Mac whose logo stands only in `Assets.car`, programs on a shared folder of another computer, and pictures that the engine cannot draw (HEIC, TIFF, PSD).
- Extensions from the Chrome Web Store: nobody has signed in to one, and none has got a new version from Google's real store. Both were tried only with a small store of our own.
- `docs/firefox-updates.md` was tried only as far as looking (`--look`), because no newer version is out.
