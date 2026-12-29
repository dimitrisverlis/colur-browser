# Colur (working name)

A web browser in Greek and English, with an interface of its own. The engine underneath is Firefox's (Gecko, long-support version 153). It is there for Windows. For Mac and Linux it is built and tested too, and not given out yet: [how far that is](docs/mac-linux.md).

**[Download the newest version](https://github.com/dimitrisverlis/colur-browser/releases/latest)** for Windows 10 and 11, 64 bit. It installs for you alone and needs no administrator. Nobody has signed the file yet, so Windows asks before it opens it: "More info", then "Run anyway". [What is new](CHANGELOG.md)

From then on new versions come by themselves. While it is open the browser asks the page with the releases every quarter of an hour whether there is a newer one, takes only what was signed with our key, and says so at the bottom of the window.

What it does differently:

- **Everything can stand elsewhere.** Each part of the window and of the home page is dragged to where somebody wants it: all of them in one column at the side, nothing around the page until the mouse comes there, or anything in between. Six arrangements are ready. Whatever somebody does not need, passwords for example, can be switched off altogether. [How it works](docs/arrange.md)
- **Pages as windows.** Any page can lie over another one or share the screen with it. Downloads, history, favourites and settings are windows too, so nobody leaves the page they are on.
- **Moving in takes one press.** Favourites, history, passwords and more come from Chrome and its relatives, or from Firefox. Whoever keeps Chrome on their phone finds here what they open there, and can have the same favourites on both. With Firefox on the phone an account at Mozilla does all of that.
- **A browser for everybody** on the same computer, or for each of somebody's accounts.
- **Passwords for the whole computer**, for whoever wants them: one locked file, also with cards, addresses, notes, codes that change, passkeys and keys for ssh. It fills in forms, too. Other programs get theirs from it with Ctrl Shift Space, and it can lie in somebody's own Google Drive, OneDrive or Dropbox. [How it works, and what it does not protect against](docs/passwords.md).
- **Themes, and a home page of one's own.** Fifteen drawings about which everything can be changed, one's own photographs, or new ones that come by themselves from Wikimedia Commons, all of them taking turns. Whatever can be read in one theme can be read in all.
- **Easy mode** for older people: larger letters and buttons, with words on them, and a way out of pages that do not let go.
- **It says "no" to cookies by itself**, blocks adverts after one press, reads pages aloud and translates them on the computer itself.
- **Firefox's extensions** work, from Mozilla's site. Many of those for Chrome work too, directly [from the Chrome Web Store](docs/webstore.md).
- **Crash reports** go out only if the person agreed. They never say which pages somebody saw.

What has really been tried is in [docs/STATUS.md](docs/STATUS.md).

## Starting from an empty folder

You need Windows with its developer mode switched on, Git, [Node 24](https://nodejs.org), [MozillaBuild](https://wiki.mozilla.org/MozillaBuild) in `C:\mozilla-build`, and about 40 GB of free space. Put this project into a folder whose path has no spaces and at most 55 characters, for example `C:\colur-browser`. Firefox's build refuses any other.

```
npm install
node scripts/fetch-engine.mjs     # Firefox's source, only once (about 1 GB)
npm run build:quick               # our interface on the program that Mozilla compiled
```

The browser is then `obj-quick\dist\bin\firefox.exe`. Start it from this folder, in PowerShell:

```
$env:MOZ_DEVELOPER_REPO_DIR = "$PWD\engine"   # without it, pages cannot read our files
$env:MOZ_CRASHREPORTER_DISABLE = "1"          # this version would send crashes to Mozilla
.\obj-quick\dist\bin\firefox.exe --new-instance --profile "$env:TEMP\try-browser"
```

The profile of its own keeps it away from the data of an installed Firefox.

The full version, which people get, also needs Visual Studio 2022 with "Desktop development with C++" as it is offered (its ATL part is needed too), and Rust in the version named in `engine.lock`, in a place of its own. With [rustup](https://rustup.rs) installed, in PowerShell:

```
$env:RUSTUP_HOME = "$HOME\.mozbuild\rustup"
rustup toolchain install 1.94.1-x86_64-pc-windows-msvc --profile minimal
```

The first build takes about an hour:

```
npm run build:release
npm run package                   # program folder and installer in obj-release/dist
```

A new version goes to everybody with two more steps. `node scripts/make-update.mjs` makes the file that installed browsers fetch, and signs it. `node scripts/release.mjs` makes the release, with the part of [CHANGELOG.md](CHANGELOG.md) about it, and only when everything that it was made of is on `main`.

The key for signing is not in this repository. Without it everything can be built, but no installed browser accepts the result as an update. Whoever makes a browser of their own out of this one needs a key of their own (`release_primary.der` in `overlay/` is the public half), and addresses and a name of their own in `brand.json`.

## Where to read on

| | |
|---|---|
| [CLAUDE.md](CLAUDE.md) | the rules, where everything is, and what is not obvious |
| [CHANGELOG.md](CHANGELOG.md) | what is new in each version |
| [docs/design.md](docs/design.md) | what people see, and why |
| [docs/plan.md](docs/plan.md) | the plan |
| [docs/arrange.md](docs/arrange.md) | the window as somebody wants it: how it is described and put together, and what always has to hold |
| [docs/webstore.md](docs/webstore.md) | extensions from the Chrome Web Store: how, and what is not allowed |
| [docs/google-link.md](docs/google-link.md) | the link to an account at Google: how to get a key for it, and what is not known yet |
| [docs/bridge.md](docs/bridge.md) | the same favourites here and in Chrome: the extension, how to try it by hand, and what its place in Chrome's store needs |
| [docs/mozilla-account.md](docs/mozilla-account.md) | the account at Mozilla: what is different from Firefox, and what is not known yet |
| [docs/passwords.md](docs/passwords.md) | passwords for the whole computer: the locked file, the program that holds it, and what it does not protect against |
| [docs/clouds.md](docs/clouds.md) | the locked file at Google, Microsoft or Dropbox, and what the owner has to do there first |
| [docs/mac-linux.md](docs/mac-linux.md) | Mac and Linux: how they are built without having either, what old computers get, and what only Windows can do |
| [docs/firefox-updates.md](docs/firefox-updates.md) | bringing in a new Firefox, every two weeks |
| [server/README.md](server/README.md) | the server for crash reports and messages |

## Licence

This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

That sentence counts for every file in this repository that does not say anything else, and [LICENSE](LICENSE) holds the whole text. In short: anybody may use, change and pass on the browser, also for money. Whoever gives a changed file of ours to somebody gives them that file as source too, under the same licence. The licence is about the code. It does not give anybody the name and the logo of this browser.

Not ours, and under licences of their own:

- **Firefox** belongs to Mozilla and is under the same licence. So are our changes to its files in `patches/`, and those files in `overlay/` that began as Mozilla's or hold parts of them.
- **The reader for PDF files (PDF.js) and Readability:** [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), and so are our changes to them in `patches/pdf.patch` and `patches/reading.patch`.
- **The letters** are Fira Sans (SIL Open Font License), and **the pictures** on buttons are from Lucide (ISC). Both texts lie beside them.
- **The Greek dictionary** comes from Mozilla's translations and is by Steve Stavropoulos and others (MPL 1.1, GPL 2.0 or LGPL 2.1). Its text lies beside it.
- **The program for passwords** (`keys/`) is made of crates under MIT, Apache 2.0, BSD, ISC and Zlib, whose texts are packed beside it. `keys/src/words.en.txt` is by the Electronic Frontier Foundation (CC BY), and the files in `keys/tests/files` come from the crate `keepass` (MIT).

This is not a product of Mozilla.
