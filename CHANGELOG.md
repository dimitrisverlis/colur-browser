# What is new

`scripts/release.mjs` puts the part about a version into its release, so it is written for whoever downloads it. What is finished and not out yet stands first, as "The next version", until it gets its number.

## 0.15.0 (2026-12-31)

**The browser asks much less of your computer, and looks the same.** This one is for whoever has a small laptop, or an old one.

- **Windows over a page no longer slow it down.** As long as one of our windows, the menu or the search lay over a page, the graphics card drew all of it anew for every movement, even when only the caret blinked. Now the page stays as it is, and only the glass follows it. While you scroll that is a quarter to an eighth of the work, and nearly nothing while you only read. This part is for Windows and Linux; on a Mac it stays as it was for now.
- **The letters of a page stay as they are.** They used to get a little thinner whenever something opened over them.
- **A page that you have left rests.** One with something that moves kept the computer busy from behind the arrow, for up to half an hour. The original Firefox does that too.
- **Less memory.** What the graphics card needs no more is given back after three seconds, as far as its driver lets go of it. On a 4K screen a few windows and the menu used to take more than 400 MB of it for a while, and now less than 100. And two to four pages stay ready behind the arrows, depending on the memory of your computer, instead of up to eight.
- **The settings, the menu and the box open faster,** and a letter that you type into the box shows sooner.
- **Which page is it?** Type "memory" into the box and choose "What slows the browser down", or press Shift and Esc. It says for each page and each extension how much memory and how much of the processor it takes.
- The blue dot that says that there is a new version stands on our picture again. On a Mac, and for whoever has put something beside the name of the browser, it stood nearly on the name.

We have measured this with a computer that played a slow one, and not on a small laptop yet. If the browser drags on yours, tell us which one it is.

### Στα ελληνικά

**Ο browser ζητά πολύ λιγότερα από τον υπολογιστή σας, και δείχνει ακριβώς ίδιος.** Αυτή η έκδοση είναι για όποιον έχει μικρό ή παλιό laptop.

- **Τα παράθυρα πάνω από μια σελίδα δεν την κάνουν πια αργή.** Όσο υπήρχε πάνω της ένα παράθυρό μας, το μενού ή η αναζήτηση, η κάρτα γραφικών τα ζωγράφιζε όλα από την αρχή σε κάθε κίνηση, ακόμη και όταν απλώς αναβόσβηνε ο δρομέας. Τώρα η σελίδα μένει όπως είναι, και μόνο το τζάμι την ακολουθεί. Όσο κυλάτε, η δουλειά είναι από το ένα τέταρτο ως το ένα όγδοο, και όσο διαβάζετε σχεδόν καμία. Αυτό είναι για Windows και Linux· στα Mac μένει προς το παρόν όπως ήταν.
- **Τα γράμματα της σελίδας μένουν ίδια.** Μέχρι τώρα λέπταιναν λίγο κάθε φορά που άνοιγε κάτι από πάνω.
- **Μια σελίδα που αφήσατε ξεκουράζεται.** Αν είχε κάτι που κουνιέται, κρατούσε τον υπολογιστή απασχολημένο πίσω από το βελάκι, ως και μισή ώρα. Το κάνει και ο αυθεντικός Firefox.
- **Λιγότερη μνήμη.** Ό,τι δεν χρειάζεται πια η κάρτα γραφικών επιστρέφεται μετά από τρία δευτερόλεπτα, όσο το επιτρέπει ο οδηγός της. Σε οθόνη 4K, μερικά παράθυρα και το μενού έπιαναν για κάποια ώρα πάνω από 400 MB της, και τώρα κάτω από 100. Και πίσω από τα βελάκια μένουν έτοιμες δύο ως τέσσερις σελίδες, ανάλογα με τη μνήμη του υπολογιστή, αντί για ως και οκτώ.
- **Οι ρυθμίσεις, το μενού και το κουτί ανοίγουν πιο γρήγορα,** και το γράμμα που γράφετε στο κουτί φαίνεται νωρίτερα.
- **Ποια σελίδα φταίει;** Γράψτε «μνήμη» στο κουτί και διαλέξτε «Τι βαραίνει τον browser», ή πατήστε Shift και Esc. Λέει για κάθε σελίδα και κάθε επέκταση πόση μνήμη και πόσο επεξεργαστή παίρνει.
- Η μπλε κουκκίδα που λέει ότι υπάρχει νέα έκδοση μένει πάνω στην εικόνα μας. Σε Mac, και σε όποιον έχει βάλει κάτι δίπλα στο όνομα του browser, έπεφτε σχεδόν πάνω στο όνομα.

