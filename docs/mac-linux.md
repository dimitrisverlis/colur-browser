# Mac and Linux

The browser is the same everywhere: one interface, one engine, one repository. This page says how it is built for Macs and for Linux without having either at hand, what old computers get, and what only Windows can do. What was really seen working stands in [STATUS.md](STATUS.md).

## How it is built

GitHub lends its computers to public repositories, and a Mac's program may only be made on a Mac. So both builds run there (`.github/workflows/`).

| Workflow | When | What it does |
|---|---|---|
| `quick.yml` | a push to `ports` | our screens on the engine that Mozilla has compiled, for Linux, Apple Silicon and Intel; pictures of our screens; the tests. About twenty minutes |
| `build.yml` | a push to `ports-build` for Linux, and to `ports-build-mac` for Macs | everything compiled and packed as people get it, then tested. Hours the first time. Afterwards about twenty minutes for Linux, and for Macs 50 minutes for both halves together and half an hour for the rest. What was compiled is kept for the next time, also when something fails |
| `given-out.yml` | a push to `ports-out`, after a new version has gone out | puts the version before on two Macs and a Linux, and looks whether each becomes the new one by itself, out of the real release. A few minutes |
| `again.yml` | one of these has ended | goes on with a run in which a job never got a computer, ten minutes later. GitHub only listens to it on `main` |

- **What came out lies on the branch `results`**, in one folder for each job: the logs, the tests and the pictures (`.github/tell.mjs`). Everybody can read it without signing in. It never holds more than the newest. The packed programs lie beside the run on GitHub, for whoever is signed in.
- `git push origin HEAD:refs/heads/ports-build-mac` starts a full build for Macs of what is here now. It makes a program for each kind of processor, puts the two into one (`scripts/both-macs.mjs`), so that nobody has to know which Mac they have, and tests that one on both kinds of Macs. Only the two halves need a Mac with a processor of Apple's, of which there are often none left. The rest happens on Intel Macs, and the films for a trial are made on Linux.
- **Of what was compiled only what the newest build used is kept** (`.github/only-used.sh`), because GitHub keeps ten gigabytes for all three builds together. How much a build could use again stands in `compiled.txt` on the branch `results`. The compile cache must have more room than one build needs. Until 0.14.0 it had less on Macs, and then each build throws away at its end what the next one asks for first. Now 98 of 100 come from there, as long as nothing changes that every file sees (`mozilla-config.h`: the version of the engine stands in it, our own does not).
- **Both halves for Macs have to be the same in everything that is not compiled**, or they do not become one program. So both come out of the same commit. A patch that changes a text file of one half means that both are made anew.
- The package for Debian is installed on five systems on which nothing was before, opens a page there, and is removed again (`.github/clean.sh`).
- Five Macs at once are lent, no more, and when none is free for a quarter of an hour the run is given up. They have no graphics card, so everything is drawn by the processor and slow. That is why they only run the tests that can end differently there (`quick.yml`), with four times as much time for each, and with waits three times as long (`PATIENCE`, `tests/lib/marionette.mjs`). The tests run on macOS 15: on 26 those Macs are so slow that hardly anything ends.
- Mozilla's tools do not work with the newest Python, which those Macs have. Then compilers are not fetched, and the build stops with "Cannot find ccache". The workflows choose an older one.
- Apple's files for programmers (the SDK) stay on GitHub's Macs. Nobody may upload them anywhere.
- On a Mac the engine needs macOS 10.15 (Intel) or 11 (Apple Silicon). Older ones cannot open it.

A Linux of one's own works as Windows does: `node scripts/fetch-engine.mjs`, `node scripts/build.mjs quick`. The tests need `xvfb`, `openbox`, `libavcodec` and a sound card, for which `pulseaudio` is enough (`.github/prepare.sh` installs all of it). Without a sound card every film with sound stands still.

### Tests

