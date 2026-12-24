# Extensions from the Chrome Web Store

People can add extensions that were made for Chrome, with a button on their page in Google's store. Not all of them do everything here. Where the maker also has a version for Firefox, that one is offered first: it is made for this engine.

## Rules

- **The package stays byte for byte as it came.** The terms of the store (3.7) and many licences forbid to change it, and only so its signatures can be checked again every day. What the engine does not understand is translated in memory. What it lacks comes from us.
- **Only our own button brings one in,** or a new version of one that is here. Signatures never grow old, so a website could offer a version that the store has taken back. Links, files and other programs are refused (`admit` in `webstore-package.sys.mjs`).
- **Nothing is fetched from the store by a script,** also not for tests: its terms (3.3) forbid that. The tests sign small packages of their own (`tests/lib/crx.mjs`) and have a small store on this computer. No server of ours may ask the store, keep packages or hand them out.
- **We do not say that we are Chrome,** neither to websites nor to Google. Their names appear only in plain words that say where something comes from. No picture of theirs, no name of ours with "Chrome" in it.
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
| `webstore-parent.js`, `.json`, `webstore-schema.json` | the part of that which needs the main process |
| `webstore-websites.sys.mjs`, `actors/WebsitesChild.sys.mjs` | websites that an extension names may talk to it (`externally_connectable`) |
| `webstore-programs.sys.mjs` | programs on the computer that only told Chrome where they are |
| `webstore-addresses.sys.mjs` | the word `chrome-extension://` in its styles and pictures |
| `webstore-care.sys.mjs` | one that the store calls bad is turned off, and the person hears why |
| `old-extensions.sys.mjs`, `moving-extensions.mjs` | those that somebody had in Chrome, each with a button of its own. Neither store hears of them before it is pressed |

The background script is written as a worker. Here it runs in a page that nobody sees, which has `window` and `document`; a few extensions do not get along with that.

Once a day the engine asks the store for new versions. It sends only the names, no cookies, no version, no name of the browser. The same answer says which ones are bad. Whoever turns new versions off is not told either.

## What does not work

- Control of pages (`chrome.debugger`): Claude and ChatGPT open, but cannot use a page.
- The sound or picture of a page (`tabCapture`, `desktopCapture`): recorders, volume boosters.
- VPNs. They never get the permission, so nobody believes to be protected.
- Signing in with the Google account that Chrome itself has (`identity.getAuthToken`), messages through Google (`gcm`).
- Lists with more than 30,000 rules: AdBlock, Adblock Plus and AdGuard for Chrome stop next to nothing. The engine tries every rule for every request, so a higher limit would make pages slow. Their versions for Firefox work.

## With a new Firefox

- `tests/webstore*.test.mjs` and `tests/moving-extensions.test.mjs` need the quick build and say what has changed.
- Raise `CHROME` in `webstore-package.sys.mjs` to a version of Chrome that is out. The store offers nothing that needs a newer one than we name, and says nothing about it.
- Look whether Mozilla has brought some of this itself: background workers (bug 1573659), messages from websites (1319168), pages in a sandbox (1685123, in Firefox 154). Then ours can go.
- Look through the list of twins now and then: `https://services.addons.mozilla.org/api/v5/addons/browser-mappings/?browser=chrome` has Mozilla's own pairs.