Αυτά τα μετρήσαμε με υπολογιστή που έκανε τον αργό, και όχι ακόμη σε μικρό laptop. Αν ο browser σέρνεται στο δικό σας, πείτε μας ποιο είναι.

## 0.14.1 (2026-12-30)

**This one is for Macs and Linux.** Nothing changes on Windows, so 0.14.0 stays the newest there.

- **Mac and Linux:** whoever moved the browser into another folder found it empty, as if it was new: no favourites, no passwords. Nothing was lost, but the browser did not look where it was. Now it always goes on with what was used last.
- **Mac:** whoever opens the browser right out of the disk image is asked whether it should go into "Applications". Without that it could never get a new version. The window of the disk image shows with an arrow where the browser goes.
- **Mac:** if you have kept a card or connected a cloud, your Mac can ask once for the password of its keychain after this version. After that it does not ask again, whichever version comes.
- **Mac:** your Mac asks once more whether the browser may use your camera, your microphone and your screen. That still happens after every new version.

### Στα ελληνικά

**Αυτή η έκδοση είναι για Mac και Linux.** Στα Windows δεν αλλάζει τίποτα, και εκεί η νεότερη μένει η 0.14.0.

- **Mac και Linux:** όποιος μετακινούσε τον browser σε άλλον φάκελο τον έβρισκε άδειο, σαν καινούριο: χωρίς αγαπημένα και κωδικούς. Δεν είχε χαθεί τίποτα, αλλά ο browser δεν κοιτούσε εκεί που ήταν. Τώρα συνεχίζει πάντα με ό,τι χρησιμοποιήθηκε τελευταίο.
- **Mac:** όποιος ανοίγει τον browser κατευθείαν μέσα από το αρχείο `.dmg` ερωτάται αν θέλει να μπει στις «Εφαρμογές». Χωρίς αυτό δεν θα έπαιρνε ποτέ νέα έκδοση. Και το παράθυρο του αρχείου δείχνει με ένα βέλος πού μπαίνει ο browser.
- **Mac:** αν έχετε κρατήσει κάρτα ή έχετε συνδέσει ένα cloud, μετά από αυτή την έκδοση το Mac μπορεί να ζητήσει μία φορά τον κωδικό της Κλειδοθήκης του. Μετά δεν ξαναρωτά, όποια έκδοση κι αν έρθει.
- **Mac:** το Mac ξαναρωτά αν ο browser μπορεί να χρησιμοποιεί την κάμερα, το μικρόφωνο και την οθόνη σας. Αυτό γίνεται ακόμη μετά από κάθε νέα έκδοση.

## 0.14.0 (2026-12-30)

**Colur now runs on Macs and on Linux, too.** It is the same browser with the same windows, and new versions come there as well. So far only our own tests have used it there, so tell us what goes wrong.

- **Mac:** macOS 10.15 (Catalina) or newer, with a processor of Apple or of Intel, in one file. The three buttons of a window stand where a Mac has them, and the keys are those of Chrome for a Mac.
- **Linux:** a package for Ubuntu, Mint and Debian, and an archive for every other Linux, 64 bit.
- **Old Macs:** the browser draws with OpenGL there, asks for lighter videos when the computer does not keep up, and sends less when you share your screen. We have not had a real old Mac to try that on. If you have one, tell us how YouTube and calls go, and which Mac it is.
- **What needs Windows:** passwords in other programs, keys for SSH, and the same favourites here and in Chrome.
- After a new version a Mac asks once more whether the browser may use your camera, your microphone and your screen, because Apple has not signed it.

**On every system**

- When a site makes a passkey and signs you in with it right away, the browser asks you about both. Until now the site was refused the second one.
- On the whole screen (F11) with "Hide the bars" off, the sides that hide until the mouse goes there now stay hidden. Until now all of them came into sight.
- Pressing the large button of a video twice plays it, however slow the double click of your system is. Until now, with a slow one, the video stopped and filled the whole screen.

