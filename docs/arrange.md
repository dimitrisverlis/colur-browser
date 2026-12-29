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

## Pages with a place of their own

A tile or a line belongs to a favourite in a folder. Its page is a page of the window like all others, but hidden from the list, as the engine does it for extensions and for a page of its own (`FirefoxViewHandler`). `kept-pages.mjs` stands in the place of four functions of `gBrowser` for that: one shows each page that comes to the front, one counts what is left when a page closes, one says who comes next, and one belongs to Ctrl and a number. The session keeps to which favourite a page belongs (`custom-kept`). A page whose favourite has gone, or whose folder does not stand in the window any more, goes to the list.

`tests/edges.test.mjs`, `edges-work`, `arrange` and `kept` say whether all of this still holds.
