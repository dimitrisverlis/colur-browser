#include "words.h"

#include <windows.h>

#include <cstdio>

#include "brand.h"

namespace {

std::wstring Number(double value, int places) {
  wchar_t plain[32], shown[32];
  swprintf_s(plain, L"%.*f", places, value);
  wchar_t point[4], group[4];
  GetLocaleInfoEx(Language() == std::wstring(L"el") ? L"el-GR" : L"en-US", LOCALE_SDECIMAL, point, 4);
  GetLocaleInfoEx(Language() == std::wstring(L"el") ? L"el-GR" : L"en-US", LOCALE_STHOUSAND, group, 4);
  const NUMBERFMTW how{static_cast<UINT>(places), 0, 3, point, group, 1};
  return GetNumberFormatEx(LOCALE_NAME_INVARIANT, 0, plain, &how, shown, 32) ? shown : plain;
}

std::wstring Size(unsigned long long bytes) {
  const double mega = static_cast<double>(bytes) / (1 << 20);
  return mega < 1000 ? Number(mega, 0) + L" MB" : Number(mega / 1024, mega < 10240 ? 1 : 0) + L" GB";
}

const Words GREEK = {
    L"Εγκατάσταση του " BRAND,
    L"Απεγκατάσταση του " BRAND,

    L"Ένας εύκολος και ήσυχος browser, στα ελληνικά. Πατήστε «Εγκατάσταση» και σε λίγο θα ανοίξει.",
    L"Έχετε ήδη μια παλιότερη έκδοση. Οι σελίδες, οι κωδικοί και οι ρυθμίσεις σας μένουν όπως είναι.",
    L"Αυτή η έκδοση υπάρχει ήδη στον υπολογιστή. Αν κάτι δεν δουλεύει, εγκαταστήστε την ξανά. Δεν χάνεται τίποτα.",
    L"Έχετε ήδη νεότερη έκδοση στον υπολογιστή. Δεν χρειάζεται να κάνετε τίποτα.",
    L"Το " BRAND L" θα κλείσει για λίγο και θα ανοίξει ξανά με τις σελίδες σας. Τα ιδιωτικά παράθυρα δεν ανοίγουν ξανά.",
    L"Εγκατάσταση",
    L"Ενημέρωση",
    L"Εγκατάσταση ξανά",
    L"Άνοιγμα του " BRAND,
    L"Επιλογές",

    L"Εικονίδιο στην επιφάνεια εργασίας",
    L"Για όλους στον υπολογιστή",
    L"Τα Windows θα ζητήσουν άδεια διαχειριστή.",
    L"Φάκελος",
    L"Αλλαγή",
    L"Πίσω",
    [](unsigned long long needed, unsigned long long free) { return L"Χρειάζονται " + Size(needed) + L". Ελεύθερα στον δίσκο είναι " + Size(free) + L"."; },

    L"Εγκατάσταση…",
    L"Ενημέρωση…",
    L"Αντιγραφή των αρχείων",
    L"Κλείσιμο του " BRAND,
    L"Τελευταίες λεπτομέρειες",
    L"Πατήστε «Ναι» (ή «Yes») στο μήνυμα των Windows",
    {
        L"Τα βίντεο ανοίγουν και σε παράθυρο, πάνω από τη σελίδα που διαβάζετε.",
        L"Όταν μια σελίδα ρωτά για cookies, ο browser απαντά «όχι» για εσάς.",
        L"Ο browser διαβάζει τις σελίδες φωναχτά και τις μεταφράζει στα ελληνικά.",
        L"Με Ctrl K βρίσκετε σελίδες, ιστορικό και ρυθμίσεις.",
    },

    L"Έτοιμο",
    L"Το " BRAND L" ανοίγει…",

    {L"Το αρχείο δεν είναι ολόκληρο", L"Μάλλον η λήψη σταμάτησε στη μέση. Κατεβάστε το ξανά και ανοίξτε το καινούργιο."},
    {L"Δεν χωράει στον δίσκο", L"Αδειάστε λίγο χώρο και δοκιμάστε ξανά, ή διαλέξτε άλλον δίσκο στις επιλογές."},
    {L"Δεν χωράει στον δίσκο", L"Αδειάστε λίγο χώρο και δοκιμάστε ξανά."},
    {L"Το " BRAND L" είναι ακόμη ανοιχτό", L"Κλείστε όλα τα παράθυρά του και δοκιμάστε ξανά. Αν δεν βλέπετε κανένα, κάντε πρώτα επανεκκίνηση των Windows."},
    {L"Δεν δόθηκε η άδεια", L"Χωρίς αυτήν μπορεί να εγκατασταθεί μόνο για εσάς. Δουλεύει το ίδιο."},
    {L"Δεν γίνεται σε αυτόν τον φάκελο", L"Τα Windows δεν επιτρέπουν αλλαγές εκεί. Διαλέξτε άλλον φάκελο στις επιλογές."},
    {L"Δεν δόθηκε η άδεια", L"Το " BRAND L" είναι εδώ για όλους στον υπολογιστή και τα Windows ζητούν άδεια. Δοκιμάστε ξανά και πατήστε «Ναι» (ή «Yes») στο μήνυμά τους."},
    {L"Η εγκατάσταση δεν έγινε", L"Στον υπολογιστή σας δεν άλλαξε τίποτα. Δοκιμάστε ξανά. Αν γίνει το ίδιο, κάντε πρώτα επανεκκίνηση των Windows."},
    {L"Η εγκατάσταση δεν ολοκληρώθηκε", L"Δοκιμάστε ξανά. Αν γίνει το ίδιο, κάντε πρώτα επανεκκίνηση των Windows."},
    {L"Η απεγκατάσταση δεν έγινε", L"Κάντε επανεκκίνηση των Windows και δοκιμάστε ξανά."},
    L"Δοκιμή ξανά",
    L"Μόνο για εμένα",
    L"Κλείσιμο",
    L"Για όποιον σας βοηθήσει: ",

    L"Να αφαιρεθεί το " BRAND L";",
    L"Τα αγαπημένα, οι κωδικοί και οι ρυθμίσεις σας μένουν στον υπολογιστή. Αν το βάλετε ξανά, θα τα βρείτε όλα.",
    L"Τα αγαπημένα, το ιστορικό, οι κωδικοί και οι ρυθμίσεις σας θα χαθούν για πάντα.",
    L" Μόνο το κλειδωμένο αρχείο με τους κωδικούς σας μένει εκεί που είναι.",
    L"Το " BRAND L" είναι ανοιχτό και θα κλείσει.",
    L"Διαγραφή και των δεδομένων μου",
    L"Δεν γίνεται αναίρεση.",
    L"Απεγκατάσταση",
    L"Άκυρο",
    L"Απεγκατάσταση…",
    L"Αφαίρεση των αρχείων",
    L"Το " BRAND L" αφαιρέθηκε",
    L"Τα δεδομένα σας έμειναν στον υπολογιστή, μήπως το ξαναβάλετε.",
    L"Διαγράφηκαν και τα δεδομένα σας.",

    L"Ελαχιστοποίηση",
    L"ναι",
    L"όχι",

    L"Σελίδες, αναζήτηση και email",
    L"Ιστοσελίδα",
    L"Έγγραφο PDF",
    L"Σύνδεσμος",
};

const Words ENGLISH = {
    L"Install " BRAND,
    L"Remove " BRAND,

    L"An easy, quiet browser. Press “Install” and it will open in a moment.",
    L"You already have an older version. Your pages, passwords and settings stay as they are.",
    L"This version is on the computer already. If something does not work, install it again. Nothing is lost.",
    L"You already have a newer version on this computer. There is nothing for you to do.",
    BRAND L" is open. It will close and open again with your pages. Private windows do not open again.",
    L"Install",
    L"Update",
    L"Install again",
    L"Open " BRAND,
    L"Options",

    L"Icon on the desktop",
    L"For everyone on this computer",
    L"Windows will ask for an administrator’s permission.",
    L"Folder",
    L"Change",
    L"Back",
    [](unsigned long long needed, unsigned long long free) { return L"It needs " + Size(needed) + L". " + Size(free) + L" are free on the disk."; },

    L"Installing…",
    L"Updating…",
    L"Copying the files",
    L"Closing " BRAND,
    L"Finishing",
    L"Press “Yes” in the message from Windows",
    {
        L"Videos can also open in a window, over the page you are reading.",
        L"When a page asks about cookies, the browser says “no” for you.",
        L"The browser reads pages aloud and translates them.",
        L"Ctrl K finds pages, history and settings.",
    },

    L"Ready",
    BRAND L" is opening…",

    {L"A part of this file is missing", L"The download probably stopped halfway. Download it again and open the new one."},
    {L"There is no room on the disk", L"Free some space and try again, or choose another disk in the options."},
    {L"There is no room on the disk", L"Free some space and try again."},
    {BRAND L" is still open", L"Close all its windows and try again. If you see none, restart Windows first."},
    {L"The permission was not given", L"Without it, it can be installed only for you. It works just the same."},
    {L"This folder cannot be used", L"Windows does not allow changes there. Choose another folder in the options."},
    {L"The permission was not given", BRAND L" is here for everyone on this computer, so Windows asks for permission. Try again and press “Yes” in its message."},
    {L"It was not installed", L"Nothing has changed on your computer. Please try again. If the same happens, restart Windows first."},
    {L"It was not finished", L"Please try again. If the same happens, restart Windows first."},
    {L"It was not removed", L"Restart Windows and try again."},
    L"Try again",
    L"Only for me",
    L"Close",
    L"For whoever helps you: ",

    L"Remove " BRAND L"?",
    L"Your favourites, passwords and settings stay on the computer. If you install it again, you will find them all.",
    L"Your favourites, history, passwords and settings will be gone for good.",
    L" Only your locked file with passwords stays where it is.",
    BRAND L" is open and will close.",
    L"Delete my data too",
    L"This cannot be undone.",
    L"Remove",
    L"Cancel",
    L"Removing…",
    L"Taking away the files",
    BRAND L" was removed",
    L"Your data stayed on the computer, in case you install it again.",
    L"Your data was deleted too.",

    L"Minimise",
    L"on",
    L"off",

    L"Pages, search and email",
    L"Web page",
    L"PDF document",
    L"Link",
};

const Words* spoken = nullptr;

}  // namespace

const Words& words() {
  if (!spoken) spoken = PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_GREEK || PRIMARYLANGID(LANGIDFROMLCID(GetUserDefaultLCID())) == LANG_GREEK ? &GREEK : &ENGLISH;
  return *spoken;
}

void Speak(const wchar_t* language) { spoken = wcscmp(language, L"el") ? &ENGLISH : &GREEK; }

const wchar_t* Language() { return &words() == &GREEK ? L"el" : L"en"; }