### Στα ελληνικά

**Το Colur παίζει πια και σε Mac και σε Linux.** Είναι ο ίδιος browser με τα ίδια παράθυρα, και οι νέες εκδόσεις έρχονται και εκεί. Ως τώρα το έχουν χρησιμοποιήσει εκεί μόνο οι δικές μας αυτόματες δοκιμές, γι' αυτό πείτε μας αν κάτι πάει στραβά.

- **Mac:** macOS 10.15 (Catalina) ή νεότερο, με επεξεργαστή Apple ή Intel, σε ένα αρχείο. Τα τρία κουμπιά του παραθύρου είναι εκεί που τα έχει κάθε Mac, και τα πλήκτρα είναι αυτά του Chrome για Mac.
- **Linux:** πακέτο για Ubuntu, Mint και Debian, και ένα συμπιεσμένο αρχείο για κάθε άλλο Linux, 64 bit.
- **Παλιά Mac:** ο browser ζωγραφίζει εκεί με OpenGL, ζητά πιο ελαφριά βίντεο όταν ο υπολογιστής δεν προλαβαίνει, και στέλνει λιγότερα όταν μοιράζεστε την οθόνη σας. Δεν είχαμε αληθινό παλιό Mac για να το δοκιμάσουμε. Αν έχετε, πείτε μας πώς πάνε το YouTube και οι κλήσεις, και ποιο Mac είναι.
- **Τι θέλει Windows:** οι κωδικοί σε άλλα προγράμματα, τα κλειδιά για SSH, και τα ίδια αγαπημένα εδώ και στον Chrome.
- Μετά από κάθε νέα έκδοση το Mac ξαναρωτά αν ο browser μπορεί να χρησιμοποιεί την κάμερα, το μικρόφωνο και την οθόνη σας, γιατί δεν έχει υπογραφή της Apple.

**Σε όλα τα συστήματα**

- Όταν μια σελίδα φτιάχνει passkey και σας συνδέει αμέσως με αυτό, ο browser σας ρωτά και για τα δύο. Μέχρι τώρα αρνιόταν στη σελίδα το δεύτερο.
- Στην πλήρη οθόνη (F11), με σβηστό το «Να κρύβονται οι μπάρες», όσες πλευρές κρύβονται ώσπου να πάει εκεί το ποντίκι μένουν πια κρυμμένες. Μέχρι τώρα φαίνονταν όλες.
- Το διπλό πάτημα στο μεγάλο κουμπί ενός βίντεο το παίζει, όσο αργό διπλό κλικ κι αν έχετε στο σύστημά σας. Μέχρι τώρα, με αργό διπλό κλικ, το βίντεο σταματούσε και γέμιζε όλη την οθόνη.

## 0.13.3 (2026-12-29)

**The box does sums.** Press Ctrl K and type 12*7, and the line below says = 84. It changes while you type, and Enter copies the number. Until now that line only said "undefined".

### Στα ελληνικά

**Το κουτί κάνει πράξεις.** Πατήστε Ctrl K και γράψτε 12*7, και η γραμμή από κάτω λέει = 84. Αλλάζει όσο γράφετε, και το Enter αντιγράφει τον αριθμό. Μέχρι τώρα εκείνη η γραμμή έγραφε μόνο «undefined».

## 0.13.2 (2026-12-29)

**If your browser fetches 0.13.1 again and again, this one ends it.** The number inside of 0.13.1 was not the one that we had given out with it, so it took itself for an older version. Now each version has one number everywhere, and the browser never takes the one that it has for a new one.

- When a page asks to see your screen, the question says what that means: the others see whatever it shows, also messages that come in.
- On the whole screen (F11), whoever keeps the bars in sight now has them beside the page. Until now they lay over it.

### Στα ελληνικά

**Αν ο browser σας κατεβάζει ξανά και ξανά την 0.13.1, αυτή η έκδοση το σταματά.** Ο αριθμός μέσα στην 0.13.1 δεν ήταν αυτός που είχαμε ανακοινώσει, κι έτσι νόμιζε ότι ήταν παλιότερη. Τώρα κάθε έκδοση έχει παντού τον ίδιο αριθμό, και ο browser δεν παίρνει ποτέ για καινούρια αυτήν που έχει ήδη.

