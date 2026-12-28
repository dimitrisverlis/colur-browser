# Passwords for the whole computer

Whoever turns it on keeps their passwords, cards, notes and keys in one locked file of their own. A small program beside the browser holds it, also while the browser is closed. Whoever does not turn it on keeps the engine's own store, and nothing here runs.

```
colur.exe                               colur-keys.exe (keys/, in Rust, one for each person)
  vault.sys.mjs  <- lines of JSON ->      holds the file, locks it, writes it
  windows, fields of pages                Windows Hello, the clipboard, the picture beside the clock
                                          the small window for other programs, keys for ssh and Git
```

## The file

- **KDBX 4, the format of KeePass**, so that KeePassXC, Keepass2Android and KeePassium open it too, and nobody is tied to us. New files use Argon2id (32 MiB, 8 turns: an iPhone gives the part that fills in passwords no more memory) and AES. Older ones (KDBX 3, AES as the key derivation, Twofish, ChaCha20) are read, and stay what they are except that 3 becomes 4.
- **Read and written by our own code** (`keys/src/kdbx`). The libraries that there are leave out whatever they do not know. Ours keeps the whole tree, so an unknown field of another program is still there after a change. After writing it opens its own result once more and compares before that goes to the disk.
- **Everything stands where other programs expect it**: codes in `otp`, more sites in `KP2A_URL…`, passkeys in `KPEX_PASSKEY_…`. Only what no other program knows is ours: which kind of thing it is, what the browser remembers about a form, and with which programs it goes (`CustomData`, `keys.item`).
- **One step.** It is written beside the old one, forced onto the disk, and then takes its place. The old one goes to the older copies first: the last ten, and the last of each of thirty days.
- **Changed by somebody else meanwhile**, by a phone or another computer through a cloud: the program looks every five seconds and before each writing, and both become one (`merge.rs`). The later change of a thing counts and the other one stays in its history. Whichever side does it, both come to the same end; a test with thousands of stories at random looks after that. Right before the step into its place it looks once more, because locking takes a moment. The sum of the file (`seen` in `keeper.rs`) may only ever stand for one of which everything is in the memory.
- **What we had last** lies beside the settings, too (`rest-….kdbx`), locked in the same way. At each opening the program looks whether the file still has all of it, and whatever is missing goes back: a program of a cloud can have put the state of another computer in its place, or ours could not be written.
- **Nobody is locked out by what lies in its place** (`trouble` in `keeper.rs`). The file can have gone, because somebody has moved it on another computer and the cloud follows. Something else can lie there that does not open here, or nothing can be written. Then the passwords open with what we had last, whatever is new waits beside the settings, and the windows say what is wrong and what somebody can do: put theirs back, say where the file is now, or type its new main password (`vault-place.mjs`). Nothing of ours goes back there by itself, and nothing goes to a cloud meanwhile. What can end by itself, such as a program that holds the file, has twelve seconds before anybody hears of it. Before ours goes back the one that lies there is looked at once more: it can be right by now, or come from a device that has not heard of the new main password, and then it comes in. What is really somebody else's is kept, and the message shows where.
- **A damaged file is mended** from that after the same twelve seconds, because somebody can be in the middle of writing it. Whatever was damaged or not ours goes into a folder of its own (`others`), so that it does not push the good older copies out.
- **Whoever can write into that folder, or into the cloud, could put a file of their own there**, locked with a password that they know and that this person has used somewhere. So another main password never counts by itself. The locked file remembers which main keys it had before, and since when they do not count any more (`retired.rs`). By that both computers of one person know which one is the later, and a stranger cannot pretend to be one of them. The last of them stands there itself, for a device that has not heard of the new one yet, and all others only as a sum, so that nobody can open an older copy with them. When neither file knows the key of the other, somebody is asked whose password shall count, and until then nothing happens. Whoever says that they have changed it in another program types the one from before once more, and then nothing is lost that was only here. A password that somebody has replaced never counts again, whatever they answer: otherwise whoever knows it could put an older file there and wait until it is typed by habit.
- **A file with an earlier main password may only add something**, because people change it also when somebody else knows the old one. What is different there gets one place beside ours, always the same (`By::Before` in `merge.rs`), so a device that has not heard of the new password yet doubles nothing, however often it writes, and brings nothing back that was deleted. When it brings more than a hundred things at once somebody is asked first.
- **A file of somebody else is no other copy of ours.** When it is brought in, `only_new` makes sure that it can only add something: its deletions, its times and its numbers count for nothing here, and neither does what it says about programs and forms.
- **Limits** (`kdbx::most`) keep a file that was made for it from filling the memory or keeping the program busy. Real ones stay far below them.

