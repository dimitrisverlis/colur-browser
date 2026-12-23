# Design

What people see and why it is so. The colours and sizes live in `overlay/browser/components/custom/content/tokens.css`; the words in `texts.mjs`.

## The idea

1. **Nothing takes you away from your page.** Settings, downloads, history, passwords, extensions and questions open as windows over it, like the windows of Workflow Repair: title bar, drag, resize, put away, blue line around the one in use.
2. **Open pages stand in a list with their full names,** at the side, or at the top for whoever prefers that. Windows that are put away stand in the same list, as in a taskbar.
3. **One box for everything** (Ctrl K, Ctrl L, a click on the page's name): addresses, searches, open pages, history, favourites, settings and commands.
4. **Settings are plain sentences.** They change at once behind the window and can be taken back.
5. **A page can be a window too,** over another page or beside it.

The engine is Firefox's, and we say so. The interface is ours: whoever knows Firefox must not recognise its screens, not even for a moment.

## What must never be seen

- A fox, a mascot, a Mozilla or Firefox logo, or an illustration of theirs.
- The word "Firefox", except where the truth needs it: "built on the engine of Firefox", "extensions for Firefox".
- Their layouts: a page with a mascot on the left and text on the right, their yellow bars, their panels with an arrow, their purple and cyan.
- Error codes, addresses of help pages at Mozilla, or words such as "SSL", "DNS", "proxy", "cache", "tab" or "profile" in the first thing a person reads. Technical details may stand behind «Λεπτομέρειες» / "Details".
- An English sentence in a Greek browser.

## Look

- **Flat.** A surface is told apart by its fill and one thin line. No shadows, shines, gradients or coloured glows. Only what floats above a page has a faint shadow.
- **Lines:** `--look-rule-hair` inside a group, `--look-rule` around a surface, `--look-rule-strong` around a field or a button.
- **Corners:** controls 5px, panels 8px, windows 10px, lists and cards that float 14px, the tile of a picture 7px.
- **Letters:** Fira Sans (`--look-font`), 400, 500 to 600, 700. Page title 26 to 34px and 700; title of a row 14 to 15px and 500 to 600; note 12.5 to 13px in `--look-ink-soft`; running text 15px. Never smaller than 12px.
- **One blue** for what leads on, is chosen or has the keyboard. Chosen means a blue wash, a blue line and blue letters. A primary button is filled with `--look-primary`, and there is only one of them in a place.
- **Tones** (`--tone-…`, `make.mjs`): blue leads somewhere, green brings something in, amber is dear or wants a look, violet is quiet or private, red takes away, plain is neutral. A picture stands on a small tile of its tone.
- **Pictures:** Lucide, 24 by 24, line 1.75, in `content/icons/`. A new one uses `context-fill` like the others. No emoji.
- **Glass:** whatever floats lets the page through, blurred and dimmed (`--glass-…`, `--look-float`, `--look-list`). Every word stays readable over a white and over a black page. `:root[solid]` has the same thing without glass.
- **Buttons are pictures only** in the bar and in title bars, with their name as a hint. Names beside them are an option, and part of Easy mode.
- **Motion** is short (120 to 160ms), only for what appears or moves, and gone with `prefers-reduced-motion`.

## Words

- Greek and English, both complete. Greek uses the polite plural (εσείς) and plain, everyday words. Read it aloud: it must sound like a kind person, not like a program.
- Say what happened, then what the person can do. Never blame them, never frighten them. No exclamation marks, no "oops", no jokes.
- Our names for things: page or «σελίδα» (not tab), window «παράθυρο», private window «ιδιωτικό παράθυρο», address «διεύθυνση», favourites «αγαπημένα», history «ιστορικό», downloads «λήψεις», passwords «κωδικοί», extensions «πρόσθετα», settings «ρυθμίσεις», computer «υπολογιστής», internet «διαδίκτυο». The program calls itself «ο browser» / "the browser".
- Buttons say what they do: «Δοκιμή ξανά», «Πίσω», «Άνοιγμα όλων».
- Numbers, dates and sizes follow the language of the browser.

## Easy mode

`:root[easy]`: letters and buttons about a fifth larger, words beside the pictures, more air. Nothing is taken away and nothing moves to another place.

## Before and after the browser itself

The installer is one small window with our picture, one sentence and one button; the button becomes the bar that shows how far it is, and meanwhile the window says what the browser can do. It opens the browser and is gone. Removing it asks one question, and says plainly what stays. Both follow the same colours, letters and words as everything else (`setup/`).

## Before something counts as done

Look at it in light and dark, Greek and English, normal and Easy mode, in a wide and in a narrow window (420px), with a very long name in it, and with nothing in it. Use it with the keyboard alone: everything can be reached, the blue line shows where one is, Escape closes, Enter does the main thing. Screen readers hear a name for every button. In private windows it is dark.
