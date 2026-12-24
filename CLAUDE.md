# Colur (working name)

A web browser built from Firefox ESR. Windows first, Mac and Linux later. The approved plan is `docs/plan.md`, what people see and why is in `docs/design.md`.

## Rules

- **No code, icons, texts or music from TWBP or the old Colur.** TWBP is GPL v3. Reuse ideas only.
- **Firefox's source lives in `engine/` and is never committed.** Change it only through `patches/` (small edits) and `overlay/` (our own files), so a new Firefox version can be dropped in.
- **`docs/STATUS.md` lists only what was run and seen working.** No percentages, no "should work".
- **Nothing is uploaded, published or deployed without the owner's explicit yes.**
- The product name comes from `brand.json` only. Folder names, preferences and IDs stay neutral, so the product can be renamed.
- No Windows-only code outside packaging and window glass.
- Every visible text exists in Greek and English. Greek uses the polite plural and plain words.
- **The look is Workflow Repair's, and flat.** A surface is told apart by its fill and one thin line, never by a shadow, a shine or a coloured glow. The window in use has a blue line all around it. Whatever is chosen gets a blue wash, a blue line and blue letters. The values are in `tokens.css` in `overlay/browser/components/custom/content/`.
- Toolbar buttons are pictures only. Their names beside them are an option (`custom.toolbar.names`), on in Easy mode.
- **Nothing of Firefox's own interface may be seen, not even for a moment while a window opens.** `docs/design.md` says what that means.
- Crash reports never contain web addresses, page text, passwords or the memory file unless the person agrees for that one crash.
- Bug reports never record what the person was doing.

## Where things are

| Place | What |
|---|---|
| `engine/` | Firefox's source at the commit in `engine.lock`, with our changes in it. Not in git |
| `overlay/` | Our own files, in the layout of the source. Nearly all of the interface is in `browser/components/custom/content/`: `main.mjs` puts the window together, `main.css` lists the styles, `tokens.css` has the colours and lines, `texts.mjs` the words |
| `patches/` | Our small changes to Firefox's files. Words such as `{{name}}` come from `brand.json`, also in `overlay/` |
| `obj-quick/`, `obj-release/` | The two builds. Quick: Mozilla's compiled program with our interface, ready in half a minute. Release: compiled here, what people get |
| `tests/` | Tests that use the real browser like a person |
| `setup/` | Our own installer and remover for Windows, in C++ (`setup/README.md`) |
| `server/` | What will run on our server: updates, crash reports, messages |

## Working on it

```
npm install                               # only in a new copy of this project
node scripts/fetch-engine.mjs             # Firefox's source: in a new copy, and after a pull that changed engine.lock
node scripts/apply.mjs                    # puts overlay/ and patches/ into engine/
node scripts/build.mjs quick              # builds the quick version
node scripts/build.mjs release            # builds everything (an hour the first time)
node scripts/build.mjs release screens    # only what is not compiled (a minute)
node scripts/package.mjs                  # packs the release build: program folder, zip, installer
node scripts/setup.mjs --pictures         # compiles only the installer and draws all its screens
node scripts/patch.mjs <name> <file> …    # saves what was changed by hand in engine/ as patches/<name>.patch
BUILD=quick node --test tests/<name>.test.mjs
PROGRAM=<path>/colur.exe BUILD=release node --test tests/<name>.test.mjs    # the packed program, as people get it
```

The last two lines are for Git Bash. In PowerShell: `$env:BUILD="quick"; node --test tests/<name>.test.mjs`.

- The files of both builds are links into `engine/`. A changed style or script works after `apply`; a **new** file needs a build. With Windows' developer mode off they are copies, and every change needs a build.
- The last step of a full release build needs about 18 GB of memory for itself. With many test browsers open it ends with "out of memory".
- `release screens` keeps the number of the build before (`BuildID`). A profile that was used with that one goes on with its old `*.sys.mjs`, because the engine keeps the scripts from its start for as long as the number stays the same. A whole `release` build gives a new number in its first minute. When it runs out of memory later on although nothing compiled has changed, `release screens` after it makes a good build all the same.
- Never run `apply` while something builds or packs. A program from `obj-release/dist/bin` that is still open makes linking fail.
- `patches/` with `{{words}}` in them are changed by hand; `patch.mjs` refuses them. Name all files of a patch again when you save it.
- Test windows open on a Windows desktop that nobody sees (`tests/lib/hidden.ps1`), never on the owner's screen. The clipboard is shared with it, so a test that copies something runs with `visible: false`. When a window closes there, Windows does not always bring the next one to the front, also not for other programs. `hands` (`tests/lib/window.mjs`) does it at the beginning of each piece of code; one that closes a window and goes on calls `window.focus()` itself.
- The quick build has no Greek inside. Tests use English; pictures in Greek need a language pack.
- A key that somebody holds down is `{ type: 'keydown', repeat: true }` in a test. With a number instead of `true` the engine takes each one for a new press.

