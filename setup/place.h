// Where the browser lies on this computer, and what Windows knows about it.
#pragma once
#include <windows.h>

#include <string>

struct Place {
  std::wstring folder;  // without a stroke at its end
  /** For everybody who uses this computer. Only an administrator can do that. */
  bool isForAll = false;

  std::wstring Program() const;
  /** This program, as it lies beside the browser. */
  std::wstring Helper() const;
};

/** The same folder with the name under which Windows itself knows it: with the right capital letters and without links on the
 * way to it. The browser works out its number from this name (GetInstallHash), and what runs is found by it. */
std::wstring RealName(const std::wstring& folder);

/** A program that looks for viruses, or the search of Windows, can hold a file for a moment. */
template <typename Try>
bool Patiently(Try attempt, int times = 20) {
  for (int n = 0; n < times; n++) {
    if (attempt()) return true;
    Sleep(150);
  }
  return attempt();
}

/** Where it goes if nobody chooses anything else. */
Place UsualPlace(bool isForAll);

/** The one that is on this computer already: any, only one for everybody, or only the one in this folder. False when there is none. */
bool FindInstalled(Place& place, bool onlyForAll = false, const std::wstring& folder = L"");

/** Our own version of the browser in a folder, such as "1.2.0". Nothing for one from before we had our own numbers. */
std::wstring VersionIn(const std::wstring& folder);

/** Below 0 when the first is older, 0 when they are the same. */
int CompareVersions(const std::wstring& one, const std::wstring& other);

/** Tells Windows what this browser is, what it can open and how it is removed. Also after an update. */
bool Register(const Place& place);

/** Takes all of that back, but only what belongs to this place. Also what the browser itself noted about this copy. */
void Unregister(const Place& place);

/** An icon in the start menu, and one on the desktop if wanted. */
bool AddIcons(const Place& place, bool onDesktop);
void RemoveIcons(const Place& place);

/** Windows shows new icons and programs only when it is told to look. */
void TellWindows();