## The lock

- The main password makes the key. It is never written down anywhere, and after unlocking only the key is in the memory, in places that are emptied afterwards.
- **Windows Hello** is not a yes that could be left out. The chip of the computer signs a question, the same words always get the same signature, and that signature is the key to the key (`desk.rs`, `seal`). Another main password ends it, but only once somebody has opened the file with that. A file that somebody else has put there takes nothing away: whoever opens theirs with a finger each day may not know the main password by heart any more.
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

## In other programs

- **Ctrl Shift Space** opens a small window of the program itself (`windows/pick.rs`, drawn by `panel.rs` and `look.rs`), also while the browser is closed. What goes with the program in front stands first. Enter types the name, a Tab and the password, or only the password when the keyboard stands in a field for one already.
- **Which program it is** is said by its file, by who has signed it and by the folder in which it lies (`front.rs`, `programs.rs`), and never by the title of a window, which anybody can copy. A copy of a signed program in another folder is another one, because something else can lie beside it there that it then runs. For one that nobody has signed the sum of the file counts. The first time somebody is asked, and sees who has signed it, or that nobody has. The yes stands in the locked file, where no other program can add one, and can be taken back in the window with the passwords.
- **Some programs only show what others have written** (`Shows`): browsers, Java, terminals, the screen of another computer. What is in their window can be anything, so the question comes each time, and nothing is remembered. In our own browser nothing is typed at all: it knows its pages, and a page to which it offers nothing may not be the one that somebody thinks it is.
- **Which page it is** a program tells screen readers, and so it tells us (`field.rs`). Launchers, mail programs and many others show pages of strangers in a window of their own. The question names the page, and when that stands inside of another one it names both, because the other one can take the keyboard at any moment. A yes counts for the window of the program itself, or for the page that was there when somebody said it. Its window is only what a usual field of Windows stands in, or a page out of its own files. Where nobody can see what it shows, as in a game or in a page that does not answer, the question comes each time and nothing is taken for granted. The page is looked at once more right before typing, and again between the name and the password: these go only into a field for a password then, if the program says which one that is.
- **Typing** (`typing.rs`) looks before each letter whether the same window is still in front, and stops when it is not. What has something in it that would count as Enter or Tab is only copied: in a terminal it could run what stands before it.
- **Beside the field** (`beside.rs`) a small card says which password belongs there, in programs of which somebody has said yes before, and only while the passwords are open. All others are not asked anything: a program that is asked about its fields works with its helpers for screen readers from then on, and that makes many of them slower. The card takes no keyboard, and goes when somebody types, moves on, or waits too long. The fields that we have just filled ourselves are left alone for a few seconds (`Typing`), but the password that a program asks for in its next step is suggested at once. On a page inside of such a program only what is for that page comes, and before it is typed the field has to be the very same one.
- A program that runs as an administrator, and the windows of Windows itself, take no keys from us. There the password is offered for copying.
- When several people use the browser, each has a program here, but Windows gives the keys to one only. It is that of whoever opened their passwords last (`follow_keys` in `tray.rs`). They ask each other with messages, and nothing secret is in these.
- Only what somebody has chosen begins with Windows: one line for each person in `Run`, which goes when they turn it off, when they are deleted, and when the browser is removed (`--leave`).

## Keys for ssh and Git