## Things that are not obvious

- **Styles.** Firefox's own rules for the window lie in a layer (`main.css`), so every rule of ours is stronger. Its shared values for pages and buttons get ours through `engine.css`. `leftovers.css` holds what a few panels of Firefox still need and only gets shorter.
- **The window shows itself after `load`.** Whatever is asked for before that must be local and quick, and pictures of pages (`page-icon:`) must wait until afterwards.
- **Our modules** run in the window with all rights. `*.sys.mjs` run once for the whole program. `home-page.mjs` and other pages of ours run without rights and hear from the window what they need.
- **A page of Firefox** is replaced by one of ours with `% override` in `jar.mn`, or its address leads to a window (`lead.mjs`).
- **A page that cannot be shown** gets `error-page.mjs`. A new name of the engine for a failure needs a line in `error-cases.mjs`, and a new case its words in `error-words.mjs`; `tests/errors.test.mjs` says which are missing.
- **When a page stops**, Firefox notices it, holds its report and brings it back. `crashes.sys.mjs` wraps a few functions of its `TabCrashHandler`, so that names, places and reports are as our pages say (`crashed*`, `restore*`, `restart*`), and uses some inner names of its tab list, such as `_labelIsInitialTitle`. `tests/recovery.test.mjs` says which of them a new version has changed.
- **Printing and the questions about files and links** are pages of ours (`print-window.html`, `ask-program.html`, `ask-file.xhtml`) on which Firefox's scripts still work. They find every part by its id or name, so those stay, and what nobody should see is hidden and not removed. The engine's own window for files is replaced by a part of ours (`file-question.sys.mjs`), so `HelperAppDlg.sys.mjs` stays as Firefox made it.
- **What opens at a field of a page** starts in `fields.mjs`. Firefox finds, fills in and talks to the page; its two lists get lines of ours (`suggestions.mjs`, `drop-down.mjs`). The calendar, the clock and the colours are pages of ours (`calendar.html`, `colours.html`) in panels whose size and place come from `picker-panels.mjs`. `FieldsChild` asks the page about its fields. `typed-before.sys.mjs` lets Firefox find what was typed before without accents.
- **The reader for PDF files** is PDF.js with its own elements in our order. `viewer.html` loads `pdf.css` and, before PDF.js itself, four plain scripts, because a module of ours is refused there: the words (`pdf-words.js`), what the window asks for search and voice (`pdf-reader.js`), what PDF.js itself loses when pages are moved or deleted (`pdf-mend.js`), and the page (`pdf-page.js`). What PDF.js forces with `!important` is taken back in `@layer first` (`pdf-base.css`). A new version can bring new sentences, other elements and its own repairs: `tests/pdf.test.mjs` shows whether it still fits, and whether `pdf-mend.js` is still needed.
- **The reading view** (`reading*.sys.mjs`) takes the place of Firefox's `AboutReader`; Firefox still finds the article.
- **Moving in from another browser.** `old-browser.sys.mjs` knows who is there, `chrome-files.sys.mjs` and `firefox-files.sys.mjs` read (a copy of each database, taken in a quiet moment), and `moving-in.sys.mjs` puts it among the favourites and the history. It remembers in `moved-in.sqlite` what came from where, only as marks, so that nothing comes twice, nothing returns that was deleted here, and all of it can be taken back (for 30 days, `TAKE_BACK`). A favourite gets its name in the engine from its address and the second in which it was added, a folder from what it is called and that second. So it is the same one whichever way it comes, and all of these names begin with `mv-`. How it looked when both sides agreed is written down once for each (`kept`), and not for each source. What the person had here before is recognised, but never changed or removed from there. What was deleted here comes only for whoever asks for it (`again`). Taking back means everything that ever came from there, so the question before it says how much that is (`whatGoes`). A file with favourites is told apart by what is in it, because Firefox gives all of its files the same name. What could not be read, was locked, stopped or turned off stays written beside its source (`missing`), so that every window can say it later too. How many favourites open nothing here, or were deleted here, only the window says in which they were brought. The engine's own importer (`browser/components/migration/`) is not used: it brings everything twice, says nothing when it fails, and opens Chrome's file with passwords only to list who is there.
- **Passwords from Google's page.** `PasswordsChild` does its work only while the card for it is open (`google-passwords.mjs`), and only in the tab that was opened for this. There it takes the file before it is saved; in every other tab the file is saved as usual. `PasswordsParent` believes only Google's own page in that tab. If Google changes how the page hands its file over, it is simply saved, and `moving-file.mjs` finds it there. Tables are read by `password-file.sys.mjs` and not by the engine's own reader: a file that was only found is looked into before anybody has said yes, and any page can save one that would stop the browser. Whoever closes our window, or even the browser window, while passwords are coming still sees afterwards what came, because the file with all of them lies there.
- **What comes by itself into an open window**, such as a file that was just found, goes in with `askByItself` (`moving-file.mjs`): for a second nothing there can be pressed, and no button gets the keyboard. Any page can bring that about while somebody writes in it, or while they press something in the same place. It waits anew whenever the browser window comes back to the front, a page leaves the whole screen, or the list of a drop-down closes (`isUnasked` in `windows.mjs`), because a page can hide our window behind any of these and let go just under a press. Where one button makes way for another, `pressOnce` (`setting-rows.mjs`) keeps a held Enter and a double click from pressing both. A button that begins something large hears the keyboard only after a second (`onceRead`), because many people press Enter until something ends.
- **Favourites.** `kept.sys.mjs` has the whole tree, the changes that can be taken back, and the newest ones for the home page; the window and the bar both use it. The room for the bar is `--look-favourites-height`. A page that is pulled out of the list has to be taken wherever it is let go, or the engine makes a window of it.
- **Films and sounds** (`film.js`, `film.css`) stand in the place of the engine's `videocontrols.js`. The engine still looks for some parts by id and class (named at the top of `film.js`) and puts subtitles above `#controlBar`. The small window (`film-window.xhtml`) is our page around the engine's unchanged `player.js`, so it keeps every id of `player.xhtml`. What a press on the small tile does, also when it comes twice, stands in `video.patch`.
- **A picture of a page** (`picture*.mjs`) is ours from the keys to the file; the engine only draws it. `PictureChild` stands in every page and knows what moves, what stays at the edges, and what a page takes away when nobody sees it. `tests/picture.test.mjs` measures the files that come out, so run it after each change there.
- **Extensions from the Chrome Web Store** (`webstore*`, `patches/webstore*.patch`). A package is never changed: the engine reads it as Google's store signed it, its manifest is translated in memory, and `webstore-bridge.js` adds what only Chrome has. No script may fetch anything from the store, also no test. `docs/webstore.md` says why and how.
- **What the engine wants to say** comes as cards (`notes.mjs`), short messages (`toast.mjs`), questions (`questions.mjs`) or windows over the page (`messages.mjs`). A new kind needs words of ours in `notes.mjs`.
- **Glass** inside the window only sees the page while a common parent is drawn as one picture (`windows.css`, the rule with `opacity: 0.999`). Lists and panels are windows of Windows, which blurs them itself (`list.css`). What stands in a frame on glass, such as the messages of a page, needs `background: none` for its root. Blur it by 15 or 30 pixels: with other numbers the page also shows through as sharp as before when there is no graphics card (`tokens.css`).
- **Pictures of files.** Windows takes the logo out of a program only if `moz-icon:` gets the address of the file (`file:///…`). With a path, as Firefox writes it, every program gets the same picture. It is asked only about files that are called like a program: others, such as `.library-ms`, can say that their picture is on another computer, and Windows would sign in there. Logos in disk images and covers of songs come from `inside/`, which runs with all rights beside the window (`worker.mjs`) and reads files from the internet: it believes nothing that stands in them, counts what it does, and never draws. `moz-remote-image:` does that, in the program of the extensions, which stands still meanwhile. So nothing is given to it that could take long: no SVG, and no picture with too many points (`measures.mjs`). It gets the address of a blob: a photograph inside of the address itself would stop the whole window.
- Firefox's tabs, address field and side bar still work underneath. Some of its code reads the styles of its elements; comments in the style files say where.

## Engine version

`engine.lock` holds the exact Firefox release. Mozilla ships security updates about every two weeks; see `docs/firefox-updates.md`.
