# Design

What people see and why it is so. The colours and sizes live in `overlay/browser/components/custom/content/tokens.css`; the words in `texts.mjs`.

## The idea

1. **Nothing takes you away from your page.** Settings, downloads, history, passwords, extensions and questions open as windows over it, like the windows of Workflow Repair: title bar, drag, resize, put away, blue line around the one in use.
2. **Open pages stand in a list with their full names,** at the side, or at the top for whoever prefers that. Windows that are put away stand in the same list, as in a taskbar. While the mouse rests on a page, a card says how much memory it takes. A page can be put to sleep, which gives that memory back.
3. **One box for everything** (Ctrl K, Ctrl L, a click on the page's name): addresses, searches, open pages, history, favourites, settings and commands. Whoever opens a new page gets that page at once, as in every browser, with the box open on its field. Escape leaves the home page there, and an open page that is chosen in the box takes the place of the new one.
4. **Settings are plain sentences.** They change at once behind the window and can be taken back.
5. **A page can be a window too,** over another page or beside it.
6. **Everything can stand elsewhere.** What we have made is the usual arrangement, and only that: whoever wants the address at the side, no bar, or a button for printing pulls it there.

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
- **One blue** for what leads on, is chosen or has the keyboard; in a theme it is the colour of that theme. Chosen means a blue wash, a blue line and blue letters. A primary button is filled with `--look-primary`, and there is only one of them in a place.
- **Tones** (`--tone-…`, `make.mjs`): blue leads somewhere, green brings something in, amber is dear or wants a look (a page that an extension uses has an amber line around it), violet is quiet or private, red takes away, plain is neutral. A picture stands on a small tile of its tone.
- **Pictures:** Lucide, 24 by 24, line 1.75, in `content/icons/`. A new one uses `context-fill` like the others. No emoji.
- **Files** show their own picture when they have one: the logo of a program, also of one for a Mac inside its disk image, the cover of a song, the photograph itself (up to 64 MB and 110 million points). All others have the drawing of their kind (`file-kinds.mjs`), and never the icon of whichever program would open them.
- **Glass:** whatever floats lets the page through, blurred so little that shapes and colours can still be told, and dimmed so much that every word stays readable over a white and over a black page. There is one recipe for windows, menus, cards and messages (`--look-float`), and one for lists and panels, which Windows blurs itself (`--look-list`). Soft and blue letters are stronger on glass. A page of ours that stands in such a card has no ground of its own, or it would be a wall in front of the glass. `:root[solid]` has the same thing without glass. Three things are solid on purpose: the notice that a page fills the whole screen and the sign that an extension uses a page, because no page may imitate or hide them, and the address of a link at the bottom, which comes and goes with every move of the mouse.
- **Buttons are pictures only** in the bar and in title bars, with their name as a hint. Names beside them are an option, and part of Easy mode.
- **Motion** is short (120 to 160ms), only for what appears or moves, and gone with `prefers-reduced-motion`.

## The window as somebody wants it

«Στήσιμο» changes the browser itself and no drawing of it. With the right button on any empty place, from the menu, the box or the settings every part gets a frame and can be dragged to any edge: above, the bar, the left, the right, below. A blue line shows where it would land. Whatever is let go over the page waits in a drawer, together with everything else that could stand there: each thing that the browser can do as a button, pages and folders of somebody's own, extensions, a clock, and what keeps things apart. A press on a part says what else can be said about it. Every change counts at once in all windows and can be taken back, one by one or all together, and everything can be done with the keyboard alone.

- **Ready arrangements** come first for whoever does not want to drag: the usual one, all at the side, all at the top, one line, and from the right. Each has a drawing made out of what it really is. Somebody can keep their own ones under a name.
- **An edge without anything is not there.** Take the last thing off the bar, and the page reaches the top of the window.
- **Everybody sees whose page it is,** however they have arranged the window. Without the address in sight a small sign over the page says it for a moment with each new site and while somebody writes a password, and stays for as long as it matters.
- **What does not fit** waits behind one button at the end of its line, and works from there.
- **Pages that are always there** are folders of favourites: «Απαραίτητες» as tiles, «Καρφιτσωμένες» as lines with names, or any folder. Each page opens at its own place and is not in the list a second time. The place stays when the page closes. A press on the one in front leads back to its own address. Until somebody puts a page there nothing is seen of them; they show themselves while a page is being dragged.
- **An edge can wait** until the mouse comes to its side of the window. The page has all the room meanwhile. One key (Alt Shift H) hides everything around the page, and brings it back. A small bar can lie over the page itself, and goes right into a corner or the middle when it is let go near one.
- **Shape** is chosen in the same place: how close together, how round, how much room around the page, which letters, how much shows through. The usual ones are ours, and all else begins from them.
- **For whoever knows CSS** there is a window for rules of their own. They show at once behind it. Whatever changes the whole look, also an arrangement out of somebody else's file, asks «Το κρατάτε;» and goes back after fifteen seconds without an answer. Such a file holds places, sizes and colours, and never a page, a name or an extension.
- **The home page** is arranged in the same place: greeting, clock, field, places, the last pages, the phone, and any folder of favourites, below or beside each other, with as many of them as somebody wants.
- **Less of everything** is one press: «Μόνο τα βασικά» leaves pages, favourites, history, downloads and extensions. Each other thing has a switch of its own («Τι έχει ο browser»), and is then seen nowhere at all. Whoever has something in it already reads first what becomes of that, and nothing is ever deleted. The menu and every list show what somebody wants, in their order.
- In Easy mode everything of this is there too, only larger.

## Themes

A theme changes the colours of everything that is ours at once: the window, its line, the home page, the settings, also pages that are open. It is a hue, how strong it is, and how much of it lies in what is otherwise grey. The lightness of each colour stays that of the usual look, so whatever can be read there can be read in every theme, in the light and in the dark. What means something keeps its colour: green brings in, amber wants a look, red takes away, and the line of a private window is violet.

Twelve are ready, with names of things and not of colours, and one is for a colour of one's own, with two rules to pull. Each has a drawing at the foot of the home page, also the usual one, which is a sky: flat shapes in a few quiet steps, drawn by us.

Whoever wants another drawing chooses one of fifteen in a window of its own («Εικόνα στην αρχική»), and changes everything about it: how high it goes, how large and how strong it is, its colour, which side is which, how everything is arranged, and what else is in it. What flies or swims there is pulled to its place in a small page that shows how it will look, or moved with the arrows. However strong somebody makes it, soft letters can be read on it.

In its place there can be photographs, their own or new ones from the internet. They take turns, and one goes softly over into the next. Then everything on the page stands on one sheet of glass, and a corner says what the photograph shows and who has taken it. The button for all of this is in the same corner on every home page.

The gallery stands first in «Εμφάνιση», and the guide asks for the theme and for the picture, one after the other. In the menu and in the box the themes are dots. The reader for PDF files has them too. No page of the internet hears which theme somebody has, also not through an empty frame of its own, so films and other things that we draw over such a page stay blue.

## Words

- Greek and English, both complete. Greek uses the polite plural (εσείς) and plain, everyday words. Read it aloud: it must sound like a kind person, not like a program.
- Say what happened, then what the person can do. Never blame them, never frighten them. No exclamation marks, no "oops", no jokes.
- Our names for things: page or «σελίδα» (not tab), window «παράθυρο», private window «ιδιωτικό παράθυρο», address «διεύθυνση», favourites «αγαπημένα», history «ιστορικό», downloads «λήψεις», passwords «κωδικοί», extensions «πρόσθετα», settings «ρυθμίσεις», computer «υπολογιστής», internet «διαδίκτυο». The program calls itself «ο browser» / "the browser".
- "Chrome" and "Chrome Web Store" only in plain words that say where something comes from, never as a picture and never in a name of ours.
- Buttons say what they do: «Δοκιμή ξανά», «Πίσω», «Άνοιγμα όλων».
- Numbers, dates and sizes follow the language of the browser.

## Keys

They are those of Chrome, because most people know them: Ctrl Shift N opens a private window, Alt F the menu, Ctrl Shift M shows who is here. What Chrome has no key for keeps its own, such as Ctrl M for the sound of a page or Ctrl Shift S for a picture of it, but never one that means something else in Chrome.

## Whoever comes from another browser

One question, with the person ready who was there last. As soon as several people have a browser here nobody is ready, and the list of them stands open. Everything else stands behind one line: other people, other browsers, a file. Only their list of names is read for this. Nothing else of theirs is opened before somebody presses «Φέρτε τα», and the file with their passwords never is.

What came stands there in numbers, with one button that takes it back, for thirty days after the last time. Before that it says how much will go, because that is everything from there and not only what came the last time, and what else ends or goes with it: the same favourites in Chrome, or the other devices of an account. Passwords can be taken back only as long as the window that brought them is open. What somebody deleted here does not come again, and one press brings it for whoever wants it after all. What the person changed since stays, and so does what they had here before. Whatever did not come is said, and why, also when the window is opened again later. Only how many favourites open nothing here is said once. What somebody deletes in the other browser is not deleted here, and the window says so. A list that could not be read is never called empty. Before a file is deleted it says what else is in it. Passwords, settings, addresses and extensions come only with a press of their own, and nothing is written into the other browser, except by whoever wants the same favourites in both (below). Nobody on the internet is asked about the extensions that somebody had there before that press. So the list says where each of them would come from, and does not promise that it is still offered there.

Two people never get mixed up: of each browser one account comes here, another one gets a browser of its own («Άτομα»), and if somebody else is signed in there later, we ask before anything of theirs is even looked at. After a yes it goes on as it was wanted before.

**Extensions** come all at once, from another browser or from somebody else here. The window lists them with a switch each, all on but those that were off there, and says where each would come from. They are fetched, and then one question says of each what it will be able to do, names the sites, and says what it cannot do here. Nothing is added before that answer. One that wants to use pages in the place of the person still asks on its own. Whether the settings came along is said only of those for which they did. Whoever has put the window away hears that it waits, and the welcome pages of extensions open behind the page in front.

Small programs among the favourites of a file come only with a yes of their own, because any page can save such a file.

For Google nothing here is called «sync», because it is not. We say «κάθε λίγα λεπτά» or «μία φορά τη μέρα», and when something came last.

## Together with the phone

One window for it («Κινητό»), one press away in the menu and in the box. First what came from there: what is open on it now, then what was looked at last, each with one press to open it here. Below that the one switch, and only when nothing comes, what is needed for it, step by step, with the names as they stand in Chrome and on the phone. What can be seen from here to be right already is marked. If something stands in the way that no switch can change, such as an account from work, it says so and does not send anybody round in circles. Whoever has cleared the history here only hears that there is nothing new.

Nothing new comes by itself before somebody has said that they want it, and it never says anything when it comes. The home page shows «Από το κινητό σας» beside «Εκεί που σταματήσατε», and mentions once that nothing has come. What somebody clears here stays away, whichever way it would come, and shows nowhere from that moment on. When somebody else signs in there, or nobody is signed in any more, it stops at once and says why, once.

What cannot be read is said there, and the rest keeps coming. A window that is open draws only what has changed, so it never takes away a list that somebody has opened, or what they are about to press. In a private window there is nothing of the phone.

Before Google's own page opens, ours says what we read, where it stays, and how it ends, also that a permission from before ends first. The person gives the permission there, and nobody presses anything for them. Whoever cannot have that link does not see it. When nothing comes, or not everything, they hear of it.

For passwords on both sides we name one program that works everywhere, and say before the first press what stops working on the phone.

**The same favourites here and in Chrome**, and from there on the phone, stand behind one line of this window. Two people press yes: here, and in the extension that goes into Chrome. Then nothing has happened yet. The window says how many will come, how many will go, how many both have already, and how many Chrome has outside of the account, and only a third yes puts them together. The first time nothing is deleted, and a copy of both sides is kept that every browser can read. After that both change together, and nobody hears of it any more. When very many are gone on one side at once, or when somebody else is signed in to Chrome, nothing follows before the person has said so. Whoever ends it keeps everything on both sides. What opens nothing in the other browser, such as a small program among the favourites, stays where it is. As long as the extension is not in Chrome's store, the window says step by step how it is added by hand, with the names that stand there.

## An account at Mozilla

For whoever has Firefox on their phone or on another computer. Nobody is pushed towards it: it is one line where somebody comes from elsewhere, one in the window for the phone as long as Chrome brings nothing, one in the settings and in the box. The window says first whose account that is, what travels, that it is locked, what is deleted elsewhere and what is not, and what has to stand beside the lock on Mozilla's page. It says that Mozilla has nothing to do with this browser. Only then its page opens, and every window of ours goes away for that time and comes back by itself.

Once it is on, the same window has a switch for each kind of thing, the other devices, and the way out. What somebody turns off here counts for this computer alone. A kind that is off in the account shows as off, with a word about what turning it on does elsewhere. Pages that somebody sends here lie in the background with a message. One that was private there opens in a private window and nowhere else. Before the things of two accounts or of two people come together somebody is asked, and the button that is ready says no. When an account had another password for a site than a file that somebody had brought here, that of the account counts, and one press takes the other one.

None of the engine's own messages, menus and names show. Its page and its emails say Firefox, and our window says so before.

## Several people, or several accounts

«Άτομα» / "People" in the menu: everybody has a browser of their own, with their own favourites, history, passwords, sign-ins, extensions and looks. The word «προφίλ» stands nowhere. Whoever adds somebody says for whom it is. «Για μένα, χωριστά», for work or a second account, begins with the looks and the settings of this one, and with its extensions as they are here, unless somebody turns that off. Password managers and wallets come without their sign-in, and the window says so. «Για άλλο άτομο» begins with the guide, and nothing of this one goes along. In both cases things from another browser can come at once. Whoever got everything from there hears once that the extensions can come too.

As long as somebody is alone, one line in the menu is all there is to see of it. After that every window says whose it is, with a name and a round picture in the place of our own name, and with both on its button in the taskbar. The others stand at the top of the menu, one press away, and a page or a link can be opened as one of them with the right button.

As soon as there are several people the browser asks at the start who is there. Whoever does not want that says so below that very question, or in the window, and is not asked again. Links from other programs open where somebody was last, or always with the same person. Nobody is told that this is a lock: whoever opens this computer with the same account of Windows can open all of them, and the window says so. Deleting somebody says first what goes, takes all of it, and waits until their browser is closed. For a new version everybody's browser closes for a moment and comes back with what was open, but not when somebody has something there that they do not want to lose.

## Settings

Each section begins with the few lines that most people look for. Everything else in it waits behind one line, «Περισσότερα», and the search finds it all the same, also by other words for it and in which section it stands. Whatever changes, changes at once behind the window. A setting that needs a new start of the browser says so, with the button for it.

- **What was changed** stands in «Με μια ματιά»: the last few with «Αναίρεση», and below them everything that is different from how it was at first, whenever that was, with a way back for each. Answers that somebody has given, such as the one about crash reports, are no matter of taste and do not stand there.
- **What cannot be undone** asks once more in the same place. Whatever else would go or stay with it is said before: signing in again after cookies are cleared, or what an account at Mozilla keeps elsewhere.
- **Keys** can all be changed, also those of extensions. Whoever wants keys that do something already hears what, and has to take them away there first. Wherever we show keys, we show the ones that work now.
- **What a site keeps here and may do** stands in one place for each site, with how much room it takes. A site can stay signed in when everything else is cleared.
- **Pages that nobody looks at** go to sleep only if somebody wants that, after the time that they choose. A page with sound, with a call or with words that somebody has typed never does, and neither does one that is pinned.
- Words from the trade, such as «proxy» or «DNS», stand only in «Για προχωρημένους» or behind «Περισσότερα», with a plain sentence beside them.

## A copy of everything

«Αντίγραφο ασφαλείας» in the settings makes one file. The first thing about it is whether it is locked, and the window begins with yes. Only a locked one has the passwords, the cards and the sign-ins in it, and what password managers and wallets have stored. An open one says that whoever finds it can see what is in it. A password that is lost cannot be found again by anybody, so the window tells people to write it on paper, and asks for it twice. When something could not come into the file, it says what.

Somebody can have a new one every week, in the same folder. That is silent as long as it works, keeps the last two, and says a word when the folder is gone.

Whoever opens the file in any browser sees a page of ours that says when and where it was made, and how to bring it back.

The way back begins with the file. What is in it comes beside what somebody has now, as a browser of its own, or in its place. In a browser with nothing in it the second is ready, otherwise the first. What was here before is deleted only when the other browser has opened, and the button says it first. A wrong password, a damaged file, one from a newer version or from another browser change nothing here.

## Passwords for the whole computer

Off until somebody wants it, in the settings under «Κωδικοί». Until then the browser keeps passwords for pages as before.

- **The beginning is one window with one decision**: which main password. Six words are ready, because people remember words, and most passwords that they think of themselves can be guessed. It says plainly that nobody can help when it is forgotten. Whoever takes the words types them once, and a capital or an accent does no harm.
- **Right afterwards comes a sheet for the drawer**, black on white as it will come out of the printer, with the main password, where the file lies and what opens it. The password can be left out, and then there is room to write it by hand.
- **The window has three parts**: what kind, the list, and one thing with all that belongs to it. In a narrow window one thing takes the place of the list. Secrets are dots until somebody presses the eye. Copying says that it goes from the clipboard by itself.
- What is deleted goes into the bin first. How a password was before stands behind «Παλιότεροι κωδικοί».
- **What wants a look** is a group of its own in the window, and stands there only when there is something in it. Each password says why, in a sentence, with one button that leads to the page and one that says «Το ξέρω». Nobody is warned anywhere else.
- **In other programs** one small window opens over them with Ctrl Shift Space, and Enter types. The first time it says who has signed that program. After that a suggestion comes by itself beside the field, but not for what has just been typed.
- **A key for ssh** is given only after a yes that names the program and the key. Most people never see a word of this: the group for keys appears with the first one.
- **On the phone too**: one window says where the file can lie, in the words of the companies, and below that what to press on the phone, with the names as they stand there. The words «συγχρονισμός» and «cloud» stand nowhere. How it stands is one sentence: the same there and here since when, or what is in the way and who does something about it. When the permission has gone somebody hears it wherever they are.
- **When a page wants a passkey** the first answer is our file, and the way to Windows, a phone or a key in a plug stands below it as a line. Whoever has no passkey here is not asked at all.
- **At a field of a page** the same list opens as before. While the file is locked it has one line, «Ξεκλείδωμα κωδικών», and after that the passwords stand there. Nothing is ever filled in before somebody presses.
- **From another program**: which one it is comes first, then what to press there in its own words, and the file is found by itself. The numbers say what came, what was here already, and what stayed behind and why. The file that lies open to everybody is offered for deleting, and what somebody had put away there is asked about.
- Words such as KDBX, vault or encryption stand nowhere. It is «το κλειδωμένο αρχείο».

## Favourites

A folder opens in place, with the way back above it. Those of one folder can stand beside the address all the time. That is off until somebody wants it, or had such a bar before; the one that came along goes again with what lay on it. They stand in the same line, so the page loses nothing for them, behind what belongs to the page itself. How much of the line is theirs depends on the window and never on the page, so each of them stays in its place while somebody goes from page to page. When there is little room long names get shorter, then a page is only its picture, and at last one button leads to those that have none. Whose page it is, and the sign that an extension uses it, come first. The home page, and with it each new page, has them in a line of their own at its top, with whole names, also for whoever does not want them beside the address. It lies over the empty room there, so nothing on the page moves. An open page can be pulled out of its list onto the bar or into a folder, and stays open. Every change has its «Αναίρεση», also a new name, another order and a new folder.

## Easy mode

`:root[easy]`: letters and buttons about a fifth larger, words beside the pictures, more air. Nothing moves to another place, and nothing is taken away except «Περισσότερα», the last line of a list, behind which stands what few people need.

## When an extension uses a page

Some extensions of the Chrome Web Store, such as Claude, can look at a page, press and type in the place of the person. Nobody may miss that, and everybody has to be able to end it.

- **Before:** the question about such an extension says it first, in plain words, also that a page can trick it. Whoever added one before this browser could do that is asked when it wants to begin. The question stays until somebody answers it, also when the page behind it goes on. After a no it does not ask again before the person has turned to the extension themselves. The right has a switch of its own in the settings.
- **Meanwhile:** every window says it beside the address: «Το Claude χειρίζεται αυτή τη σελίδα», or another page, or how many. The page itself has a thin amber line around it, and its entry in the list a small amber sign. When a page fills the whole screen the same sentence lies over it. The sign covers nothing, takes no keyboard and is on no picture of the page. It stays for five seconds after the last step, or it would flicker.
- **The stop:** «Σταμάτημα» is one press away in all of these places, and ends it everywhere. After that nothing begins again before the person has turned to the extension themselves. What it did so far stays, and the browser says so.
- The person goes on as before: their mouse, their keyboard and the page in front of them stay theirs, also while the extension works in a page behind. Only when the extension asks for its page to come to the front, it does, as in Chrome.
- On such a page the browser fills in no passwords and no cards, and its own questions stay with the person.

## Before and after the browser itself

The installer is one small window with our picture, one sentence and one button; the button becomes the bar that shows how far it is, and meanwhile the window says what the browser can do. It opens the browser and is gone. Removing it asks one question, and says plainly what stays. Both follow the same colours, letters and words as everything else (`setup/`).

## Before something counts as done

Look at it in light and dark, Greek and English, normal and Easy mode, in a wide and in a narrow window (420px), with a very long name in it, and with nothing in it. Use it with the keyboard alone: everything can be reached, the blue line shows where one is, Escape closes, Enter does the main thing. Screen readers hear a name for every button. In private windows it is dark.
