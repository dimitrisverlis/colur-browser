# Extensions that use a page in the place of the person

Some extensions of the Chrome Web Store, such as Claude and ChatGPT, look at a page, press and type in it. In Chrome they do that with `chrome.debugger`, which hands them the protocol of Chrome's developer tools. This engine has no such protocol (Mozilla took its own small one out in version 141). So every command is translated here into what the engine can do. `docs/design.md` says how it looks, `docs/webstore.md` how such extensions come in at all.

## Rules

- **Everything happens in the page's own process, and nothing in the window of the browser.** A press that goes through the window would also press our own questions («Allow»), and a key could close a page. So no code here sends an event to the window, ever.
- **The person keeps the mouse, the keyboard, the clipboard and the page in front.** An extension can work in a page behind them. Two things are as in Chrome. A page comes to the front when the extension asks for that (`Page.bringToFront`). And a button of a page that copies by itself writes into the real clipboard, also when the extension has pressed it. The keys for copying and pasting have a clipboard of the extension's own. Of the editing commands that can come with a key only those that Chrome knows go to the engine: it has more, and some of them use the clipboard of the person.
- **The process of a page may only name frames that lie in its own documents.** One that has been taken over cannot send a press or a text into another website.
- **An extension never gets more rights than the page has.** Scripts run with those of the page, or in a world of their own beside it that the page cannot reach. In a page of the browser itself nothing of ours is there at all (`remoteTypes` in `driving/session.sys.mjs`).
- **It is asked before every command whether the page is open to the extension** (`driving/closed.sys.mjs`), by whose page it is and not only by its address. Closed are the pages of the browser, of other extensions, of the stores, warnings about certificates, files of the computer, and the pages on which the browser gets passwords or keys. When a page goes to such a place the extension loses it. A page that the browser has opened for passwords or keys stays closed also when it sleeps, in every copy of its tab, and when it comes back after it was closed.
- **Everybody sees it, and one press ends it** (`driving/drivers.sys.mjs`, `driven.mjs`). After a stop, and after a no to its question, the extension waits until the person has turned to it: with its button, its keys, or a press in a page of it. Such a page counts only when it was in front at the stop, or when the person has brought it there. In another window that was open then only the mouse counts. In the panel at the side the mouse always counts, and keys unless the extension has opened the panel by itself. Keys with Ctrl, Alt or Meta never count.
- **The browser fills in nothing** on a page that is used, nor in a window that it has opened or that has opened it: no passwords, no cards, no suggestions. What was filled in before is taken out when an extension takes the page, unless the person has done something there. This also holds after the extension has let go, for as long as a document lives in which it has been: it can have left a script there. It holds for all tabs that such a script can reach, and the list of saved passwords does not open there either. The next page is filled in as usual.
- **What an extension presses is no press of the person** for the extension itself. It cannot say yes to its own question for more rights.
- **Whatever we cannot do we refuse, in Chrome's words.** Extensions compare these words, so they are kept letter for letter. Nothing answers "done" that was not done, because extensions rely on it: they let a password go out only when they believe that the request is held. These are only answered, because nothing here could be different: `Audits.enable`, `Console.*`, `Log.*`, `Inspector.enable`, `Runtime.runIfWaitingForDebugger`, `Emulation.canEmulate`, `Emulation.setIdleOverride`, `Target.setAutoAttach`. A press while the page shows a message is answered and forgotten, as in Chrome.

## How it is built

`webstore-bridge.js` gives the extension the five functions, `webstore-parent.js` hands them to the main process. Everything else lies in `overlay/browser/components/custom/content/driving/`.

