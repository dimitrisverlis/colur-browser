# Building the browser

## From an empty folder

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

## The full version

This is the one that people get. It also needs Visual Studio 2022 with "Desktop development with C++" as it is offered (its ATL part is needed too), and Rust in the version named in `engine.lock`, in a place of its own. With [rustup](https://rustup.rs) installed, in PowerShell:

```
$env:RUSTUP_HOME = "$HOME\.mozbuild\rustup"
rustup toolchain install 1.94.1-x86_64-pc-windows-msvc --profile minimal
```

The first build takes about an hour:

```
npm run build:release
npm run package                   # program folder and installer in obj-release/dist
```

How it is built for Macs and for Linux stands in [mac-linux.md](mac-linux.md).

## Giving out a new version

A new version goes to everybody with two more steps. `node scripts/make-update.mjs` makes the file that installed browsers fetch, and signs it. `node scripts/release.mjs` makes the release, with the part of [CHANGELOG.md](../CHANGELOG.md) about it, and only when everything that it was made of is on `main`.

The files for Mac and Linux come from GitHub. Push the same commit to the two branches that build them, and wait until both runs are green (hours for a Mac, about one for Linux):

```
git push origin HEAD:refs/heads/ports-build HEAD:refs/heads/ports-build-mac
node scripts/release.mjs --look     # says what is there, and what is missing
```

They need not wait for each other. `node scripts/release.mjs Windows Linux` gives out these two, and `node scripts/release.mjs Mac` puts the third into the same version later on. A system that gets nothing new keeps what it had, with its own version beside it, because pages lead to the newest file for each of them (`releases/latest/download/colur-mac.dmg`). With `--untested` it also takes what GitHub has packed and is still testing. Only the owner decides that, because installed browsers fetch it at once.

Whether they really get it can be seen a few minutes later, for Mac and Linux at GitHub (`.github/given-out.mjs`, what it saw lies on the branch `results` in the folders `given-out-…`):

```
git push origin HEAD:refs/heads/ports-out
```

The key for signing is not in this repository. Without it everything can be built, but no installed browser accepts the result as an update. Whoever makes a browser of their own out of this one needs a key of their own (`release_primary.der` in `overlay/` is the public half), and addresses and a name of their own in `brand.json`.

## The pictures of the README

They come out of the packed program and never out of a drawing program. When something that they show looks different, take them again, in Git Bash:

```
PROGRAM=<path>/colur.exe BUILD=release node scripts/pictures.mjs                    # all of them, in a few minutes
PROGRAM=<path>/colur.exe BUILD=release node scripts/pictures.mjs el passwords box   # only these, in Greek
```

The websites in them are made up (`scripts/lib/made-up-web.mjs`, `scripts/lib/drawings.mjs`), so that no picture of ours shows a page or a logo of somebody else. Look at each of them before it goes anywhere.
