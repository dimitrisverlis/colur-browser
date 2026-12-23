# Colur (working name)

A web browser for Windows in Greek and English, with an interface of its own. The engine underneath is Firefox's (Gecko, long-support version 153). Mac and Linux come later.

What it does differently:

- **Pages as windows.** Any page can lie over another one or share the screen with it. Downloads, history, favourites and settings are windows too, so nobody leaves the page they are on.
- **Easy mode** for older people: larger letters and buttons, with words on them, and a way out of pages that do not let go.
- **It says "no" to cookies by itself**, blocks adverts after one press, reads pages aloud and translates them on the computer itself.
- **Firefox's extensions** work, from Mozilla's site.
- **Crash reports** go out only if the person agreed. They never say which pages somebody saw.

What has really been tried is in [docs/STATUS.md](docs/STATUS.md).

## Starting from an empty folder

You need Windows, Git, [Node 24](https://nodejs.org) and [MozillaBuild](https://wiki.mozilla.org/MozillaBuild) in `C:\mozilla-build`.

```
npm install
node scripts/fetch-engine.mjs     Firefox's source, only once (about 1 GB)
npm run build:quick               our interface on the program that Mozilla compiled
```

The browser is then `obj-quick\dist\bin\firefox.exe`. Start it with `--new-instance --profile <an empty folder>`, so that it never touches the data of an installed Firefox.

The full version, which people get, also needs Visual Studio 2022 with the C++ tools and the Windows SDK, and Rust in the version named in `engine.lock`, installed under `~/.mozbuild/rustup`. The first build takes about an hour:

```
npm run build:release
npm run package                   program folder, zip and installer in obj-release/dist
```

Updates are signed with a key that is not in this repository. Without it everything can be built, but no installed browser accepts the result as an update.

## Where to read on

| | |
|---|---|
| [CLAUDE.md](CLAUDE.md) | the rules, where everything is, and what is not obvious |
| [docs/design.md](docs/design.md) | what people see, and why |
| [docs/plan.md](docs/plan.md) | the plan |
| [docs/firefox-updates.md](docs/firefox-updates.md) | bringing in a new Firefox, every two weeks |
| [server/README.md](server/README.md) | the server for updates, crash reports and messages |

## Licences

Firefox belongs to Mozilla and is under the [MPL 2.0](https://www.mozilla.org/MPL/2.0/). So are our changes to its files, in `patches/`. The letters are Fira Sans (SIL Open Font License) and the pictures are from Lucide (ISC); both texts lie beside them. For our own files no licence has been chosen yet.

This is not a product of Mozilla.