| File | What |
|---|---|
| `gate.sys.mjs` | one for each extension: takes and leaves pages, says no, lists the pages, ends it |
| `closed.sys.mjs` | which pages stay closed |
| `drivers.sys.mjs` | who uses what now, for the sign in every window, and the stop |
| `session.sys.mjs` | one extension at one tab: which part knows which command, and in which order they begin |
| `ids.sys.mjs`, `errors.sys.mjs`, `failures.sys.mjs` | names for frames and loads, and Chrome's words for what goes wrong |
| `frames.sys.mjs`, `pages.sys.mjs`, `messages.sys.mjs`, `files.sys.mjs`, `awake.sys.mjs` | the page: where it goes, its frames, its messages (alert), downloads and choosing files, and that a page behind others goes on |
| `pictures.sys.mjs`, `paper.sys.mjs`, `device.sys.mjs` | pictures and PDF of a page; another size, language, time or place for it |
| `hands.sys.mjs`, `hands-checks.sys.mjs`, `beside-person.sys.mjs` | mouse, keys, touch; what may be given to these commands; what a page may not do to the person because of such a press |
| `scripts.sys.mjs`, `document.sys.mjs` | scripts and what the console says; the tree of the page |
| `network.sys.mjs`, `requests.sys.mjs`, `holding.sys.mjs`, `bytes.sys.mjs`, `sockets.sys.mjs`, `cookies.sys.mjs` | requests: listening, holding, changing; bytes and texts; web sockets; cookies |
| `in-page/` | the halves of these parts that live in a document. `actors/DrivenChild.sys.mjs` hands them what comes |
| `in-page/page`, `focus`, `device` | the life, files and measures of a document; that it believes to have the keyboard; where the computer is |
| `in-page/hands`, `keyboard`, `places` | makes the events of mouse, fingers and keys; where something is in a page |
| `in-page/scripts`, `values`, `console-mode`, `console` | runs scripts in their worlds; says what a value is; await at the top and names declared twice; what the console says |
| `in-page/document`, `tree`, `snapshot`, `looks` | nodes and their places; the tree for screen readers; everything at once; styles such as `:focus` that are held |

A command is a method with its name, for example `'Page.navigate'({ url })`. It stands in the part that `PARTS` in `session.sys.mjs` names for it. One that the browser can do without the page also stands in `AT_ONCE` there. What has to happen in the page is a method of the half in `in-page/`, called with `session.ask(context, 'part.method', data)`.

Commands begin in the order in which they came. Those that go to the page wait while it is on its way to another one, while a message is open, and until every press before them has been handled. Whoever waits ten seconds for a message of the page is refused and hears why. Chrome would let it wait for ever. Pictures and presses do not wait for the next page. They go to the one that is still there, as in Chrome.

A page can speak much faster than the browser hears. So only a limited number of its calls and console lines is on its way at once, and the others wait in the process of the page (`in-page/scripts.sys.mjs`). When more than a thousand lines of the console wait, the oldest are dropped. Calls are never dropped.

In a world of its own the selection of the document stands in the field that has the keyboard, as in Chrome (`webstore-beside.js`). ChatGPT looks at that before it types over a number.

## What is different from Chrome