- Όταν μια σελίδα ζητά να δει την οθόνη σας, η ερώτηση λέει τι σημαίνει αυτό: οι άλλοι βλέπουν ό,τι δείχνει, ακόμα και μηνύματα που έρχονται.
- Στην πλήρη οθόνη (F11), όποιος κρατάει τις μπάρες στη θέση τους τις έχει πια δίπλα στη σελίδα. Μέχρι τώρα τη σκέπαζαν.

## 0.13.1 (2026-12-29)

New versions no longer wait for the right moment. The browser looks for them every quarter of an hour for as long as it is open, and says so at once.

- **One card at the bottom of the page**, from the first moment on: first how much of the new version is here, then "Update now" and "Later". It comes whatever you are doing, also while something plays, while you write or when many pages are open. It never takes the keyboard away from you, and nothing closes before you press.
- **"Update now"** closes the browser and opens it again with all your pages. If somebody else here has theirs open too, that one closes for a moment and comes back by itself. Until now it could only look for a new version after everybody else had closed theirs.
- After "Later" it asks again four hours later. Whoever closes the browser meanwhile has the new version the next time.
- If a new version does not come in, the browser tries again by itself, and then tells you where to get it. Until now one that got stuck could keep all later ones away.
- A browser that forgets everything when it closes is no longer closed for the update of somebody else.

**Passwords from 1Password, Bitwarden or KeePass**
- When the file has been read and your passwords here are still locked, the window says whose password it wants: the main password that you made in Colur, not the one of the other program. A file from 1Password has none of its own.

The version that you have now still brings this one in the old way. If you do not want to wait for it, open the settings, "Version and help".

### Στα ελληνικά

Οι νέες εκδόσεις δεν περιμένουν πια την κατάλληλη στιγμή. Όσο είναι ανοιχτός, ο browser ψάχνει για νέα έκδοση κάθε τέταρτο, και σας το λέει αμέσως.

- **Μία κάρτα στο κάτω μέρος της σελίδας**, από την πρώτη στιγμή: πρώτα πόσο έχει κατέβει, μετά «Ενημέρωση τώρα» και «Αργότερα». Βγαίνει ό,τι κι αν κάνετε, και όσο παίζει κάτι, όσο γράφετε ή με πολλές σελίδες ανοιχτές. Δεν σας παίρνει ποτέ το πληκτρολόγιο, και τίποτα δεν κλείνει αν δεν το πατήσετε.
- Το **«Ενημέρωση τώρα»** κλείνει τον browser και τον ανοίγει ξανά, με όλες τις σελίδες σας. Αν έχει ανοιχτό τον δικό του και κάποιος άλλος εδώ, κλείνει για λίγο κι εκείνος και ανοίγει μόνος του. Μέχρι τώρα, για να ψάξει, έπρεπε πρώτα να κλείσουν όλοι οι άλλοι.
- Μετά το «Αργότερα» σας ρωτά ξανά σε τέσσερις ώρες. Όποιος κλείσει στο μεταξύ τον browser έχει τη νέα έκδοση την επόμενη φορά.
- Αν μια νέα έκδοση δεν μπει, ο browser δοκιμάζει ξανά μόνος του, και μετά σας λέει από πού να την πάρετε. Μέχρι τώρα, μία που κολλούσε μπορούσε να κρατήσει έξω και όλες τις επόμενες.
- Ένας browser που ξεχνά τα πάντα όταν κλείνει δεν κλείνει πια για την ενημέρωση κάποιου άλλου.

**Κωδικοί από το 1Password, το Bitwarden ή το KeePass**
- Όταν το αρχείο διαβαστεί και οι κωδικοί σας εδώ είναι ακόμη κλειδωμένοι, το παράθυρο λέει ποιον κωδικό θέλει: τον κύριο κωδικό που φτιάξατε στον Colur, όχι εκείνον του άλλου προγράμματος. Το αρχείο του 1Password δεν έχει δικό του κωδικό.

Αυτή η έκδοση έρχεται ακόμη με τον παλιό τρόπο. Αν δεν θέλετε να περιμένετε, ανοίξτε στις Ρυθμίσεις το «Έκδοση και βοήθεια».

## 0.13.0 (2026-12-29)