- Windows of a test open on a screen in memory (Xvfb) on Linux, and on the real screen of a Mac. So no test runs on a Mac on which somebody works. All browsers of one test file share that screen, and only one of them can be in front: whichever opens takes the keyboard from the others, and whatever closes then has closed for that reason.
- What GNOME does with the clipboard and with the time since the last touch can be seen without a screen: `mutter --headless --wayland --virtual-monitor 1400x900 -- <program>`, with `MOZ_ENABLE_WAYLAND=1` for the browser.
- On Linux and on a Mac a test tells the program where its folders are (`MOZ_APP_DATA`, `tests/lib/own-folder.mjs`).
- On a Mac nothing that a test has opened may stay: whatever lies in front takes the keyboard from all tests after it. A browser that opens itself again there belongs to the system and not to the test (`tests/lib/people.mjs`).
- `browser.hands` brings a window to the front only when it was not put away. There a call for the keyboard brings a minimised one back.

## What people get

| | Made by | Contents |
|---|---|---|
| Mac | `scripts/mac.mjs` | a disk image with the program, sealed. Apple does not know that seal, so a Mac refuses to open it for the first time. What to press then stands in the README, and was pressed on macOS 15 and 26 |
| Debian, Ubuntu, Mint | `scripts/linux.mjs` | a `.deb`. It also tells Ubuntu that this program may build walls around web pages, which Ubuntu refuses to programs that it does not know |
| Every other Linux | `scripts/linux.mjs` | a `.tar.xz` with one folder |

