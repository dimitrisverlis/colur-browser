# Extensions from the Chrome Web Store

People can add extensions that were made for Chrome, with a button on their page in Google's store. Not all of them do everything here. Where the maker also has a version for Firefox, that one is offered first: it is made for this engine.

## Rules

- **The package stays byte for byte as it came.** The terms of the store (3.7) and many licences forbid to change it, and only so its signatures can be checked again every day. What the engine does not understand is translated in memory. What it lacks comes from us.
- **Only our own button brings one in,** or a new version of one that is here. Signatures never grow old, so a website could offer a version that the store has taken back. Links, files and other programs are refused (`admit` in `webstore-package.sys.mjs`).
- **Nothing is fetched from the store by a script,** also not for tests: its terms (3.3) forbid that. The tests sign small packages of their own (`tests/lib/crx.mjs`) and have a small store on this computer. No server of ours may ask the store, keep packages or hand them out.
- **We do not say that we are Chrome,** neither to websites nor to Google. Their names appear only in plain words that say where something comes from. No picture of theirs, no name of ours with "Chrome" in it. The address `chrome-extension://<32 letters>` is no exception: it names one extension by the key of its maker, and never the browser. Only two hear it: a website that names this extension itself and stands in its panel, and servers that the extension may reach anyway.
- **Nothing says more than is true.** What an extension wants to do and cannot do here stands in the question before it comes in, and in the list behind the puzzle button.
- The terms call these extensions products "for use in connection with Google Chrome" (1.2). Edge, Brave, Opera and others offer them all the same, and Google can close the way at any time (2.1). A lawyer should read this before the first public release.

## How it works

Everything is in `overlay/browser/components/custom/content/`, except for a few lines in the engine (`patches/webstore*.patch`).

| File | What |
|---|---|
| `actors/Webstore*.sys.mjs`, `webstore-page.mjs` | the button on the page of the store, and what follows a press |
| `webstore.sys.mjs` | fetches a package and hands it to the engine; knows what an extension will miss here |
| `webstore-twins.sys.mjs` | 81 extensions that their makers offer for Firefox too |
| `webstore-package.sys.mjs` | the proof: signed by its maker, whose key gives it its name, and by the store. Its id is `<32 letters>@webstore.invalid`. Also new versions and the marks of the store |
| `webstore-manifest.sys.mjs` | the manifest in the words of the engine |
| `webstore-scripts.sys.mjs`, `webstore-bridge.js` | give its pages and scripts what Chrome has and the engine has not, before any script of its own runs |
| `webstore-beside.js` | the same for what is different in a web page itself, for its scripts there |
| `webstore-parent.js`, `.json`, `webstore-schema.json` | the part of that which needs the main process |
| `webstore-panels.sys.mjs` | the panel at the side, for one tab or for a window. Its page goes on behind other tabs, and goes along to another window. The sidebar of an ordinary extension keeps its page too while such a panel stands in front of it |
| `webstore-tabs.sys.mjs` | what an extension sees of a tab that is on its way: where it goes, that it is loading, and that a load begins once and has arrived only after the debugger has said so |
| `webstore-signin.sys.mjs` | signing in without a window, for whoever is signed in already. Nothing comes up from that page: no question for a password, no file, no other program |
| `webstore-origins.sys.mjs`, `patches/webstore-origins.patch` | the address that an extension has in Chrome, for a website in its panel that names it, and for servers that it may reach |
| `driving/`, `driven.mjs`, `actors/Driven*.sys.mjs` | using a page in the place of the person ([driving.md](driving.md)) |
| `webstore-websites.sys.mjs`, `actors/WebsitesChild.sys.mjs` | websites that an extension names may talk to it (`externally_connectable`) |
| `webstore-programs.sys.mjs` | programs on the computer that only told Chrome where they are |
| `webstore-addresses.sys.mjs` | the word `chrome-extension://` in its styles and pictures |
| `webstore-care.sys.mjs` | one that the store calls bad is turned off, and the person hears why |
| `old-extensions.sys.mjs`, `several-extensions.sys.mjs`, `moving-extensions.mjs` | those that somebody had in another browser: chosen from a list, fetched, and then one question for all of them. Neither store hears of them before that press |
| `extension-things.sys.mjs` | the settings that a few well-known ones had there, by the names that stand in this file |

The background script is written as a worker. Here it runs in a page that nobody sees. Many extensions look for the names `window` and `document` to find out where they are, so this page gives both away before their first script runs (`webstore-worker.js`). No page can do that by itself: our own build of the engine allows it to this one script (`patches/webstore-worker.patch`). In the quick build both are still there.

Once a day the engine asks the store for new versions. It sends only the names, no cookies, no version, no name of the browser. The same answer says which ones are bad. Whoever turns new versions off is not told either.

## What does not work

- Using a page (`chrome.debugger`) works, with the differences that stand in [driving.md](driving.md). Nobody has signed in to Claude or ChatGPT here yet.
- The sound or picture of a page (`tabCapture`, `desktopCapture`): recorders, volume boosters.
- VPNs. They never get the permission, so nobody believes to be protected.
- Signing in with the Google account that Chrome itself has (`identity.getAuthToken`), messages through Google (`gcm`).
- Lists with more than 30,000 rules: AdBlock, Adblock Plus and AdGuard for Chrome stop next to nothing. The engine tries every rule for every request, so a higher limit would make pages slow. Their versions for Firefox work.

## With a new Firefox

- `tests/webstore*.test.mjs` and `tests/moving-extensions.test.mjs` need the quick build and say what has changed.
- Raise `CHROME` in `webstore-package.sys.mjs` to a version of Chrome that is out. The store offers nothing that needs a newer one than we name, and says nothing about it.
- Look whether Mozilla has brought some of this itself: background workers (bug 1573659), messages from websites (1319168), pages in a sandbox (1685123, in Firefox 154). Then ours can go.
- `webstore-panels.sys.mjs` leans on `SidebarController` (`hide`, `removeExtension`, `_loadSidebarExtension`, `_browser`, `showInitially`, `promiseInitialized`), on `getBrowser` and `loadPanel` in `webext-panels.js`, and on `swapDocShells`; `webstore-tabs.sys.mjs` on `mostRecentLoadingSessionHistoryEntry` and `WebNavigationManager` (`fire`, `onStateChange`, `listeners`); `webstore-signin.sys.mjs` on `HiddenBrowserManager` and `nsContentDispatchChooser.handleURI`. `tests/webstore-chain.test.mjs` says whether they still fit.
- What three patches do (`webstore-origins`, `webstore-worker`, `driving`) shows only in a full version: `tests/webstore-compiled.test.mjs`. It needs one that believes the store of the tests. After `node scripts/build.mjs release` take `AppConstants.MOZ_REQUIRE_SIGNING ? '' :` out of `forTests` in `engine/browser/components/custom/content/webstore-package.sys.mjs`, and run it with `BUILD=quick` and `PROGRAM=` the program in `obj-release/dist/bin`. All other tests about extensions can run in this way too. `scripts/package.mjs` finds such a change, puts the file back, and packs only after the next build.
- Look through the list of twins now and then: `https://services.addons.mozilla.org/api/v5/addons/browser-mappings/?browser=chrome` has Mozilla's own pairs.
