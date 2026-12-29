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
| `whose.mjs` | The sign that says whose page it is, whenever the address is not in sight |
| `kept-part.mjs`, `kept-pages.mjs` | Favourites as tiles or lines, and the pages that open at their places |

A new part needs `addPart` where it is made, a line in `USUAL` of `part-list.mjs`, and styles that go by the part itself and by the edge (`[data-edge="left"]`), never by what stands beside it.

## What always holds

- Everybody sees whose page it is. The sign over the page comes for four seconds with a new site and while somebody writes a password, and stays while the connection is not safe, while the page sees or hears somebody, or while it asks something. The questions of a page hang from it then.
- A small window that a page has opened has the usual bar, whatever somebody has made of their own.
- Whoever changes nothing sees what they saw before. `:root[arranged="usual"]` is for rules that are only right there.
- The buttons of the window, once somebody has put them away, come out of the upper right corner.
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

Somebody's own styles are laid over ours in the window alone. `own-look-check.mjs` refuses whatever would ask for something on the internet, however it is written, because whoever answers there would hear each time when this browser opens. They can hide anything, also the address, so they are never part of a file for others, and a new one stays only after a yes. While something is only tried, `custom.trial` holds how it was before; the next start puts that back.

## Pages with a place of their own

A tile or a line belongs to a favourite in a folder. Its page is a page of the window like all others, but hidden from the list, as the engine does it for extensions and for a page of its own (`FirefoxViewHandler`). `kept-pages.mjs` stands in the place of four functions of `gBrowser` for that: one shows each page that comes to the front, one counts what is left when a page closes, one says who comes next, and one belongs to Ctrl and a number. The session keeps to which favourite a page belongs (`custom-kept`). A page whose favourite has gone, or whose folder does not stand in the window any more, goes to the list.

`tests/edges.test.mjs`, `edges-work`, `edge-hide`, `arrange`, `kept`, `shape` and `own-look` say whether all of this still holds.