- The program answers at the place where ssh of Windows looks for its agent (`\\.\pipe\openssh-ssh-agent`), and like Pageant for PuTTY and WinSCP (`windows/agent.rs`). It does so only while somebody has a key here. When another program is there already it says so and leaves that one alone.
- **Before a key signs, somebody is asked** which program wants it, which key and what for, and says for how long: this once, eight hours, or until the passwords are locked. A yes counts for that key, for the same program started by the same ones up to a window that somebody sees, and for one server and one name there. Behind the name of each of them stands who has signed it, because they say their names themselves. Which keys there are, and their public parts, anybody may ask at any time, as with every agent.
- **With which server ssh is talking** it says and proves itself (`session-bind@openssh.com`, since OpenSSH 8.9). The question gives the name that stands for it in `known_hosts`. Whoever has gone to a server with `ssh -A` lets that server ask, too, through the same ssh. Such a question says that a server asks, and a yes counts for that once only. Without a word about the server it also counts only once. When ssh itself wants something signed that is no sign-in, only a server can have asked for that.
- **The same public part twice:** anybody can write the public part of a key into a file of theirs. Of several the one counts whose two halves belong together, and when nobody can tell, the question says their names.
- Whoever comes by the way of Pageant can say any name for themselves, so there a yes is never remembered either.
- After a no the same program hears nothing for ten seconds, and a server nothing for ten minutes. When somebody turns the keys for ssh off, every connection ends and every yes is forgotten.
- **A key out of a file from somebody else** can be locked so that it takes hours to open. Which keys there are is read from the part that stands openly in it, and one that asks for too much work is never opened.
- Keys are made here (Ed25519) or read out of files of OpenSSH, OpenSSL and PuTTY (`ssh/key.rs`). They lie in the locked file as KeePassXC and KeeAgent keep them. A file in `.ssh` is deleted only when somebody says so, after the key is here, and only while it is still the same file. The public part beside it stays: ssh can need it to choose the right key.
- Git has a program of its own for ssh, which cannot reach us. So `git.sys.mjs` can tell it to use that of Windows, and to sign with it. The window shows each line before it is written. What stood there before is remembered (`custom.vault.git.before`), so the same window can put it back whenever somebody wants that, except where they have changed something by hand since.

## Passkeys

- A page asks the engine, and the engine asks `vault-passkeys.sys.mjs` before Windows (`patches/passkeys.patch`: `nsIWebAuthnKeeping`). Whether the page may speak for that address was checked by the engine before.
- Somebody chooses each time: among their passwords, or elsewhere, which means Windows, a phone or a key in a plug, as before.
- **Nothing is made and nothing signs without a yes to our own question** (`vault-passkey.mjs`). It hangs from the name of the page, outside of it, hears no press in its first moment, and takes the keyboard away from the page. The list under a field is no such question: a page can bring it under a mouse that is just pressing something else. While the question stands no page may fill the screen, and it says so when it is not the page in front that asks, but a part of it from somebody else, or an extension. After five minutes without an answer the page hears no.
- **A site hears only what is true.** That it is really this person (the sign for that is called UV) it hears while somebody has opened the file, or has typed their main password, in the last five minutes (`Keeper::is_proved`). Later Windows Hello is asked, where somebody has it. Without that a site that insists (`required`) brings up the window for the main password, and one that only wishes for it (`preferred`) hears that nobody has shown it.
- **Nobody loses the one that they sign in with.** When a site wants a new one for an account that has one, the question says that it takes its place. If the page goes before it has heard of the new one, everything is as it was before (`take_back`). Earlier ones stand in the window with the passwords and can count again, for a site that has refused the newer one.
- **A page does not hear the main password**, whatever it does meanwhile. The keyboard comes back to it only when the whole turn is over and nobody is typing elsewhere, and our window for the password goes only when somebody has done something there. A page can also bring up a message, a question for a name, another page or a small window at any moment, and each of these takes the keyboard: `typing.mjs` gives it back at once to whichever field of ours had it, unless a hand has moved it. That counts for all of our windows. It does not hear either whether somebody has a passkey for it, or this browser at all: a full screen ends and the keyboard goes for every question of that kind, before anything is looked up, and both come back after the same time.
- The key is made in the program and signs there (`keys/src/passkey.rs`). It never comes to the browser (`is_inner`: also the window with the passwords gets everything of a thing but that), and signs only for the address for which it was made. Sites hear nothing about which program keeps it.
- What a page says about itself and about somebody is cut to a hundred letters, without signs that turn the others around.
- They lie in the file as KeePassXC writes them, so the phone can use the same ones. ES256 is made, and Ed25519 and RSA of other programs work too.

