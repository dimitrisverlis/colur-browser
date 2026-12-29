# A new Firefox every two weeks

Mozilla publishes a new Firefox about every two weeks, nearly always with security repairs. Until our browser has them too, everybody who uses it is less safe than they should be. This is the one piece of work that never ends.

## What to do

1. **Look:** `node scripts/update-engine.mjs --look`. It finds the newest release of our line (now 153 ESR), fetches it and tries all our patches on it. Nothing is changed.
2. **If a patch does not fit,** the script names it and the file. Open that file as Mozilla ships it now (`git -C engine show <tag>:<file>`), change the lines in `patches/<name>.patch`, and look again. Files that we replace as a whole (`overlay/`, and pages that `jar.mn` puts in the place of Firefox's) always fit, but the original may have learned something new: compare it with the last version (`git -C engine diff <old tag> <new tag> -- <file>`).
3. **Move:** `node scripts/update-engine.mjs`.
4. **Raise our own number,** `version` in `brand.json`: the middle part for a new Firefox or something new of ours, the last part for a repair in between. Every version that people get needs one of its own, or a crash report could not say which it was.
5. **Commit, build and pack:** `node scripts/build.mjs release`, then `node scripts/package.mjs`. What was packed with something uncommitted is not released.
6. **Test the packed program:** all files in `tests/`, with `PROGRAM=…/obj-release/dist/<exe>/<exe>.exe BUILD=release`. Then use it for a few minutes by hand: sign in somewhere, play a film, print a page, open a PDF. For Linux and Macs push the same to `ports-build` and `ports-build-mac`, and read what they say on the branch `results` ([mac-linux.md](mac-linux.md)).
7. **Make the update** for installed browsers: `node scripts/make-update.mjs`. It needs the key, which lies in `secrets/` on the computer of the owner and nowhere else. Then try it: `tests/update.test.mjs`, with the same `PROGRAM`.
8. **Release** it: say in `CHANGELOG.md` what is new, in both languages, bring everything to `main`, and run `node scripts/release.mjs --all --look`, then without `--look` ([building.md](building.md#giving-out-a-new-version)). The owner has given a standing yes for this (`CLAUDE.md`). At its end it looks as a stranger whether browsers find the update.

## How a new version comes to people

- For as long as it is open each browser asks every quarter of an hour (`custom.update.every`), and 20 seconds after its start, for `update-<system>.xml` in the newest release of the repository (`patches/update-address.patch`, `scripts/lib/systems.mjs`). GitHub hears the address of the computer and which browser this is, and nothing else.
- That note leads to the large file (`.mar`), which lies in the release of its own version. So **never delete a release**: the note for another system can still lead there, when that got nothing new the last time.
- Everybody gets the same note. The browser itself sees that an older version, or the one that it has, is none for it (`patches/updates.patch`). It goes by the number of the build that is compiled into it, and by our own version. In 0.13.1 the first was another one than in the note, and everybody who had it got it again and again: the engine is called two times for one release, and gave each time a new number. So `build.mjs` gives one for both (`MOZ_BUILD_DATE`), and nothing is packed or signed in which they differ (`scripts/lib/build-number.mjs`).
- The updater puts in only what was signed with our key, for the same system, and with a version that is not older than its own. All three stand in the signed part, so whoever gets into the account at GitHub can neither send anybody a program of theirs nor an older one of ours. They could give a false installer to whoever downloads the browser for the first time.
- Whoever has 0.10.0 or an earlier version has to fetch the next one by hand. These ask nobody.
- A card at the bottom of the page says so from the first byte on, and then asks (`updates.mjs`). A page could draw one like it, but ours only closes the browser and opens it again. It never asks anybody to fetch or open a file.
- Several browsers of the same program, one for each person, look one after the other, because only one of them may handle new versions at a time (`update-watch.sys.mjs`). What one has fetched the others see within a minute, and any of them can change over.
- An update waits as long as nobody presses. The next start puts it in, if the browser is open for nobody else. A still newer one is fetched only after that.
- Nothing that goes wrong once keeps the next version away for good, and nobody fetches 90 MB again and again (`update-watch.sys.mjs`; `tests/update.test.mjs` tries each of these):
  - One that is refused, or does not arrive, is fetched again after an hour, then after two, four, and at most once a day. A press fetches it at once, and so does the browser when there is a newer one.
  - One that lies ready, and that two starts in a row have not put in, is thrown away. The card says then where to get it by hand. A start right after the browser was closed does not count, because the old one can still be in the way.
  - After somebody has installed the program anew over a waiting version, that version is fetched once more.
  - A download that has said nothing for an hour and a half is given up. The engine itself needs an hour until it leaves the way in which Windows fetches things.
  - When whoever has fetched a version closes their browser, another one that is open goes on with it.
- **To take a bad version back,** release the version before it again under a higher number. Deleting the release only keeps those from it who do not have it yet.

## Which files deserve a look each time

`docs/STATUS.md` lists the pages and parts of Firefox that we replaced. After a new version, see whether their originals changed.

Extensions from the Chrome Web Store lean on inner parts of the engine and on a number that has to be raised now and then: see the end of `docs/webstore.md`, and for those that use pages the end of `docs/driving.md`.

Several people on one computer and the account at Mozilla put a few functions of the engine in place of others: `prepare` in `people.sys.mjs`, and `replaceHelpers`, `closeNothing`, `keepCleared` and `tameBox` in `account.sys.mjs`. When a new version calls them something else, `tests/people.test.mjs` and `tests/account.test.mjs` say so.

## Once a year

The long-support line ends about a year after it began, and the next one takes over (after 153 comes 175, and 153 ends in September 2027). Then much more changes at once: name the first release of the new line in `update-engine.mjs <tag> --look`, and plan several days for it. On Macs that line prefers Metal, which old ones do not have, so these need a look before anybody gets it ([mac-linux.md](mac-linux.md)).