- **One extension at a time** can use a page. Chrome lets several do it.
- **All frames belong to the one session of the tab,** also those of other websites. Chrome gives those a session of their own, and only to whoever asks for it (`Target.setAutoAttach`). None of the extensions that we know needs that. What frames of other websites write into the console is not told, as in Chrome.
- **A frame of another extension in a page,** such as the small window of a password manager, does not end the session as in Chrome. It is left out, with everything that stands in it: nobody hears of it, no script runs and no press lands there. On pictures one plain colour lies over its place, and on a PDF the place is empty. When that cannot be made sure, there is no PDF ('Printing failed'). Websites cannot use `-moz-element()` in their styles, because with it a page could draw such a frame a second time beside its cover (`patches/driving.patch`, so not in the quick build).
- **A page that came out of a sent form** (method=post) is not loaded again. `Page.reload` refuses at once, because the form would be sent once more. Chrome sends it again without asking.
- **When the person leaves a page** that asks whether they really want to (beforeunload), they see the question at once, and the extension can only answer that they may leave.
- **A message that was open before** the extension came is told as soon as `Page` is on, and can be answered.
- **Writing over the last line** of an editor whose lines are divided by `<br>` can join it to the line above. The editor of the engine does that.
- **Going back** loads the page anew.
- **What a page opens** stays behind when the person is elsewhere.
- **While an extension presses something,** lists, calendars and colours do not open, and no page can take the mouse or read the clipboard. A press of the person brings that back.
- **Files:** an extension can keep the window for choosing files closed, but it can never give a page a file.
- **Numbers of nodes:** `nodeId` and `backendNodeId` are the same. Changes in the tree are not told, only that a new document is there.
- **Pictures** show what lies outside of the view too. `Page.startScreencast` sends at most ten a second, and only when something is different.
- **Another device:** one language counts for everything. A slower processor and vision deficiencies are refused.
- **A web socket that a worker opens** is not told at all, because the engine tells what goes through a socket only for those of a window.
- **An endless script** in a frame of another website cannot be ended. The extension gets its answer, but that process stands still until the script ends. In the quick build this is so for a world of its own too (`patches/driving.patch`).
- **A website can find out that an extension uses its page,** if it looks for it. As long as a page believes that it has the keyboard, its functions `hasFocus`, `focus` and `blur` are ours. They look like those of the engine, but whoever has kept the real ones sees that they are others. And the mouse of an extension has the number 1, as every mouse in Chrome, while that of the person has 0 here. Neither can be hidden without a change in the engine.
- **Cookies:** Chrome gives those of all websites. Here an extension only gets those of the websites in the tab that it uses.
- **Pages of the engine** in the place of a website, such as the reader for PDFs or a page that did not arrive, can be looked at and left, but nothing can be pressed there.

## Trying it, and after a new Firefox

`tests/driving*.test.mjs` use a small extension of our own (`tests/lib/driver`), and compare with what a real Chromium answered. Those answers were written down from Chromium 147 in December 2026. The scripts that asked it are not in this repository. After a new Firefox run them all.

What each file leans on. Look at these first when a test fails. How Mozilla itself does the same things now stands in `remote/webdriver-bidi/`.

