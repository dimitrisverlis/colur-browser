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
| Extensions from addons.mozilla.org | quick | 2026-12-23: uBlock Origin, Bitwarden, Dark Reader, Privacy Badger, SponsorBlock, Worldwide Radio, LanguageTool |
| Extensions from the Chrome Web Store | packed | 2026-12-24: in the real store, in Greek. Google Translate came in with our button, translated a word, and was still there after a restart. For GoFullPage the version for Firefox was offered, and it came from Mozilla. The question about Claude says what it cannot do here |
| How many of them start | quick | 2026-12-24: all 113 popular ones that were tried come in, 93 to 99 of them start without an error of their own, without the internet and without signing in. It does not say that everything in them works. Seen at work: uBlock Origin Lite, Dark Reader, Video Speed Controller, GoFullPage, Momentum, Google Translate. What does not work stands in [webstore.md](webstore.md) |
| Reading aloud in Greek | quick | 2026-12-23: Microsoft Stefanos speaks to the end. Checked by its events, not by ear. |
| Translating a page into Greek | quick, full | 2026-12-23: on this computer, one second for a short page |
| Cookie questions | quick | 2026-12-23: 37 of the 40 known sites that asked got a "no". Not: e-food.gr (its button does nothing), e-shop.gr (asks again after loading), bbc.com (has no "no") |
| Installing, installing again while it is open, and removing | packed | 2026-12-24: for one person, without an administrator, into a folder with Greek letters, keeping what a person put there (`tests/setup.test.mjs`). Broken off at each of its 68 steps, it never lost the browser or a file of the person. Not tried: for everyone, and on a Windows without anything of ours |
| A crash report reaches a receiver on this computer | packed | 2026-12-23: only the fields of `OurReportFields.txt` arrive, no address, no folder, no memory file (`tests/crash.test.mjs`) |
| Our signed update goes in, a stranger's is refused | packed | 2026-12-23: from our own server, fetched in parts by Windows (`tests/update.test.mjs`) |
| Logos of programs inside macOS disk images | packed | 2026-12-24: the right one for all 46 real images that hold a program with a logo, from 2002 to today, each read in about a tenth of a second or less. Twelve of them were tried in the browser, the others with the same code outside of it (`tests/disk-image.test.mjs` makes small ones of its own) |
| It talks only with those that it needs | packed | 2026-12-23: nine names in the first minute, all of them explained in `tests/quiet.test.mjs`. 2026-12-24: Google now hands out the part for locked films under its main name too |

## Firefox's own parts that ours replaced

Look at the originals after every new Firefox version.

| Part | Ours | Original |
|---|---|---|
| The window: tabs, bar, address field, menus | `main.mjs` and what it imports | `browser/base/content/browser.xhtml`, `browser/themes/` |
| Bars that say something about a page | `notes.mjs` | `toolkit/content/widgets/notificationbox.js` and its callers |
| Questions of pages | `questions.mjs`, `questions.css` | `toolkit/modules/PopupNotifications.sys.mjs`, `browser/base/content/popup-notifications.inc.xhtml` |
| Messages of pages | `messages.mjs`, `messages.css` | `toolkit/components/prompts/`, `toolkit/modules/SubDialog.sys.mjs` |
| The card of a page in the list, and how much memory the page takes | `memory.mjs`, `hints.css` | `browser/components/tabbrowser/content/tab-hover-preview.mjs` |
| Giving a page to somebody else | `share.*` | `browser/modules/SharingUtils.sys.mjs`, `browser/components/qrcode/` |
| Pictures of downloaded files | `file-picture.mjs`, `file-kinds.mjs`, `inside/` | `browser/components/downloads/DownloadsViewUI.sys.mjs` |
| Extensions | `addons*.mjs`, `webstore*`, `extension-notices.sys.mjs`, `side-panel.mjs`, `side-page.css` | `browser/base/content/browser-addons.js`, `browser/components/extensions/ExtensionControlledPopup.sys.mjs`, `browser/base/content/webext-panels.*` |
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
| Emptying a private window | `forget-private.mjs` | `browser/components/privatebrowsing/ResetPBMPanel.sys.mjs` |
| Sharing the screen | `sharing.css` | `browser/themes/shared/webRTC-indicator.css`, `browser/base/content/webrtcIndicator.*` |
| Answers to cookie questions | `cookie-answers.sys.mjs`, `patches/cookies.patch` | `toolkit/components/cookiebanners/` |
| Installing, removing, and what Windows knows about the browser | `setup/`, `system.mjs`, `patches/installer.patch` | `browser/installer/windows/nsis/`, `toolkit/mozapps/installer/windows/nsis/`, `browser/components/shell/` |
| After the whole browser fell over | `report.mjs`, `patches/crash-privacy.patch` | `toolkit/crashreporter/client/app/` |

What still has Firefox's own styles is listed in `leftovers.css`: a few rare panels (signing in with an account of another site, filling in addresses).

## Known gaps

- Google's lock opens films only for programs that one of Google's partners has signed, on most big sites. Ours is not signed. If it ever is, the engine passes the signatures on only with `MOZILLA_OFFICIAL` (`dom/media/gmp/ChromiumCDMAdapter.cpp`), which our build does not set.
- A film with the lock in the graphics card does not start when its first seconds are not locked, as on Netflix with advertising (bug 2071106). Firefox 158 has the repair, the long-support version does not get it.
- An empty window that a page fills with words, without any colour, is dark in dark colours, so black words are hard to read. The engine has this fault too (bug 1860098).

- The desktop shows our program with the name of the engine's version, 153.9.0. Our own version numbers come with the first release.
- Giving a page away by email or with another app was not tried: both open on the screen of whoever works at this computer.
- Files that show only the drawing of their kind: disk images from before the middle of 2002 and those that hold a CD, programs for a Mac whose logo stands only in `Assets.car`, programs on a shared folder of another computer, and pictures that the engine cannot draw (HEIC, TIFF, PSD).
- Extensions from the Chrome Web Store: nobody has signed in to one, and none has got a new version from Google's real store. Both were tried only with a small store of our own.
- `docs/firefox-updates.md` was tried only as far as looking (`--look`), because no newer version is out.