`node scripts/release.mjs` takes these files from GitHub and gives them out together with those for Windows, or into the same version later on ([building.md](building.md#giving-out-a-new-version)), and only when they were made out of the same commit and have passed their tests. There the version leaves their names, so that a page can always lead to the newest (`colur-mac.dmg`).

- **Updates.** Each system has a channel of its own (`scripts/lib/systems.mjs`, `configs/mozconfig.*`), so none takes a file that was made for another; all Macs share one. The key that signs them never leaves the computer of the owner. So an update is made where the program is packed (`make-update.mjs --unsigned`), lies beside it, and gets its signature from `release.mjs`. `.github/update.mjs` tries the whole way on each system with a key that it makes up. A program that was installed as a `.deb` lies where only the system may write, so it can only say that there is a new version.
- **The window of the disk image** shows what to do: our sky, and an arrow from the program to the folder of programs. The picture is drawn when it is packed (`scripts/lib/image-window.mjs`). Where everything stands the Finder has written down once (`setup/mac/window.DS_Store`), and `setup/mac/window.sh` lets it do so again on a Mac. Seen on macOS 15 and 26, in the light and in the dark.
- **Whoever opens it right out of the disk image** is asked whether it should be installed (`patches/mac.patch`). Mozilla keeps that question for its own builds. Without it the browser runs from a place that nobody can write to, never gets a new version, and is gone when the image is.
- **The name for a Mac** (`CFBundleIdentifier`) is made of `distributionId` and `exe` in `brand.json`. A Mac keeps by it what somebody has allowed. Whoever changes it makes another program out of this one.
- **Whoever moves the program** still has everything (`patches/moved.patch`). Firefox takes every place for a browser of its own, because several kinds of it can be there, and begins with nothing in a new one. Here a new place goes on with what was used last in any other (`tests/moved.test.mjs`). On Windows our installer chooses the place, and nothing changes there: whoever wants another folder than before still begins with nothing.
- **What people have on Linux** lies in `~/.config/colur/colur`, and nowhere else. The engine would look for an older place as soon as somebody has a folder called `mozilla` in their home, and then everything would seem to be gone (`patches/identity.patch`).
- **What somebody has allowed** a Mac keeps by the seal of the program (`scripts/mac.mjs`). A seal that names nobody is a new one with each version, and then the Mac asks again about the camera, the microphone and the screen. One of our own is the same in every version, and everything stays allowed (`.github/permissions.mjs` tries both). It changes nothing about the first opening, because Apple does not know it.
  - `scripts/make-seal.mjs` makes it, once. The key lies in `secrets/` on the computer of the owner, and at GitHub as the secret `MAC_SEAL`, because the program is sealed there. Only the one step that does it gets to see the key. The certificate, which everybody may see, lies in `configs/mac-seal.crt`, and a program with another seal is not given out.
  - Whoever gets hold of that key could make a program that a Mac takes for this browser. They could not send it to anybody as a new version: the key for those lies nowhere but on the computer of the owner.
  - **There is none yet.** The owner decides whether it may lie at GitHub. Until then the seal names nobody.
- **Secrets in the keychain of a Mac** (the keys for cards, for clouds and for what comes from Google) are put there and read by a tool of Apple's (`patches/mac-keychain.patch`). A Mac lets only that very program at them which has put them there, and as long as Apple has not signed ours each version is another one. Then it would ask for the password of the keychain, out of nowhere. Our own seal does not change that.

## Old computers

**An old Mac draws with OpenGL, and that is its chance.** Chrome on a Mac only draws with Metal, and its code refuses every NVIDIA card and every card without the second family of Metal. Since version 152 it has nothing to fall back on, so the processor draws everything. This engine still draws with OpenGL (WebRender over Core Animation). People write that it uses the card on an iMac with a GTX 780M and OpenCore Legacy Patcher ([bug 2092355](https://bugzilla.mozilla.org/show_bug.cgi?id=2092355)). We have not seen it ourselves.

- The Intel HD 3000 draws wrongly with OpenGL and can stop the whole Mac. Mozilla took its protection away in version 145. `patches/old-macs.patch` brings it back: the processor draws there.
- **The next long-support engine (175) prefers Metal.** Then old Macs need new work. Support for this one (153) ends in September 2027. The oldest macOS stays the same for now: Mozilla's newest source, version 164 at the end of 2026, is still made for 10.15 with Intel and 11 with a processor of Apple's.

**A weak computer gets less to do, by itself** (`weak-computer.sys.mjs`). Whatever somebody has chosen themselves counts more, and the settings have three steps for films and for calls: automatic, light, all.

| What is found out | What changes |
|---|---|
| The processor draws the windows (`gfxInfo.getFeatures().compositor`, known once the first window is drawn) | no glass, in our windows and in pages that ask |
| An old processor: no AVX2, or two cores | no AV1 in films, neither AV1 nor VP9 in calls, and a shared screen of 720 lines at most |
| A film in VP9 loses one of seven pictures, on such a computer or on any Mac with an Intel processor (`actors/FilmsChild.sys.mjs`) | from then on H.264, and a message with a button that opens the page again |

`patches/films.patch` is needed for that: without a graphics card that decodes, the engine would send VP9 although it is turned off. Old computers cannot be had for tests, so a test says what it runs on (`custom.computer.test`: `strong`, `slow`, `old`). One test asks the real computer (`tests/weak.test.mjs`).

## Sharing the screen

The engine asked the system for as many pictures as it could give, in full size, copied each one, changed its colours, and only then made it smaller. It did so also when nothing had changed. `patches/screen-share.patch` changes that:

- The system hears how many pictures a second are wanted (`SetMaxFrameRate`, which nobody called).
- On a Mac it also makes them smaller itself, 1080 lines at most (`media.webrtc.capture.max-short-side`), and draws the mouse.
- While nothing changes nothing goes out, except one picture a second for whoever comes later (`media.webrtc.capture.skip-unchanged`). For a second after a change it goes on as before, because the first pictures of something new are blurred and get sharper one by one. This helps on every system.

Since macOS 14 a window of the system asks which screen or window somebody wants to share, and it waits until somebody has chosen one (`media.getdisplaymedia.screencapturekit.picker.enabled`). Older ones show our list.

`tests/share.test.mjs` looks at it in a full build. Google Meet keeps shared screens from this engine at about five pictures a second ([bug 1983227](https://bugzilla.mozilla.org/show_bug.cgi?id=1983227)). That is not ours to change.

## Half an hour with somebody's Mac

How much all of this helps on an old Mac can only be measured on one. For that there is a version that begins with a page of its own (`scripts/trial.mjs`, `content/trial/`). Every full build for Macs makes it, one for all of them: `colur-…-trial-mac.dmg`, beside the run on GitHub (`colur-trial-mac`).

1. Bring the disk image over on a USB stick. A Mac asks only about what came to it over the internet, so this way it opens at once. Downloaded on the Mac itself it first has to be allowed: Settings, Privacy and security, "Open anyway".
2. Open the disk image, pull the program into the folder for programs, and open it there.
3. Press "Ask for it", turn on the switch for recording the screen, and let the Mac close and open the program.
4. Plug in a laptop, close the other programs and press "Start". Stay for the first minute: newer Macs ask about the screen once more, and then "Allow" is right. It takes about six minutes and opens itself again two times, or not at all where the processor draws. Should it not come back within two minutes, open it by hand. It goes on where it was, and leaves out what it fell over.
   When it says that it does not see the screen, press "Once more". If it does not see it then either and the Mac has macOS 14 or newer, it opens again by itself and looks in the way before ScreenCaptureKit, because nobody knows whether that shows anything on a Mac without Metal. The file says which way it was.
5. It leaves a file on the desktop, already after the first part. It says which Mac, which card and which macOS, and the numbers. Nothing in it says whose Mac it is.

It never gets a new version. One would come while it measures, and at its next start it would be that one. So nobody should keep it: when this browser is on that Mac already, the trial takes its place, and afterwards the usual one has to be pulled into the folder for programs again. Whatever somebody has stays where it is.

It plays H.264, VP9 and AV1 in two sizes, scrolls a page with and without glass over it, and shares the screen with itself as before our changes and as now. It does the first two in three ways of drawing: as usual, by the processor (`gfx.webrender.software`), and without the layers of the system (`gfx.webrender.compositor`). Where the processor draws already there is only one way, because without those layers the engine falls over on such a Mac (seen on the Macs of GitHub). Whether it does so with a graphics card too nobody has seen yet, so that way comes last, when the file holds all the others. The settings for a way go along with the start (`MOZ_DEFAULT_PREFS`) and stand in no file, so nobody is left with a browser that does not open. It runs in a tab like any website, because films and calls live in processes of their own there.

## What only Windows can do

- The same favourites here and in Chrome (`bridge.sys.mjs` needs the registry), opening Chrome or another browser from here, and sharing with a program of the system.
- Starting together with the computer, and the logos of downloaded programs (`.exe`).
- Whatever needs our program for passwords when the browser is closed: passwords in other programs, keys for ssh and Git, and opening the locked file with a finger. The file itself is the same everywhere, but elsewhere the program lives only as long as the browser ([passwords.md](passwords.md#on-a-mac-and-on-linux)). Passkeys in it work on Linux too; on a Mac nobody has seen that yet.
- Finding the right person after a crash (`patches/people.patch`).

## Keys, lists and the menu

- On Linux the engine has other keys for a few things. `patches/keys.patch` gives it Chrome's: Ctrl 1 to 9 for pages, Ctrl J for downloads, Ctrl E for the search. Ctrl Q alone closes nothing.
- On a Mac the keys are those of Chrome for a Mac: ⌥⌘L for downloads, ⌘Y for the history, ⌥⌘B for all favourites, ⇧⌘H for home, ⌃Return for a whole address. Our own four are ⌃⌥N, ⌃⌥T, ⌃⌥A and ⌃⌥I, because the option key alone writes signs there. `tests/keys.test.mjs` knows both.
- A Mac draws lists by itself and leaves out what we put into them. `firefox-branding.js` turns that off.
- The menu at the top of a Mac's screen is ours (`mac-menu.mjs`). The system takes a few lines out of Firefox's own by their names, so these stay there, hidden.
- A Mac draws the three buttons of a window itself, over everything of ours, in the box that has their look (`mac.css`). They stand in the upper left corner whatever somebody has arranged (`inCorner` in `layout.mjs`), and cannot be taken in the hand. Where nothing stands in that corner they come when the mouse is there. A Linux says itself at which side its windows have them, which ones, and in which order (`gtk-decoration-layout`).
- On the whole screen the bars of a Mac stay beside the page, because many people there have their windows like that all day (`browser.fullscreen.autohide`). Elsewhere they leave, and come over the page with the mouse. The right button on a bar has a line for that on every system.
- Mozilla has a few things turned off only for Macs, and a missing one looks like a mistake of ours. `firefox-branding.js` turns copies of everything on again. To find others, look for `XP_MACOSX` in `browser/app/profile/firefox.js` and `StaticPrefList.yaml` of the engine.
- Whatever looks at Ctrl in a key has to know the command key too (`metaKey`). In words `keysHere` writes the sign of it (`shown-keys.mjs`), and in a test `accelKey` is the right one of the two.
