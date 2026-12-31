# What the browser asks of a computer

On a small laptop, whose graphics card has no memory of its own, our windows used to drag, and the browser could hold more than a gigabyte with one page open. This says where that came from, what we changed, and how to look at it again. **Nothing of the look was given up for it,** and nothing should be: whoever finds something slow looks first for work that nobody sees.

## Look at it first

```
node scripts/measure.mjs drawing <old>/colur.exe <new>/colur.exe    # the work of the graphics card for each picture while a page moves, with and without glass
node scripts/measure.mjs actions <old>/colur.exe <new>/colur.exe    # how long the window stands still when somebody does something
node scripts/measure.mjs memory <old>/colur.exe <new>/colur.exe     # what all programs of the browser take, with one page, after some windows, and a little later
```

The original Firefox of the same engine fits there too, and says what is ours and what is not. For the card the processor plays its part (WARP), so that its work can be counted. These milliseconds say nothing about a real card, but twice the work is twice the work for each of them.

This is what 0.15.0 changed, with a window of 1920 × 1040 points:

| Work of the card, in milliseconds of WARP | 0.13.3 | 0.15.0 |
|---|---|---|
| for each picture while a page scrolls, with nothing over it | 10 | 10 |
| … with a window over it (history) | 152 | 23 |
| … with a large one (settings) | 166 | 42 |
| … with the menu | 160 | 29 |
| … with the box | 98 | 19 |
| … with the search in a page | 99 | 13 |
| for each picture of a film behind a window | 246 | 52 |
| for each picture while somebody pulls a window over the page | 140 | 48 |
| to open and close a window (history), all of it | 2290 | 620 |
| in each second in which a caret blinks in a window, and nothing else moves | 884 | 57 |
| in each second after somebody has left a page that moves (the home page of GitHub), on a real card | 59 | 3 |

| Memory | 0.13.3 | 0.15.0 |
|---|---|---|
| one small page in a new profile, programs and card together (the original Firefox: 700 MB) | 620 MB | 540 MB |
| graphics memory on a 4K screen after opening four windows and the menu | 923 MB | 451 MB |
| the card's program after two heavy sites, at rest, without a driver that keeps anything (WARP) | 308 MB | 165 MB |

Some drivers keep what the browser has given back, and with these the second line stays as it was.

**Not measured on a small laptop yet.** Nobody has sat in front of one with these versions.

## Glass over a page

The engine draws a window out of layers. A page has one of its own, so when it scrolls only the few lines are drawn that have come into sight, and the card shifts the rest. But glass (`backdrop-filter`) could only blur what lies in its own layer. So whatever we laid over a page brought a rule with it that made one picture of the whole window (`opacity: 0.999` and `will-change`). With it everything was drawn anew for each step of a page that scrolls, for each picture of a film and each time the caret blinked, and blurred in full size.

Now a glass is a layer between the others (`gfx/wr/webrender/src/glass.rs`, `patches/drawing.patch`):

1. `scene_building.rs` finds it in the display list (`as_glass`) and lets everything below stay as it is. What stands on the glass goes into a layer above it.
2. For each picture `prepare_glass` looks at what lies behind: which pieces of which layers, where, and whether any of them was drawn anew there. If all is as before, the picture of the glass is still right, and nothing happens at all.
3. Otherwise the pieces are laid together as they are, made smaller, blurred and coloured (`make_picture`). The result is small, because a blur has no edges to lose.
4. The compositor shows it between the layers, darker and more transparent as the style wants it.

It is used where all of these are true. Otherwise the engine makes one picture of everything below, as before, and when another glass lies there already it begins anew without any layer for glass (`build_with`), because a blur cannot reach through one:

- The glass is in our window. In a page the engine goes on as Mozilla made it.
- Its filters are a blur, then `saturate` or not, then `brightness` up to 1 or not. That is how ours are made.
- It lies straight, its corners are a clip that a layer can have (`can_clip`), and around it there is nothing but `opacity`. It can move, grow and get clearer while it comes into sight. That it does nothing else then, WebRender hears from the engine (`StaysStraight` in `nsDisplayList.cpp`), so animate windows with `translate`, `scale` and `opacity`, not with `transform`.
- The engine lays the layers together itself (Windows with a graphics card, and Linux). On a Mac and without a card the system does that (`CompositorKind::Native`).

`gfx.webrender.glass-layers` turns it off, for somebody who wants to compare. The styles ask for it too (`@media not -moz-pref(…)`), so the quick build and a Mac still get the old rule.

Nobody sees which of the two ways it was, only a weak computer feels it. So the painter can draw a line around each of its pictures (`gfx.webrender.debug.picture-borders`), a green one around a layer, and `tests/glass.test.mjs` looks whether the page keeps its own when something opens. It also looks at the points on the screen: that nothing sharp shines through, that the glass follows what lies behind it, also another glass, and that nothing stays behind when it has gone. With a new version of the engine, look first whether `backdrop-filter` can do this by itself by now.

## Pages behind the arrows

A page that somebody has left is kept for a while, so that it is there at once when they go back. It is frozen then, but not all of it: the engine hands small animations of a page to the program for the graphics card, and that one goes on with them by itself. So after a page with something that moves, the whole window was put together sixty times a second for as long as that page was kept, up to half an hour, and nothing of it could be seen. The original Firefox does so too.

Now the page says that it is going away (`PauseCompositorAnimations` in `BrowsingContext.cpp`), and its animations stand still until it comes back (`CompositorAnimationStorage`). `tests/weak.test.mjs` counts what the painter does meanwhile.

## Memory

| What was held | What happens now |
|---|---|
| Pictures for steps in between (blurs, shadows, whole windows). The engine looks only while it draws which of them are too old, so when nothing moves any more they stay | Three seconds after the last change they go, except for those of the last picture (`rest` in `render_backend.rs`) |
| Pages behind the arrows, up to eight of them for half an hour on every computer. The engine counts four megabytes for each, from a time when that was true | Two to four, as much memory as the computer has, for ten minutes, as in Chrome (`weak-computer.sys.mjs`) |
| A drawing of the home page for each colour in the menu, made anew each time it opened | A dot has only its colours |

A card without a memory of its own takes it from the computer. So on a small laptop everything that the card holds is missing elsewhere.

Most of the memory belongs to the pages themselves, and one of them alone can hold more than everything of ours. Which one it is stands on a page of the engine (`about:processes`), and the box finds that («Τι βαραίνει τον browser», `commands.mjs`). Pages that nobody looks at can sleep («Σελίδες» in the settings). That is off as long as nobody asks for it.

## What the window does by itself

- **Whoever asks where something stands makes the window work all of it out at once.** `whose.mjs` did so with each page that came to the front, just before the window did it anyway. It waits for that now (`promiseDocumentFlushed`).
- **A `mask` is made anew each time it is drawn, a picture is kept.** In the settings there are forty coloured pictures, and they are pictures now (`.icon-tile`). One that has to change its colour with the mouse stays a mask.
- **The small pictures of other pages** in the box are taken again only when somebody was on that page meanwhile (`box-list.mjs`). Each one makes its page draw itself.
- **What nobody waits for** comes when there is time (`requestIdleCallback`), such as the row «what you have changed» in the settings, which asks every setting there is.
- **Asking Windows** for a key of the registry takes time too. Whether we are installed cannot change while we run (`system.mjs`).
