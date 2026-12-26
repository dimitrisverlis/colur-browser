# Passwords for the whole computer

Whoever turns it on keeps their passwords, cards, notes and keys in one locked file of their own. A small program beside the browser holds it, also while the browser is closed. Whoever does not turn it on keeps the engine's own store, and nothing here runs.

```
colur.exe                               colur-keys.exe (keys/, in Rust, one for each person)
  vault.sys.mjs  <- lines of JSON ->      holds the file, locks it, writes it
  windows, fields of pages                Windows Hello, the clipboard, the picture beside the clock
```

## The file

- **KDBX 4, the format of KeePass**, so that KeePassXC, Keepass2Android and KeePassium open it too, and nobody is tied to us. New files use Argon2id (64 MiB, 4 turns) and AES. Older ones (KDBX 3, AES as the key derivation, Twofish, ChaCha20) are read, and stay what they are except that 3 becomes 4.
- **Read and written by our own code** (`keys/src/kdbx`). The libraries that there are leave out whatever they do not know. Ours keeps the whole tree, so an unknown field of another program is still there after a change. After writing it opens its own result once more and compares before that goes to the disk.
- **Everything stands where other programs expect it**: codes in `otp`, more sites in `KP2A_URL…`, passkeys in `KPEX_PASSKEY_…`. Only what no other program knows is ours: which kind of thing it is, what the browser remembers about a form, and with which programs it goes (`CustomData`, `keys.item`).
- **One step.** It is written beside the old one, forced onto the disk, and then takes its place. The old one goes to the older copies first: the last ten, and the last of each of thirty days.
- **Changed by somebody else meanwhile**, by a phone or another computer through a cloud: the program looks every five seconds and before each writing, and both become one (`merge.rs`). The later change of a thing counts and the other one stays in its history. Whichever side does it, both come to the same end; a test with thousands of stories at random looks after that. Right before the step into its place it looks once more, because locking takes a moment. The sum of the file (`seen` in `keeper.rs`) may only ever stand for one of which everything is in the memory.
- **What cannot be written** is tried again every five seconds, and lies meanwhile beside the settings (`rest-….kdbx`), locked in the same way. The next time that somebody opens the file it comes in.
- **A file of somebody else is no other copy of ours.** When it is brought in, `only_new` makes sure that it can only add something: its deletions, its times and its numbers count for nothing here, and neither does what it says about programs and forms.
- **Limits** (`kdbx::most`) keep a file that was made for it from filling the memory or keeping the program busy. Real ones stay far below them.

## The lock

- The main password makes the key. It is never written down anywhere, and after unlocking only the key is in the memory, in places that are emptied afterwards.
- **Windows Hello** is not a yes that could be left out. The chip of the computer signs a question, the same words always get the same signature, and that signature is the key to the key (`desk.rs`, `seal`). Another main password ends it.
- It locks with Windows, when the computer sleeps, when somebody else uses the computer, and after a time without a key or the mouse.
- **Nobody can help** when the main password is forgotten. That is why six words are suggested, and why a sheet for the drawer is offered right after the beginning (`vault-sheet.mjs`). It is drawn into a part of our own window and printed, and stands in no file, no tab and no session.

## Who may ask

- The way in is a pipe with a name that only the same person of Windows can open: not over the network, not for programs that Windows trusts less. Both sides look which program is at the other end. The program answers only `colur-keys.exe --talk` that was started by the browser beside it, and `--talk` believes only its own program.
- Nobody else may read its memory with usual rights, and no report about a crash is ever made of it.
- Tests have ways in with other names (`keys-try.`), and a program that was started for a test refuses the folder of a person. Otherwise anybody could wait there with one that answers everybody.
- **What this does not stop:** a program that runs with the rights of the same person and means it badly can take the place of the browser, or wait at the keyboard. No program for passwords can stop that while it is open. So whatever is serious asks the person, and nothing that makes it less safe stands in a file that another program could change.
- What is copied has the marks with which Windows and others leave it out of their lists and clouds, and goes after half a minute unless something else was copied since.

## In pages

- The engine goes on finding fields, asking whether to keep something, and drawing its list outside of the page. Only its store is another one: `VaultStorage` in `vault-logins.sys.mjs` takes the place of `Services.logins`' own. Its old store stays for the key of an account at Mozilla.
- Nothing is filled in without a press while somebody has the locked file, also not where the engine would do it (`signon.autofillForms`). While it is locked the list under a field has one line, for opening it.
- An account at Mozilla does not carry passwords any more from then on: the engine would take the empty store for a wish to delete them everywhere. When somebody turns the locked file off again, each password comes back with its number and its times, so an account knows it as the same one.
- **Moving in and out** (`vault-move.sys.mjs`): the old place is emptied only after the new one was read again and has all of them, together with the older copy that the engine keeps (`logins-backup.json`). If the browser ends in the middle, the rest is done when the file is open the next time (`finishMoving`).
- Extensions and pages of the engine that take all passwords at once get none (`guard`), and whoever deletes one is never asked for the main password for it.

## Each person has their own

`people.sys.mjs` gives everybody a browser of their own, and each of them has a file, a lock, a program and a picture beside the clock of their own. The program knows a person by a word that stands among their settings (`custom.vault.person`). What it keeps for them lies in `%LOCALAPPDATA%\<brand>\Keys\<word>`: where the file is, how it locks, and the older copies, all of them locked. Deleting a person takes that away (`--forget`), and never the file itself.

## Coming from another program

`vault-bring.mjs` says what to press there and waits for the file. `inside/passwords.mjs` reads 1Password (`.1pux`) and Bitwarden (`.json`, `.zip`) beside the browser, `password-file.sys.mjs` reads tables, and the program itself reads KeePass. What is here already does not come twice: the same name and password on the same site only get what they did not have (`take_in` in `vault.rs`). What somebody had put away there is asked about. The makers of 1Password do not say what the fields of its file mean, so that part comes from what others have found out, and from no file of a real person.

## A new version, and removing it

A program that runs cannot be written over. The browser ends it before it closes when a new version waits. Should an older one still run afterwards, the updater has put its file aside, and the next `--talk` sees that, ends it and starts the new one (`end_older`). The installer and the remover ask it to go, and wait (`setup/work.cpp`).

## Trying it

| | |
|---|---|
| The file, merging, the keeper, the questions | `cd keys && cargo test`, with `KEEPASSXC=<keepassxc-cli.exe>` also against KeePassXC |
| The program from outside | `BUILD=quick node --test tests/keys-program.test.mjs` |
| In the browser | `tests/vault.test.mjs`, `tests/vault-bring.test.mjs` |

Each test has a folder of its own (`--home`). There it asks nobody for a finger and does not touch the clipboard, because somebody may be sitting at this computer. So Windows Hello, the clipboard, the picture beside the clock, and locking with Windows have to be tried by hand.

## Whose work is in it

The crates (`keys/Cargo.lock`) are under MIT, Apache 2.0, BSD or Zlib. `scripts/keys.mjs` puts their names and all of their texts into `<brand>-keys-licences.txt` beside the program, and that has to be packed with it. `keys/src/words.en.txt` is the short list of words for passwords of the Electronic Frontier Foundation (CC BY). The Greek one is our own. The files in `keys/tests/files` are those with which the crate `keepass` tries itself (MIT). No code of KeePassXC or Bitwarden is in it.
