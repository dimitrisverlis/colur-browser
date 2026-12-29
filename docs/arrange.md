# The window as somebody wants it

Everybody can put each part of the window where they want it. This says how that works, what the engine asks for in return, and what to look after with a new Firefox.

## One description

`layout.mjs` knows what stands where: for each edge the lines with the names of the parts in them, how large an edge is, whether it hides, and what somebody has said about a part.

```
{ edges: { left: [['menu'], ['pages']], bar: [['back', 'address']] }, sizes: { right: 240 }, hides: ['left'], ways: { address: { shows: 'site' } } }
```

It holds only sums and no window, so `tests/layout.test.mjs` tells thousands of stories with it in two seconds. Whatever makes no sense is left out when it is read, a broken description means the usual one, and the list of pages is always somewhere. `custom.layout` has nothing for the usual arrangement, a name for one that is ready (`READY`), or a description. The usual one is made anew each time out of the settings, so whoever changes nothing also gets what we change later.

| File | What it does |
|---|---|
| `parts.mjs` | Every part by its name. Whoever makes one gives it in here (`addPart`), or says how it is made (`addMaker`) |
| `edges.mjs`, `edges.css` | Puts the window together, and measures it for whoever arranges it |
| `part-list.mjs` | What there is to choose from, with pictures and names; each thing in `commands.mjs` can be a button |
| `arrange.mjs`, `arrange.css`, `landing.mjs` | «Στήσιμο»: a cover over the window, dragging, the drawer, steps back. `landing.mjs` says where something would land, and holds only sums too |
| `setting-arrange.mjs`, `arrange-row.mjs` | The setting, and a drawing of each arrangement made out of its description |
| `edge-fit.mjs` | What does not fit into a line waits behind its last button. Only in a window that somebody has arranged |
| `edge-hide.mjs` | Edges that wait for the mouse: `hides` in the description, or all of them with `custom.layout.only` |
| `edge-float.mjs` | The small bar over the page. Its place stands in `ways.float`, as two parts of the page |
| `setting-shape.mjs`, `shape.sys.mjs` | How large, how round and how far apart everything is, and in which letters |
| `own-look*.mjs` | Somebody's own styles for the window |
| `arrange-file.mjs` | An arrangement as a file for others |
| `keep-this.mjs`, `trial.sys.mjs` | «Το κρατάτε;»: whatever has changed the whole look goes back by itself when nobody answers |
| `home-layout.mjs`, `home-parts.mjs` | The same for the home page: what stands on it and where, and what the settings say about it |
| `arrange-home.mjs` | The home page while somebody arranges it, and its side of the drawer |
| `whose.mjs` | The sign that says whose page it is, whenever the address is not in sight |
| `kept-part.mjs`, `kept-pages.mjs` | Favourites as tiles or lines, and the pages that open at their places |

A new part needs `addPart` where it is made, a line in `USUAL` of `part-list.mjs`, and styles that go by the part itself and by the edge (`[data-edge="left"]`), never by what stands beside it.

## What always holds

- Everybody sees whose page it is. The sign over the page comes for four seconds with a new site and while somebody writes a password, and stays while the connection is not safe, while the page sees or hears somebody, or while it asks something. The questions of a page hang from it then. Whether the address is in sight is measured and not guessed (`isAddressInSight`): it can stand in a column that is too narrow for it, or that somebody has moved up, and on the whole screen it goes with its edge. The same holds for the sign that an extension uses a page: its button can always be pressed, beside the address or over the page (`driven.mjs`).
- A small window that a page has opened has the usual bar, whatever somebody has made of their own.
- Whoever changes nothing sees what they saw before. `:root[arranged="usual"]` is for rules that are only right there.
- The buttons of the window, once somebody has put them away, come out of the upper right corner. On a Mac, and on a Linux that has them at the left, they always stand in the upper left one, whatever the description says (`inCorner`).
- Nothing is lost: what does not stand in the window is in the drawer, in the menu and in the box, and Alt F opens the menu also without its button.

## What the engine wants

- The list of pages can only stand in places of its own: `#sidebar-container` at the side, `#TabsToolbar` above or below. It must not be moved alone. At the right `sidebar.position_start` has to be `false` too, or pages that somebody drags land in the wrong place.
- `#urlbar` lies in `#nav-bar` and opens out of there. So that bar is always in the document, with no height when it is empty, and nothing around it may have a `transform`.
- The buttons of extensions belong to `CustomizableUI`, which makes them anew when an extension starts and puts them into its bar. `edges.mjs` hears that (`onWidgetAfterDOMChange`) and puts them back before anything is painted.
- The engine hears the puzzle button, and the middle button on back, forward and reload, only inside of `#navigator-toolbox`. `hearPresses` does it for all other places.
- Windows is told where the buttons of the window are whenever they are painted, and never that they have gone. `#stand-ins` take their names over then, or a press there would still make the window large.
- `AIWindow._updateToolbarButtonPositions` puts two buttons that nobody sees beside those of the window, wherever these are. It does nothing here.
- With F11 the edges slide with their margins. With a `transform` Windows would look for the buttons of the window in the wrong place.

