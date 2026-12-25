# The same favourites here and in Chrome

No program can write into the favourites of Chrome from outside, and Google lets no other browser take part in what Chrome keeps the same on all devices. But an extension may read and change the favourites, and what it changes in the account goes to the phone like everything else. So there is one of ours for Chrome, and it also works in Edge, Brave, Vivaldi and plain Chromium.

```
Chrome                                    this computer                                 this browser
extension (bridge/worker.js)  ⇄  nmhproxy.exe  ⇄  Bridge\<person>\  ⇄  bridge.sys.mjs, bridge-compare.sys.mjs
        ⇅ (Chrome does that)
      phone
```

- **A letter from Chrome** holds all of its favourites. So none is ever missed, whatever was closed meanwhile.
- **A letter from here** holds only what has to change there, each with how it looked when that was written. What somebody has changed there since waits for the next letter.
- **`nmhproxy.exe`** is started by Chrome for each letter, puts it into a folder and ends. The engine has a program of that name for something else; ours takes its place (`overlay/browser/app/nmhproxy`).
- **The folder** is `%APPDATA%\{data folder}\Bridge`, with one more in it for each person here. A letter is deleted as soon as it has been read.
- Chrome finds the program by an entry in the settings of Windows for this person (`NativeMessagingHosts\custom.browser_bridge`). It is written when somebody turns this on, renewed at each start, and goes when the last person here turns it off, or when the browser is removed.

The rules for who has to change what stand at the top of `bridge-compare.sys.mjs`, and `tests/bridge-compare.test.mjs` tries them with thousands of stories at random.

## So that nothing is lost, and nothing stands there twice

- **A number and a seal for each letter**, on both ways. The extension does only the one that comes next, and names the seals of its own last letters in each one. When a number does not fit, or a letter that was heard here is not among those, one of the two has come back from an older copy of its folder. Then nothing counts as deleted, and what looks different becomes as the newer one has it. After each start both sides tell everything once, so this is noticed soon.
- **A letter is done when Chrome has written it down.** It does so two and a half seconds after a change, and when Windows ends it before that, the change is lost. So the extension says only after four seconds that a letter is done. Otherwise it is done once more.
- **What was made there** is known by its number together with the moment in which it was added. Chrome gives a number again when the last one was lost.
- **Before something is made there** the extension looks whether there is one more like it than this browser knew of (`like`). Somebody can have kept the same meanwhile.
- **Whoever has signed in to Chrome later** can still have favourites that are only on this computer. When this browser has the same one, it goes into the account instead of standing there twice. The others stay where they are, and each question before both are put together says how many there are.
- **In the first minute and a half after Chrome was opened, or the computer woke up**, nothing is made there. What came from the phone meanwhile is still on its way, and this browser can have it already, out of the archive from Google.
- **Nobody tells us who is signed in there.** But somebody else has favourites that were added at other moments. This browser compares those in each letter, and ours names a few of them (`signs`), so that the extension can refuse one that is not for whoever is there now.
- **When the engine's file with the favourites is spoiled**, it fills a new one from its last copy, which can be days old. A mark of ours in that file shows it (`custom/bridge`), and then too nothing counts as deleted.
- **What the bridge has made on either side, or found on both**, is also known to the part that brings things in (`noteBridge`). So no older file brings back what was deleted, and taking back a file takes only what came with it. When Chrome's own files are read too, what went there from here still came from here.

- **A letter that cannot be written**, because another program has the file open, is written a little later.

Two cases stay in which something stands there twice, and nothing is lost in either. Somebody deletes in Chrome what was changed here at the same time, and takes that back there much later. Or two computers with one account at Mozilla each bring what is new in Chrome; the window advises against that.

## Trying it by hand

As long as the extension has no page in Chrome's store, the window «Κινητό», «Τα ίδια αγαπημένα και στο Chrome» shows the way:

1. In Chrome, open `chrome://extensions` and turn on developer mode.
2. «Φόρτωση ανεπτυγμένης επέκτασης» / "Load unpacked", and choose the folder that our window shows. The browser has written it there itself.
3. On the page that opens, press yes, and allow what Chrome asks for.
4. Back in this browser it says how many favourites will come and go. A yes there puts them together.

Chrome may remind of extensions in developer mode from time to time. After a new version of this browser the folder is written anew, and Chrome takes the new one when it starts the next time.

## Chrome's store

The owner decides about it. Nothing is sent there by a script. What it needs:

- an account for developers (5 dollars, once, with two-step verification), and the answer whether one is a trader
- the extension without the line `key` in `manifest.json`, as a zip file. The store gives it a number of its own. That goes into `bridgeId` in `brand.json`, and the address of its page into `bridgeStore`. Then our window leads there, and nobody sees anything of developer mode any more
- a page about privacy: favourites stay on the computer, nothing is collected, nothing is sent to anybody
- why it asks for what: `nativeMessaging` to speak with this browser, `bookmarks` for the favourites, `background` so that a change here reaches the phone while no window of Chrome is open, `alarms` to look once a minute, `storage` to remember with whom it speaks

Edge has a store of its own, which does not take extensions that name other browsers. Edge also takes them from Chrome's.

**Before a version for everybody** either the extension is in the store, or `bridgeId` is empty. Then nobody sees anything of it.

## What is not known yet

- Whether Chrome on a phone shows everything as it is here. By its source it does, for favourites in the account. Tried with a Chromium in which nobody was signed in
- Whether an extension may move a favourite from this computer into the account. By Chrome's source it may (`BookmarkModel::Move`), and the favourite keeps its number. If not, it is made there a second time
- How long the review in the store takes
