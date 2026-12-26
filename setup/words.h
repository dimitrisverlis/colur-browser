// Every sentence of the installer, in Greek and in English.
#pragma once
#include <string>

struct Words {
  const wchar_t *installTitle, *removeTitle;

  // The first look
  const wchar_t *welcome, *older, *same, *newer, *isOpen;
  const wchar_t *install, *update, *again, *open, *options;

  // Options
  const wchar_t *desktop, *forAll, *forAllNote, *folder, *change, *back;
  std::wstring (*room)(unsigned long long needed, unsigned long long free);

  // While it works
  const wchar_t *installing, *updating, *unpack, *close, *finish, *asksWindows;
  const wchar_t *tips[4];

  // At the end
  const wchar_t *ready, *opening;

  // What can go wrong: a title, and what the person can do
  const wchar_t *damaged[2], *noRoom[2], *noRoomHere[2], *inUse[2], *noRight[2], *noRightOther[2], *noRightAll[2], *failed[2], *unfinished[2], *notRemoved[2];
  const wchar_t *retry, *onlyMe, *leave, *code;

  // Taking it away
  const wchar_t *askRemove, *staysHere, *goesToo, *keysStay, *closesNow, *alsoData, *alsoDataNote, *remove, *no, *removing, *takingAway, *removed, *stayed, *gone;

  // Buttons of the window
  const wchar_t *minimise, *yes, *notSo;

  // What Windows says about it
  const wchar_t *about, *webPage, *pdf, *link;
};

/** In the language of Windows. */
const Words& words();

/** Another one, by its name: "el" or "en". */
void Speak(const wchar_t* language);
const wchar_t* Language();