A password manager with everything in it. If you do not use the locked file for your passwords yet, you find it in the settings, under "Passwords", and the setup guide now asks about it too.

**At the fields of pages**
- **Cards and addresses** fill in a form with one press, also the three digits on the back of a card. The ones that the browser had move into the locked file, too.
- **One-time codes** are offered right where a page asks for them. In other programs, press Ctrl Enter in the small window.
- **Square codes:** when a site shows one for your phone, read it from the page, from a picture or from the clipboard. The one with which Google Authenticator hands over all of your accounts works, too.

**Nothing gets lost**
- **Older copies:** see what was deleted or changed since then, and bring back one thing or all of it.
- When Google Drive, OneDrive or Dropbox keep two files because two devices wrote at the same moment, both become one again.

**They are yours**
- **Export** everything, as a locked copy, for another password manager, or as a table for any browser.
- **Give one thing to somebody else** in a small locked file with a password of its own.

**Quicker**
- Favourites, tags, and a search that also finds what stands in your notes.
- Other keys than Ctrl Shift Space, if you like, and a bin that you can empty.
- People that you kept in 1Password or Bitwarden come over as addresses for forms.

### Στα ελληνικά

Ένας διαχειριστής κωδικών με όλα μέσα. Αν δεν έχετε ακόμη τους κωδικούς σας στο κλειδωμένο αρχείο, θα το βρείτε στις Ρυθμίσεις, στους «Κωδικούς», και το προτείνει πια και ο οδηγός.

**Στα πεδία των σελίδων**
- **Κάρτες και διευθύνσεις** συμπληρώνουν μια φόρμα με ένα πάτημα, και τα τρία ψηφία πίσω από την κάρτα. Όσες θυμόταν ο browser μπαίνουν κι αυτές στο κλειδωμένο αρχείο.
- **Κωδικοί μίας χρήσης:** σας προτείνονται εκεί που τους ζητά η σελίδα. Σε άλλα προγράμματα πατάτε Ctrl Enter στο μικρό παράθυρο.
- **Τετράγωνοι κωδικοί (QR):** όταν μια σελίδα δείχνει έναν για το κινητό, τον διαβάζετε από τη σελίδα, από εικόνα ή από το πρόχειρο. Και αυτόν με τον οποίο το Google Authenticator δίνει όλους τους λογαριασμούς σας μαζί.

**Δεν χάνεται τίποτα**
- **Παλιότερα αντίγραφα:** βλέπετε τι σβήστηκε ή άλλαξε από τότε, και φέρνετε πίσω ένα ή όλα.
- Όταν το Google Drive, το OneDrive ή το Dropbox κρατά δύο αρχεία, επειδή δύο συσκευές έγραψαν την ίδια στιγμή, γίνονται πάλι ένα.

**Είναι δικοί σας**
- **Εξαγωγή** όλων, ως κλειδωμένο αντίγραφο, για άλλον διαχειριστή κωδικών, ή ως πίνακας για κάθε browser.
- **Δίνετε έναν κωδικό σε κάποιον** μέσα σε ένα μικρό κλειδωμένο αρχείο, με δικό του κωδικό.

**Πιο γρήγορα**
- Αγαπημένα, ετικέτες, και αναζήτηση που βρίσκει και ό,τι γράφουν οι σημειώσεις σας.
- Άλλα πλήκτρα αντί για Ctrl Shift Space, αν θέλετε, και κάδος που αδειάζει.
- Οι άνθρωποι που είχατε στο 1Password ή στο Bitwarden έρχονται ως διευθύνσεις για φόρμες.

## 0.12.0 (2026-12-29)

For computers that are not new any more.

**Lighter by itself**
- When no graphics card can draw the windows, the browser leaves out the glass by itself. It costs the most then.
- An old computer asks websites for videos in a form that is easier to play. "Videos" in the settings has three steps: as the computer can, light, and all.
- When you share your screen in a call and nothing moves on it, almost nothing has to be sent. On a weak computer the picture is smaller too. "Video calls" in the settings has the same three steps.
- Whoever types fast and presses Enter at once looks for all of the words, also when the computer cannot keep up.

