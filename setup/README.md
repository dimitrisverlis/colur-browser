# Installing and removing the browser on Windows

A small program of our own in the place of Firefox's two installers. `scripts/setup.mjs` makes it twice from the same files:

| | |
|---|---|
| the installer | has the packed browser behind it (a 7z archive, then its length) |
| `uninstall\helper.exe` in the browser's folder | Windows starts it to remove the browser, and the updater with `/PostUpdate` after each update |

## What it does

- **One press, no questions.** The browser goes into the person's own folder (`%LOCALAPPDATA%\Programs`), so nobody needs an administrator. "For everyone on this computer" and another folder stand behind "Options".
- **There is always one whole browser.** The new files are unpacked beside the old ones and take their place in one move. Whatever goes wrong before that changes nothing.
- **An open browser is asked to close** with the words that Windows uses when it shuts down, and comes back with its pages.
- **Only our own files are ever deleted**, the ones in the browser's own list (`precomplete`). What somebody else put into the folder stays, or moves along to the new version, also when an earlier try broke off halfway. Another program that runs from a folder below ours is left alone.
- **Two installers at the same time** wait for each other.
- Libraries are only loaded from Windows, never from beside a downloaded file.
- **Removing** takes away the files that came with the browser and what Windows knows about it. Favourites, passwords and settings stay, unless the person says otherwise.
- Nothing is sent anywhere.

## Where things are

| File | What |
|---|---|
| `main.cpp` | which of its jobs was asked for, and what people see one after the other |
| `window.cpp` | the window: it draws itself in the look of `tokens.css`. Behind each drawn button there is a real one of Windows for the keyboard and for screen readers |
| `words.cpp` | every sentence, in Greek and in English |
| `work.cpp` | the steps of installing and removing |
| `place.cpp` | what Windows is told: the list of programs, the choice of browsers, icons, messages |
| `archive.cpp` | unpacking |

## Without a window

```
colur-setup.exe /S                      for the person who runs it
colur-setup.exe /S /all                 for everyone (as administrator)
colur-setup.exe /S /folder "D:\Colur"   another folder; /noicon leaves out the one on the desktop
uninstall\helper.exe /S                 removes it; /data also what the person kept
```

It ends with 0 when all went well. The other numbers are `Outcome` in `work.h`.

## Looking at it and testing it

`node scripts/setup.mjs --pictures` draws every screen in both languages, light and dark, into `generated/setup/pictures`. `tests/setup.test.mjs` installs, uses, updates and removes the browser for real.