## Which ones want a look

`watch.rs` finds the same password in several places, and those that would be guessed soon, and names only the things and never a password. It goes through all of them once, however many a file has. For sites from which passwords were stolen the engine has a list, which comes to every browser as a whole, so nobody hears which sites somebody uses. «I know» is remembered in the locked file, and counts only for the password that stands there then.

## Each person has their own

`people.sys.mjs` gives everybody a browser of their own, and each of them has a file, a lock, a program and a picture beside the clock of their own. The program knows a person by a word that stands among their settings (`custom.vault.person`). What it keeps for them lies in `%LOCALAPPDATA%\<brand>\Keys\<word>`: where the file is, how it locks, and the older copies, all of them locked. Deleting a person takes that away (`--forget`), and never the file itself.

## Coming from another program

`vault-bring.mjs` says what to press there and waits for the file. `inside/passwords.mjs` reads 1Password (`.1pux`) and Bitwarden (`.json`, `.zip`) beside the browser, `password-file.sys.mjs` reads tables, and the program itself reads KeePass. What is here already does not come twice: the same name and password on the same site only get what they did not have (`take_in` in `vault.rs`). What somebody had put away there is asked about. The makers of 1Password do not say what the fields of its file mean, so that part comes from what others have found out, and from no file of a real person.

## A new version, and removing it

A program that runs cannot be written over. The browser ends it before it closes when a new version waits. Should an older one still run afterwards, the updater has put its file aside, and the next `--talk` sees that, ends it and starts the new one (`end_older`). The installer and the remover ask it to go, and wait (`setup/work.cpp`).

## Trying it

| | |
|---|---|
| The file, merging, the keeper, the questions | `cd keys && cargo test`, with `KEEPASSXC=<keepassxc-cli.exe>` also against KeePassXC, and with `STORIES=<count>` more of the stories: a file at Google and its relatives (`cloud.rs`), one in a synced folder (`folder.rs`), and that both sides come to rest (`rest.rs`) |
| The program from outside | `BUILD=quick node --test tests/keys-program.test.mjs`, its small windows `tests/keys-windows.test.mjs`, ssh and Git `tests/keys-ssh.test.mjs` |
| In the browser | `tests/vault.test.mjs`, `tests/vault-bring.test.mjs`, `tests/vault-ssh.test.mjs`, `tests/vault-watch.test.mjs` |
| Passkeys | `tests/vault-passkeys.test.mjs`, only with a compiled build (`BUILD=release`) |
| Typing into other programs | `VISIBLE=yes BUILD=quick node --test tests/keys-typing.test.mjs`. It takes the screen, the keyboard and the mouse for two minutes, so only with the yes of whoever sits there. It waits until nobody has touched anything for a while, and types nothing when another program has come to the front |

Each test has a folder of its own (`--home`), which also stands for the person's own one with `.ssh` and `.gitconfig`. Anybody could start the program that way with a folder that leads to a real file, so every window says then that it is a test. There it asks nobody for a finger, does not touch the clipboard, takes no keys that somebody uses, and writes nothing into what begins with Windows, because somebody may be sitting at this computer. So Windows Hello, the clipboard, the picture beside the clock, locking with Windows, typing into another program and Pageant's window have to be tried by hand.

## Whose work is in it

The crates (`keys/Cargo.lock`) are under MIT, Apache 2.0, BSD or Zlib. `scripts/keys.mjs` puts their names and all of their texts into `<brand>-keys-licences.txt` beside the program, and that has to be packed with it. `keys/src/words.en.txt` is the short list of words for passwords of the Electronic Frontier Foundation (CC BY). The Greek one is our own. The files in `keys/tests/files` are those with which the crate `keepass` tries itself (MIT). No code of KeePassXC or Bitwarden is in it.