**Mended**
- Ctrl Alt R closed the whole browser and opened it again, without asking. Those keys came from a tool of Mozilla for programmers, and do nothing any more.
- Whoever saved several passwords in the locked file and closed the browser at once could lose the last ones. And what is cut off in the middle of saving, by a slow drive or because the light goes out, is there again the next time.

### Στα ελληνικά

Για υπολογιστές που δεν είναι πια καινούριοι.

**Πιο ελαφρύς, μόνος του**
- Όταν καμία κάρτα γραφικών δεν μπορεί να ζωγραφίσει τα παράθυρα, ο browser αφήνει μόνος του έξω το γυαλί. Τότε είναι που κοστίζει πιο πολύ.
- Ένας παλιός υπολογιστής ζητά από τις σελίδες βίντεο σε μορφή που παίζει πιο εύκολα. Στις ρυθμίσεις, το «Βίντεο» έχει τρία σκαλιά: όπως μπορεί ο υπολογιστής, ελαφριά, και όλα.
- Όταν μοιράζεστε την οθόνη σας σε κλήση και δεν κινείται τίποτα, δεν στέλνεται σχεδόν τίποτα. Σε αδύναμο υπολογιστή μικραίνει και η εικόνα. Οι «Βιντεοκλήσεις» στις ρυθμίσεις έχουν τα ίδια τρία σκαλιά.
- Όποιος γράφει γρήγορα και πατά αμέσως Enter ψάχνει όλες τις λέξεις, και όταν ο υπολογιστής δεν προλαβαίνει.

**Διορθώθηκε**
- Τα πλήκτρα Ctrl Alt R έκλειναν όλο τον browser και τον άνοιγαν ξανά, χωρίς ερώτηση. Ήταν από ένα εργαλείο της Mozilla για προγραμματιστές, και δεν κάνουν πια τίποτα.
- Όποιος αποθήκευε πολλούς κωδικούς στο κλειδωμένο αρχείο και έκλεινε αμέσως τον browser μπορούσε να χάσει τους τελευταίους. Και ό,τι κοπεί στη μέση της αποθήκευσης, από έναν αργό δίσκο ή από διακοπή ρεύματος, βρίσκεται εκεί την επόμενη φορά.

## 0.11.0 (2026-12-29)

The browser as you want it. Whoever changes nothing sees what they saw before.

**Arrange the browser**
- Press the right button on an empty place of the window and choose "Arrange the browser". Then drag each part to where you want it: above, below, left, right, or on a small bar over the page. Every step can be undone, and it works with the keyboard alone too.
- Six arrangements are ready. With "All at the side" everything stands in one column and the page reaches the top of the window. With "Only the page" all of that waits until your mouse comes to the side.
- What the browser can do, your extensions, single pages, folders of favourites, a clock: each can be a button wherever you like.
- Any side can hide until the mouse goes there. Alt Shift H hides everything around the page, and brings it back.
- Keep arrangements under a name, or save one as a file for somebody else. There is nothing about you in it.
- Even without the address you always see whose page it is, as soon as it matters.

**Essentials and pinned pages**
- Pages that are always there, as tiles or as lines with names, in every window. Each opens at its own place, and leads back to its own address with one press.

**Your home page**
- Move the greeting, the clock, the search field, your places and the rest, also beside each other. Choose how wide the page is and how much it shows, and add any folder of favourites.

**The look**
- Size, corners, room around the page, letters, how much shows through, and a second colour around the page for a theme of your own. Whoever knows CSS can write rules of their own.

**Less of what you do not need**
- "What the browser has" in the settings has a switch for passwords, the phone, people, the Mozilla account, translation, reading and more. "Only the basics" switches all of them off with one press. Nothing of yours is deleted.
- Choose what the menu and the lists of the right button show, and in which order.

**New versions by themselves**
- From this version on the browser fetches the next ones itself. It asks this page once a day, takes only what is signed with our key, and asks you for the moment to change over. If you have 0.10.0, download this one by hand, for the last time.
- The code is open source now: anybody may use it, change it and pass it on, under the Mozilla Public License 2.0.

**Mended**
- If you keep your passwords in the locked file, please take this version. A malicious website could open a small window at the very moment in which you typed your main password, and read it there. Now nothing that a website brings up hears a key until you press in it yourself.

### Στα ελληνικά

Ο browser όπως τον θέλετε εσείς. Αν δεν αλλάξετε τίποτα, όλα μένουν όπως ήταν.

