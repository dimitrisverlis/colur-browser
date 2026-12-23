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

/** Where it goes if nobody chooses anything else. */
Place UsualPlace(bool isForAll);

/** The one that is on this computer already. False when there is none. */
bool FindInstalled(Place& place);

/** The version of the browser in a folder, such as "153.9.0", or nothing. */
std::wstring VersionIn(const std::wstring& folder);

/** Below 0 when the first is older, 0 when they are the same. */
int CompareVersions(const std::wstring& one, const std::wstring& other);

/** Tells Windows what this browser is, what it can open and how it is removed. Also after an update. */
bool Register(const Place& place);

/** Takes all of that back, but only what belongs to this place. */
void Unregister(const Place& place);

/** An icon in the start menu, and one on the desktop if wanted. */
bool AddIcons(const Place& place, bool onDesktop);
void RemoveIcons(const Place& place);

/** Windows shows new icons and programs only when it is told to look. */
void TellWindows();