## Edges that wait for the mouse

Such an edge lies over the page and leaves it the whole window (`:root[hides~="left"]`, `[data-edge][gone]`). It slides with its margin, for the same reason as above. `MousePosTracker` of the engine follows the mouse, also over the page. At the top the first eight points or so belong to Windows, which makes the window larger there, so the place that brings the bar is higher than that. An edge stays while its keyboard, a list of it, a press or something in somebody's hand needs it (`isHeld`). What opens by a key alone does not bring it. The engine also tells of a drag that never becomes one, so ask it whether there is one now (`getCurrentSession`). On the whole screen no edge waits by itself: `willenterfullscreen` puts all of them back first, because the engine measures the bars a moment later.

## Size, corners, letters, and somebody's own styles

The numbers that somebody can change have names: `--look-button`, `--look-tool`, `--look-icon`, `--look-row`, `--look-bar-height`, `--strip-now`, and `--look-round` in each corner. Use them in new styles for the window. Corners and letters also go to our own pages, as one sheet of the engine under names that begin with `--shape`; a page of the internet never has them.

Somebody's own styles are laid over ours in the window alone. `own-look-check.mjs` refuses whatever would ask for something on the internet, however it is written, because whoever answers there would hear each time when this browser opens. The engine's own tokenizer (`InspectorCSSParser`) cuts the text for that, so nothing can be read otherwise there than here; never do it with patterns, and lay exactly the text that was checked. Each piece is a sheet of its own, so what is left open in one ends there. They can hide anything, also the address, so they are never part of a file for others, and a new one stays only after a yes. While something is only tried, `custom.trial` holds how it was before; the next start puts that back. Only one thing is tried at a time, in all windows together, and whoever began it ends it (`beginTrial(who, …)`).

## The home page

It is one more edge (`HOME` in `layout.mjs`), a column whose lines hold parts beside each other, so dragging, the arrows, the marks and the steps back are the same as for the window. Its parts are called `home:…` and can stand nowhere else. Its description is one of its own (`custom.home.layout`), because an arrangement of the window says nothing about it. As long as that is empty, `custom.home.clock` and the other simple settings say what the usual page shows; afterwards the description says all of it, and the setting «Τι δείχνει η αρχική» takes parts out of it or puts them back.

The page has no rights and decides nothing. It hears where everything stands before it hears what is in it, so nothing moves while it opens; until then it shows nothing, if somebody has arranged it (`-moz-pref` in `home.css`). While it is arranged it only tells where each part of it is (`boxes`), and the window draws the frames, which lie below the drawer as the page does. Each part is one element that stays the same one wherever it goes, or the field would lose the keyboard. The box of the window lies on the field, so the page says where that is with every change.

## What the browser has

`features.mjs` has a name for whatever somebody can do without: passwords, the phone, people, the account, and so on. Whatever belongs to one of them says so with `of`, as a line of a list, a command, a setting, a section or a part of the window, and is not there while that one is off. Where there is no such word to say, ask `has('…')`. Nothing is deleted then, and what the engine would still do by itself is quiet meanwhile and as before afterwards (`BY_ENGINE` in `setting-has.mjs`). A new thing that not everybody needs gets an `of`, or a name of its own there, with its value at first in `firefox-branding.js`.

Each list that opens has a name too (`list` in `part()` of `list.mjs`), and its lines have ids, so somebody can put them in another order or away (`list-choice.mjs`, `setting-menus.mjs`). A new line needs an id, and a line in `LINES`.

## Pages with a place of their own

A tile or a line belongs to a favourite in a folder. Its page is a page of the window like all others, but hidden from the list, as the engine does it for extensions and for a page of its own (`FirefoxViewHandler`). `kept-pages.mjs` stands in the place of four functions of `gBrowser` for that: one shows each page that comes to the front, one counts what is left when a page closes, one says who comes next, and one belongs to Ctrl and a number. The session keeps to which favourite a page belongs (`custom-kept`). After a restart most pages sleep, and the engine tells of none of them, only that the window is there again (`SSWindowRestored`); without looking through all of them then they would be hidden and nowhere. A page whose favourite has gone, or whose folder does not stand in the window any more, goes to the list. The list does not show such a page, so its tile has to say everything that matters about it: sound, the camera, an extension that uses it.

`LAYOUT=side node --test tests/…` runs any test in another arrangement. Not each of them means that one: what looks for something in the bar will not find it there.

`tests/edges.test.mjs`, `edges-work`, `edge-hide`, `arrange`, `home-arrange`, `kept`, `features`, `shape` and `own-look` say whether all of this still holds.