**Στήσιμο του browser**
- Δεξί κλικ σε ένα άδειο σημείο του παραθύρου και «Στήσιμο του browser». Μετά σέρνετε κάθε κομμάτι όπου θέλετε: επάνω, κάτω, αριστερά, δεξιά, ή σε μια μικρή μπάρα πάνω στη σελίδα. Κάθε βήμα αναιρείται, και όλα γίνονται και μόνο με το πληκτρολόγιο.
- Έξι στησίματα είναι έτοιμα. Στο «Όλα στο πλάι» όλα είναι σε μία στήλη και η σελίδα φτάνει ως την κορυφή. Στο «Μόνο η σελίδα» όλα περιμένουν ώσπου να πάει το ποντίκι στην άκρη.
- Ό,τι κάνει ο browser, τα πρόσθετά σας, μια σελίδα, ένας φάκελος αγαπημένων, ένα ρολόι: το καθένα μπορεί να γίνει κουμπί, όπου θέλετε.
- Όποια πλευρά θέλετε κρύβεται ώσπου να πάει εκεί το ποντίκι. Το Alt Shift H κρύβει όσα είναι γύρω από τη σελίδα και τα φέρνει πίσω.
- Κρατάτε στησίματα με όνομα, ή αποθηκεύετε ένα σε αρχείο για κάποιον άλλον. Δεν έχει μέσα τίποτα για εσάς.
- Και χωρίς τη διεύθυνση βλέπετε τίνος είναι η σελίδα, κάθε φορά που έχει σημασία.

**Απαραίτητες και καρφιτσωμένες**
- Σελίδες που είναι πάντα εκεί, ως πλακάκια ή ως γραμμές με όνομα, σε κάθε παράθυρο. Η καθεμία ανοίγει στη θέση της, και με ένα πάτημα γυρίζει στη δική της διεύθυνση.

**Η αρχική σας σελίδα**
- Μετακινείτε χαιρετισμό, ρολόι, πεδίο αναζήτησης, τα μέρη σας και τα υπόλοιπα, και το ένα δίπλα στο άλλο. Διαλέγετε πόσο φαρδιά είναι και πόσα δείχνει, και βάζετε όποιον φάκελο αγαπημένων θέλετε.

**Η εμφάνιση**
- Μέγεθος, γωνίες, κενό γύρω από τη σελίδα, γράμματα, διαφάνεια, και δεύτερο χρώμα γύρω από τη σελίδα για ένα δικό σας θέμα. Όποιος ξέρει CSS γράφει και δικούς του κανόνες.

**Λιγότερα από όσα δεν χρειάζεστε**
- Στις ρυθμίσεις, το «Τι έχει ο browser» έχει διακόπτη για κωδικούς, κινητό, άτομα, λογαριασμό Mozilla, μετάφραση, ανάγνωση και άλλα. Το «Μόνο τα βασικά» τα κλείνει όλα με ένα πάτημα. Τίποτα δικό σας δεν σβήνεται.
- Διαλέγετε τι δείχνουν το μενού και οι λίστες του δεξιού κλικ, και με ποια σειρά.

**Οι νέες εκδόσεις έρχονται μόνες τους**
- Από αυτή την έκδοση και μετά ο browser φέρνει μόνος του τις επόμενες. Ρωτά μία φορά τη μέρα αυτή τη σελίδα, δέχεται μόνο ό,τι έχει τη δική μας υπογραφή, και σας ρωτά πότε να αλλάξει. Αν έχετε τη 0.10.0, κατεβάστε αυτή την έκδοση με το χέρι, για τελευταία φορά.
- Ο κώδικας είναι πια ανοιχτός: καθένας μπορεί να τον χρησιμοποιήσει, να τον αλλάξει και να τον δώσει παρακάτω, με την άδεια Mozilla Public License 2.0.

**Διορθώθηκε**
- Αν έχετε τους κωδικούς σας στο κλειδωμένο αρχείο, πάρτε αυτή την έκδοση. Μια κακόβουλη σελίδα μπορούσε να ανοίξει ένα μικρό παράθυρο ακριβώς τη στιγμή που γράφατε τον κύριο κωδικό σας, και να τον διαβάσει. Τώρα ό,τι κι αν ανοίξει μια σελίδα δεν ακούει κανένα πλήκτρο, μέχρι να πατήσετε εσείς μέσα του.

