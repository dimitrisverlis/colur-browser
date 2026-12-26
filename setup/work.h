// Putting the browser on this computer, and taking it away again. Nothing in here shows anything.
#pragma once
#include <functional>
#include <string>
#include <vector>

#include "place.h"

/** What can go wrong, as far as a person can do something about it. The numbers are also what the helper with the rights of
 * an administrator ends with. */
enum class Outcome { Done = 0, Stopped, Damaged, NoRoom, InUse, NoRight, Failed, Unfinished };

/** What is happening now. */
enum class Step { Unpack, Close, Finish };

/** Hears how far the work is, from 0 to 1. The answer false stops it, as long as that is possible. */
using Tell = std::function<bool(double, Step)>;

struct Wanted {
  Place place;
  bool hasIcon = true;
};

/** Whether a window of this browser is open. */
bool IsOpen(const Place& place);

/** The words with which each open browser wants to be started again. Several people can have their own one open, and the words name whose it
 * is. */
std::vector<std::wstring> LinesOfOpen(const Place& place);

/** The room that the browser needs while it is put there, and what is free, in bytes. */
uint64_t RoomNeeded();
uint64_t RoomIn(const std::wstring& folder);

/** A folder of its own: what somebody chose, or a new one in it when other things lie there. */
std::wstring OwnFolder(const std::wstring& chosen);

/** Whether files can be put there without the rights of an administrator. */
bool IsAllowed(const std::wstring& folder);

/** The new files first lie beside the old ones and take their place in one go, so at every moment there is one whole
 * browser. `detail` gets a number for whoever has to find out what happened. */
Outcome Install(const Wanted& wanted, const Tell& tell, std::wstring& detail);

/** Takes the browser away, but nothing that this person kept in it. */
Outcome Remove(const Place& place, const Tell& tell, std::wstring& detail);

/** Everything that this person kept in the browser. `keys` is what KeepKeys has given back before the browser went. The locked file with the
 * passwords stays where somebody has put it (keys/src/main.rs). */
std::wstring KeepKeys(const Place& place);
void RemoveData(const std::wstring& keys);

/** Whether somebody has such a file at all. */
bool HasKeys();

/** Removes a folder with everything in it, but never follows a link that leads somewhere else. */
bool RemoveTree(const std::wstring& folder);
