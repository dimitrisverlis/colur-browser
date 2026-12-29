# New browser (working name: Colur): plan

## Context

There was an older browser of the same name. Only ideas are taken from it.
The goal is a new browser people can really use: stable, easy for older people, in Greek and English, different from the others, and with the windows, glass, updater and bug reports of Workflow Repair.

**We start from zero in a new repo, `colur-browser`.** It is a normal PC program: Windows first, Mac and Linux later (since December 2026 both are built too: [mac-linux.md](mac-linux.md)).

## The big choice: build on Firefox (Gecko)

**Gecko is modern and up to date.** A new Firefox comes out [about every two weeks](https://whattrainisitnow.com/calendar/), and our browser follows it.
We build our own browser from Firefox's source code, as Zen, Waterfox and LibreWolf do, because Mozilla does not offer Gecko as a separate part for desktop programs. We start from the long-support version, **Firefox ESR 153**.

**So it is a Firefox fork, but more than a skin.** Firefox gives the engine and the basics. Ours are the look, the glass windows, the setup guide, Easy mode, the update card, and the crash and bug reports that go to our own server.

| What we gain | What it costs |
|---|---|
| Firefox extensions from Mozilla's add-on site, including the full uBlock Origin | **We must keep following Firefox:** a new build about every two weeks (explained below) |
| One code base for Windows, Mac and Linux | **Netflix, Disney+ and similar open in Edge at first,** until Google approves our browser (explained below). Normal YouTube videos play |
| Already there: tabs, history, bookmarks, passwords, PDF, private windows, tab restore, reading view with read aloud, page translation, import from Chrome and Edge, installer, updater, crash reporter | Phishing protection needs a Google key, free only for [non-commercial use](https://developers.google.com/safe-browsing/terms) |
| The interface already exists in Greek; we translate only our own parts | Firefox files we change must be public (MPL licence), and "Firefox" cannot be in our name |

WebView2 is out: it runs only on Windows and cannot load Firefox extensions.

### How it stays up to date

1. Mozilla publishes a new Firefox with security fixes.
2. Our scripts download it and add our changes, build it and pack it. The tests are started by hand (`docs/firefox-updates.md`).
3. Somebody releases it, and everyone's browser updates itself.

If nobody does step 3 for months, the browser still works but is no longer safe. This is the one long-term promise the project needs.

### Netflix and other paid video

Netflix locks its videos. On most browsers the lock is Widevine, which belongs to Google, and Google decides which browsers may open it. Firefox is approved. That approval does not pass on to other browsers built from its code, so each one has to apply. Building on Chromium would not avoid this.

- **From the first version:** when a page needs it, a button «Άνοιγμα στον Edge» opens the film there.
- **We apply early.** [Google's page](https://developers.google.com/widevine/access) asks for a company e-mail address and a signed agreement, and mentions no fee. [Zen is still waiting](https://docs.zen-browser.app/faq), so it can take long.
- **Phase 0 also tests PlayReady,** Microsoft's own lock, which [Firefox's code already includes](https://bugzilla.mozilla.org/show_bug.cgi?id=1806566). It may open some services without Google; nobody has confirmed that yet.

## What makes it different

- **Glass windows.** Downloads, History, Bookmarks, Report a problem and What's new open as Workflow Repair windows over the page: title bar, drag, resize, minimise to a small strip at the bottom, blue edge when active.
- **Flat, like Workflow Repair:** thin lines instead of shadows, and a blue line around the window in use. The buttons are pictures only. Their names beside them can be switched on and are on in Easy mode.
- **A real setup guide**, one question per screen.
- **Easy mode** for older people, with a "Leave this page" button against scam pages.
- **Real transparency.** The frame uses Windows 11's own glass, which Firefox already supports. Weak PCs, or people who turn transparency off, get solid colours.

```
| Gmail x | YouTube x | +                                     _  []  X |
|  <-      ->      Home    [ address or search            ]   Downloads |
| Πίσω   Εμπρός   Αρχική                                       Λήψεις   |
|-----------------------------------------------------------------------|
|   page        +-- Λήψεις ------------------ _ [] X +                  |
|               |  invoice.pdf          Άνοιγμα      |                  |
|               |  photo.jpg            Άνοιγμα      |  glass window    |
|               +------------------------------------+                  |
```

## Setup guide

1. Language and text size, changing as you choose
2. Normal or Easy mode, with a picture of each
3. Bring bookmarks from Chrome, Edge or Firefox
4. Home page and search engine
5. Block ads and pop-ups (installs uBlock Origin)
6. Desktop shortcut and default browser
7. **Crash reports: already on, with a clear switch to turn them off**
8. Ready, with a few short tips

There is no limit for open pages, because unused ones go to sleep.

## Crash logs, bug reports and updates

- **Crash logs go to our own server, on by default.** Nothing is sent before step 7 has been answered; it can also be changed later in Settings. Sent: the technical trace, browser version, Windows version and graphics card. Never sent automatically: web addresses, page text, passwords, or the memory file.
- **Report a problem** looks like the Workflow Repair window: title, «Τι συνέβη;», category, screenshot with preview. The page address goes only if ticked. **It never records what somebody did before.** After a crash the window offers itself.
- **Our side:** a small private page on our own server. The same crashes are grouped, marked "fixed in version X", and reopened if they come back. No IP addresses are stored; reports are deleted after 90 days.
- **Updates** use the Workflow Repair card: downloads by itself with a bar, then «Ενημέρωση τώρα» or «Αργότερα», then what's new. It comes at once, whatever somebody is doing (wish of the owner, 2026-12-29: whoever never closes anything would otherwise never see it). It takes the keyboard from nobody, and nothing closes before somebody presses. Tabs come back afterwards.
- Update files are signed with our own certificate, and the browser refuses anything else.

## Easy mode

Bigger buttons and text, high contrast option, large home tiles, and big buttons for Read aloud, Translate, Help and **«Έξοδος από τη σελίδα»** (leaves full screen, stops the sound, closes the page, goes home). Notification requests are blocked. All texts use polite, plain Greek.

## How it is built

Our repo holds only our own files and small patches. Firefox's source is downloaded beside them and never committed. Our look stays in its own files, because Firefox's new "Nova" design will arrive with the next long-support version.

```
brand.json                     name, icon, colours, addresses (rename in one place)
engine.lock                    exact Firefox version we build on
patches/                       small changes to Firefox files
overlay/browser/branding/      our name and icons
overlay/browser/components/custom/   the whole interface: window, glass windows, guide, home, Easy mode
configs/                       build settings
scripts/                       fetch, patch, build, package, sign
server/                        crash and report receiver
tests/   docs/STATUS.md   docs/firefox-updates.md   CLAUDE.md
```

Firefox places we touch: crash server address (`--with-crashreporter-url`), the crash client (`toolkit/crashreporter/client`, to send the trace without the memory file), update certificates (`toolkit/mozapps/update/updater/release_*.der`), glass (`widget.windows.mica*`).

### Taken over from Workflow Repair

Its colours, lines and motion, its windows, its card for a new version, and its window for reporting a problem.

### Ground rules

- **No TWBP or Colur code, icons or music.** TWBP is GPL v3. We reuse ideas only.
- Mozilla's data collection, sponsored content and experiments are switched off.
- No Windows-only code outside packaging and glass, so Mac and Linux stay possible.
- `docs/STATUS.md` lists only what was really tested.
- Nothing is published or put on a server without the owner's yes.

## Phases

| Phase | Build | Done when |
|---|---|---|
| **0. Proof** | Install Mozilla's build tools, build ESR 153 under our name | Tested, with results written down: Google sign-in, a Greek bank, gov.gr, YouTube, Netflix, five popular extensions, Greek read aloud, translation into Greek, a glass window over a live page, a crash report reaching a test receiver on the same computer, our signed update accepted and a wrongly signed one refused. **Then the owner decides whether to go on** |
| **1. Our browser** | Name, icon, look, words under buttons, glass windows, one-command build, automated tests | It works as a daily browser |
| **2. Setup guide and home** | The eight steps, home page, both languages | Pictures of every screen have been looked at |
| **3. Easy mode** | Everything in its section, plus help | An older person opens a site, searches, goes back, uses read aloud and closes, without help |
| **4. Server side** | Crash logs, bug reports, updates, installer, phishing protection | Install, crash, report, update and uninstall all work on a clean Windows |
| **5. Release** | Beta, final name, download page | First public Windows version |
| **Later** | Mac, then Linux, then Microsoft Store | |

## Verification

- Firefox's automation (Marionette) drives the real browser: tabs, windows, setup guide, extension install, a crash on purpose, an update. Screenshots in light/dark, Greek/English, Normal/Easy.
- Receiver tests: refuses junk and oversized data, stores no IP address, receives nothing when reports are off.
- By hand before each release: the real-site list from Phase 0, and install, update, uninstall on a clean Windows.

## Risks

- **Two-week updates** are the real long-term work. Scripts do the fetching, patching and building; someone must still test, check and release.
- **Google sign-in** should work as in Firefox, but Google wants browsers to [identify themselves honestly](https://developers.googleblog.com/en/guidance-to-developers-affected-by-our-effort-to-block-less-secure-browsers-and-applications/), so it is tested in Phase 0.
- **Our own update certificate** is not documented by Mozilla for other browsers, so it is also proven in Phase 0.
- **Crash logs on by default:** EU privacy rules are strict about switches that start on. Have the text checked before the public release.
- **"Windows protected your PC"** will appear on early downloads. Free signing may be possible if the whole project is open source.

## Still needed

- Phase 0: at least 40 GB free on the disk, and somebody with an account at Google and at a Greek bank who tries signing in.
- After phase 0: an application to Google for paid video, from a company e-mail address.
- Before phase 4: a domain, and a Google key for phishing protection.
- Before phase 5: the final name, and whether everything is open source.

## Not in version 1

Mac and Linux builds, phones, our own sync, our own extension store, importing old Colur data, and Netflix inside the browser unless Google approves in time.