## 0.10.0 (2026-12-29)

The first version that everybody can download. It is still young: keep the browser that you have beside it for a while.

**Your home page, your way**
- Fifteen drawings, among them a sky with balloons, an island and a city. Change how high they go, how large, how strong and in which colour, choose what is in them, and pull the moon, the kite or the boat to where you want it.
- Your own photographs, as many as sixty, one after the other: with each new page, every few minutes, or every day.
- New photographs by themselves, as on the lock screen of Windows. They come from Wikimedia Commons, for free, and each says who has taken it. Nobody is asked for any before you choose this.
- The usual theme has a drawing now, like all the others, and the guide asks for the theme and the picture.

**Passwords for the whole computer**
- All of your passwords move in, also when one site has several addresses.
- "Saved" is only said when it is true. If your passwords were locked at that moment, one press saves it after all.
- What another device changes in your file shows here at once, and what you were writing is not lost when the passwords lock.
- Forgotten the main password? There is a page with what can still help. If your finger, your face or your PIN opens the passwords, you can choose a new one with that.
- Fields of your own, files beside an entry, and new passwords as long as you like, or made of words.

**Mended**
- The line around a maximised window no longer loses its top while the menu is open.

**Good to know**
- New versions do not come by themselves yet. "Version and help" in the settings leads to this page.

### Στα ελληνικά

Η πρώτη έκδοση που μπορεί να κατεβάσει ο καθένας. Είναι ακόμη νέα: κρατήστε για λίγο δίπλα της και τον browser που έχετε.

**Η αρχική όπως τη θέλετε**
- Δεκαπέντε ζωγραφιές, όπως ουρανός με αερόστατα, νησί και πόλη. Αλλάζετε ύψος, μέγεθος, ένταση και χρώμα, διαλέγετε τι έχουν μέσα, και σέρνετε το φεγγάρι, τον χαρταετό ή το καραβάκι όπου θέλετε.
- Δικές σας φωτογραφίες, μέχρι εξήντα, η μία μετά την άλλη: σε κάθε νέα σελίδα, κάθε λίγα λεπτά ή κάθε μέρα.
- Νέες φωτογραφίες που έρχονται μόνες τους, όπως στην οθόνη κλειδώματος των Windows. Έρχονται δωρεάν από το Wikimedia Commons, και η καθεμία γράφει ποιος την τράβηξε. Πριν το διαλέξετε εσείς, δεν ζητιέται τίποτα από πουθενά.
- Το συνηθισμένο θέμα έχει πια κι αυτό τη δική του ζωγραφιά, και ο οδηγός ρωτά για το θέμα και την εικόνα.

**Κωδικοί για όλο τον υπολογιστή**
- Έρχονται όλοι οι κωδικοί σας, και όταν μία σελίδα έχει πολλές διευθύνσεις.
- Το «αποθηκεύτηκε» λέγεται μόνο όταν είναι αλήθεια. Αν ήταν κλειδωμένοι εκείνη τη στιγμή, αποθηκεύεται με ένα πάτημα.
- Ό,τι αλλάζει στο αρχείο σας μια άλλη συσκευή φαίνεται εδώ αμέσως, και ό,τι γράφατε δεν χάνεται όταν κλειδώσουν.
- Ξεχάσατε τον κύριο κωδικό; Μια σελίδα δείχνει τι μπορεί ακόμη να βοηθήσει. Αν τους ανοίγετε με το δάχτυλο, το πρόσωπο ή το PIN, βάζετε με αυτό καινούριο.
- Δικά σας πεδία, αρχεία δίπλα σε μια καταχώριση, και νέοι κωδικοί όσο μεγάλοι θέλετε, ή με λέξεις.

**Διορθώθηκε**
- Η γραμμή γύρω από το μεγιστοποιημένο παράθυρο δεν χάνει πια το πάνω μέρος της όταν ανοίγει το μενού.

**Καλό είναι να ξέρετε**
- Οι νέες εκδόσεις δεν έρχονται ακόμη μόνες τους. Από τις Ρυθμίσεις, «Έκδοση και βοήθεια», φτάνετε σε αυτή τη σελίδα.