| File | What it leans on |
|---|---|
| `session`, `actors/DrivenChild` | window actors with `remoteTypes`; `sharedData`; that an `unload` listener keeps a page out of the memory; `didDestroy`; `:autofill`, `setUserInput`, `clearUserGestureActivation` |
| `gate` | `tabTracker` and `windowTracker` of the engine's functions for extensions; `tab.linkedPanel`, `undiscardable`, `nodefaultsrc`; the events `background-script-idle-waituntil`, `background-script-started`, `extension-process-crash` |
| `closed` | names of `about:` pages (`neterror`, `certerror`, `httpsonlyerror`, `blocked`, `restricted`, `tabcrashed`); `resource://pdf.js`; `SessionStore.setCustomTabValue`, `gBrowser.duplicateTab`; `isRestrictedURI`, `quarantinedFromURI`, `checkGuarded` |
| `drivers` | replaces `AutoCompleteParent.receiveMessage` (`AutoComplete:StartSearch`) and `LoginManagerParent.sendLoginDataToChild`, for as long as the program runs; `BrowsingContext.group`; the notice `window-global-created`; `documentChannel` |
| `driven.mjs`, `questions.mjs` | `triggeringPrincipal` in the history of a tab; that `currentTarget` of an event is empty once everybody has heard it; `persistence` of `PopupNotifications` |
| `frames` | the order of `nsIWebProgressListener`; the kinds of loads (`nsDocShellLoadTypes.h`); `mostRecentLoadingSessionHistoryEntry`; `isUncommittedInitialDocument` |
| `pages` | `WebNavigationManager` (`onCreatedNavigationTarget`); `schemelessInput`; `sessionHistory.reload` |
| `messages` | replaces `PromptParent.openPromptWithTabDialogBox`; `getTabDialogBox`, `Dialog.ui`, `Dialog.args`, `owningBrowsingContext`, `dialogclosing`, `window.event` while a tab closes, `_remoteId`, `_pendingPermitUnload`, `DOMWillOpenModalDialog` |
| `files`, `in-page/page` | puts a factory of ours under `@mozilla.org/filepicker;1`; the notice `file-input-picker-opening` |
| `awake` | `_printPreviewBrowsers`, `activateBrowserForPrintPreview`, `shouldActivateDocShell` (`AsyncTabSwitcher.sys.mjs`); `forceAppWindowActive`; `priorityHint` |
| `in-page/focus`, `looks` | that the engine writes down the focus in a page behind others and tells nobody; `getFocusedElementForWindow`; `windowRoot`; `InspectorUtils.addPseudoClassLock`; `inFrameSwap` of the event `pagehide` |
| `pictures` | `drawSnapshot` and how it rounds; the attribute `transparent` of `<browser>` |
| `paper` | `BrowsingContext.print`; `nsIPrintSettings` and its signs `&D`, `&P`, `&T`, `&U`, `&L`; `beforeprint` and `afterprint` right around the copy that is printed, and that this copy takes over style sheets of the browser (`AutoPrintEventDispatcher`, `Document::CreateStaticClone`) |
| `device`, `in-page/device` | the fields of the engine's own view for phones: `inRDMPane`, `customUserAgent`, `languageOverride`, `timezoneOverride`, `overrideDPPX`, `enterResponsiveMode`, `setOrientationOverride`, `setScreenAreaOverride`, `setRDMPaneMaxTouchPoints`; `EndSwapDocShells`; `setGeolocationServiceOverride` |
| `beside-person`, `hands` | replaces `canOpenModalPicker`, `ClipboardContextMenu.confirmUserPaste`, `PointerLockParent.receiveMessage`, `ClickHandlerParent.receiveMessage`, `BrowserDOMWindow.createContentWindowInFrame` and `openURIInFrame`; `framefocusrequested`, `OverLink`, `initialOpenWindowInfo` |
| `in-page/hands`, `keyboard` | `synthesizeMouseEvent`, `synthesizeTouchEvent`, `sendWheelEvent`, `microTaskLevel`, `paintingSuppressed`, `beginInputTransactionForTests`, `startDragSessionForTests`, `setDragEndPointForTests`, `dispatchDOMEventViaPresShellForTesting`, `endWheelTransaction`; the commands `cmd_insertText` and `cmd_pasteTransferable`; `ExtensionContent.getContextByExtensionId` |
| `scripts` | `maybeCancelContentJSExecution`, `setCancelContentJSEpoch` |
| `in-page/scripts`, `values`, `console-mode`, `console` | the Debugger of SpiderMonkey (`executeInGlobal` with `bypassCSP`, `hideFromDebugger`, `useInnerBindings`), its names for mistakes (`JSMSG_…`), the parser `Reflect.parse`, sandboxes, `consoleAPI-storage`, `element.editor.selection` |
| `in-page/document`, `snapshot` | `getBoxQuads`, `flattenedTreeParentNode`, `openOrClosedShadowRoot`, `getClientRectsAndTexts`, `nsIEventListenerService` |
| `in-page/tree` | `nsIAccessibilityService` with its roles and states; `advanceTimeAndRefresh` |
| `network`, `requests`, `sockets` | `NetworkObserver` (its options, its methods `add…`, and that whoever comes last hears first), `NetworkUtils`, `ChannelWrapper`, `nsIWebSocketEventService`, `throttlequeue` |
| `holding` | `setResponseOverride`, `requestObserversCalled`, `setResponseStatus` twice for HTTP/2, `setNewListener`, `applyConversion` |
| `cookies` | `getCookiesWithOriginAttributes`; the order of what `Services.cookies.add` takes; how `partitionKey` is written |
| `failures` | names in `ErrorList.py`, `BLOCKING_REASON_…`, the words in `about:neterror?e=` |

No extension of others is in the tests, and nobody has an account in them. Whether Claude and ChatGPT get along with it to the end shows only when somebody signs in there.
