#include "work.h"

#include <shlobj.h>
#include <tlhelp32.h>

#include <algorithm>
#include <fstream>
#include <vector>

#include "archive.h"
#include "brand.h"

namespace {

bool Exists(const std::wstring& file) { return GetFileAttributesW(file.c_str()) != INVALID_FILE_ATTRIBUTES; }

std::wstring ParentOf(const std::wstring& path) {
  const size_t at = path.find_last_of(L'\\');
  return at == std::wstring::npos ? L"" : path.substr(0, at);
}

std::wstring Known(REFKNOWNFOLDERID id) {
  PWSTR path = nullptr;
  const std::wstring found = SUCCEEDED(SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, nullptr, &path)) ? path : L"";
  CoTaskMemFree(path);
  return found;
}

/** What stands in a folder, without the two dots. */
std::vector<WIN32_FIND_DATAW> Inside(const std::wstring& folder) {
  std::vector<WIN32_FIND_DATAW> all;
  WIN32_FIND_DATAW found;
  const HANDLE search = FindFirstFileW((folder + L"\\*").c_str(), &found);
  if (search == INVALID_HANDLE_VALUE) return all;
  do {
    if (wcscmp(found.cFileName, L".") && wcscmp(found.cFileName, L"..")) all.push_back(found);
  } while (FindNextFileW(search, &found));
  FindClose(search);
  return all;
}

bool IsFolder(const WIN32_FIND_DATAW& one) { return one.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY; }
bool IsLink(const WIN32_FIND_DATAW& one) { return one.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT; }

/** A program that looks for viruses can hold a new file for a moment. */
template <typename Try>
bool Patiently(Try attempt, int times = 20) {
  for (int n = 0; n < times; n++) {
    if (attempt()) return true;
    Sleep(150);
  }
  return attempt();
}

/** Everything that runs out of this folder: the browser, and the processes that it has for its pages. */
std::vector<DWORD> RunningFrom(const std::wstring& folder) {
  std::vector<DWORD> all;
  const HANDLE list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  PROCESSENTRY32W one{sizeof(one)};
  for (BOOL is = Process32FirstW(list, &one); is; is = Process32NextW(list, &one)) {
    const HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, one.th32ProcessID);
    if (!process) continue;
    wchar_t path[32768];
    DWORD size = ARRAYSIZE(path);
    if (QueryFullProcessImageNameW(process, 0, path, &size) && !_wcsnicmp(path, (folder + L"\\").c_str(), folder.size() + 1)) all.push_back(one.th32ProcessID);
    CloseHandle(process);
  }
  CloseHandle(list);
  return all;
}

/** The windows of the browser that belong to these processes. */
std::vector<HWND> WindowsOf(const std::vector<DWORD>& processes) {
  struct Search {
    const std::vector<DWORD>& processes;
    std::vector<HWND> found;
  } search{processes, {}};
  EnumWindows(
      [](HWND window, LPARAM to) -> BOOL {
        auto& [processes, found] = *reinterpret_cast<Search*>(to);
        wchar_t kind[64];
        DWORD process = 0;
        GetWindowThreadProcessId(window, &process);
        if (GetClassNameW(window, kind, ARRAYSIZE(kind)) && !wcscmp(kind, L"MozillaWindowClass") && std::find(processes.begin(), processes.end(), process) != processes.end()) found.push_back(window);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&search));
  return search.found;
}

/** Everything that came with the browser, as its own list says ("precomplete", which also every update brings along). */
std::vector<std::wstring> OwnFiles(const std::wstring& folder) {
  std::vector<std::wstring> all;
  std::ifstream list((folder + L"\\precomplete").c_str());
  for (std::string line; std::getline(list, line);) {
    const size_t from = line.find('"'), to = line.rfind('"');
    if (line.rfind("remove ", 0) != 0 || from == to) continue;
    std::wstring file(line.begin() + from + 1, line.begin() + to);
    std::replace(file.begin(), file.end(), L'/', L'\\');
    if (file.find(L"..") == std::wstring::npos && file.find(L':') == std::wstring::npos) all.push_back(file);
  }
  return all;
}

/** Removes folders that have nothing in them any more, from the inside out. */
void RemoveEmpty(const std::wstring& folder) {
  for (const auto& one : Inside(folder)) if (IsFolder(one) && !IsLink(one)) RemoveEmpty(folder + L"\\" + one.cFileName);
  RemoveDirectoryW(folder.c_str());
}

/** Only what is ours goes. Whatever somebody else put into this folder stays there. */
void RemoveProgram(const std::wstring& folder) {
  for (const auto& file : OwnFiles(folder)) Patiently([&] { return DeleteFileW((folder + L"\\" + file).c_str()) || !Exists(folder + L"\\" + file); }, 4);
  for (const auto* name : {L"updates", L"updated", L"tobedeleted", L"uninstall"}) RemoveTree(folder + L"\\" + name);
  for (const auto* name : {L"precomplete", L"removed-files", L"install.log", L"installation_telemetry.json", L"active-update.xml", L"updates.xml", L"update-settings.ini", L"defaults\\pref\\channel-prefs.js"}) DeleteFileW((folder + L"\\" + name).c_str());
  RemoveEmpty(folder);
}

/** What somebody else put into the old folder moves over to the new one. */
void BringAlong(const std::wstring& from, const std::wstring& to) {
  for (const auto& one : Inside(from)) {
    const std::wstring there = to + L"\\" + one.cFileName;
    if (IsFolder(one) && !IsLink(one) && Exists(there)) BringAlong(from + L"\\" + one.cFileName, there);
    else if (!Exists(there)) MoveFileExW((from + L"\\" + one.cFileName).c_str(), there.c_str(), 0);
  }
}

Outcome Problem(const wchar_t* where, std::wstring& detail, DWORD code = GetLastError()) {
  detail = std::wstring(where) + L"-" + std::to_wstring(code);
  switch (code) {
    case ERROR_DISK_FULL:
    case ERROR_HANDLE_DISK_FULL:
      return Outcome::NoRoom;
    case ERROR_ACCESS_DENIED:
    case ERROR_ELEVATION_REQUIRED:
      return Outcome::NoRight;
    case ERROR_SHARING_VIOLATION:
    case ERROR_USER_MAPPED_FILE:
      return Outcome::InUse;
    default:
      return Outcome::Failed;
  }
}

/** Waits for a program, but not for ever. */
void Run(std::wstring line, DWORD most) {
  STARTUPINFOW start{sizeof(start)};
  PROCESS_INFORMATION process{};
  if (!CreateProcessW(nullptr, line.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &start, &process)) return;
  if (WaitForSingleObject(process.hProcess, most) == WAIT_TIMEOUT) TerminateProcess(process.hProcess, 1);
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
}

/** Asks the browser to go, with the words that Windows uses when it shuts down. It keeps its open pages then, and what
 * somebody was writing in them. */
bool CloseBrowser(const Place& place) {
  for (int n = 0; n < 80; n++) {
    const auto processes = RunningFrom(place.folder);
    if (processes.empty()) return true;
    const auto windows = WindowsOf(processes);
    if (n % 20 == 0 && !windows.empty()) {
      DWORD_PTR isReady = FALSE;
      if (!SendMessageTimeoutW(windows[0], WM_QUERYENDSESSION, 0, ENDSESSION_CLOSEAPP, SMTO_ABORTIFHUNG, 10'000, &isReady) || !isReady) return false;
      // In this moment it notes what is open (start.sys.mjs).
      Sleep(800);
      SendNotifyMessageW(windows[0], WM_ENDSESSION, TRUE, ENDSESSION_CLOSEAPP);
    }
    // Without a window it is only a rest that did not notice that the browser has gone.
    if (n > 50 && windows.empty()) {
      for (const DWORD id : processes) {
        const HANDLE process = OpenProcess(PROCESS_TERMINATE, FALSE, id);
        if (process) TerminateProcess(process, 0);
        CloseHandle(process);
      }
    }
    Sleep(150);
  }
  return false;
}

}  // namespace

bool IsOpen(const Place& place) { return !WindowsOf(RunningFrom(place.folder)).empty(); }

uint64_t RoomNeeded() {
  static const uint64_t size = [] {
    Archive archive;
    return archive.Open() ? archive.Size() : 0;
  }();
  return size + size / 10;
}

uint64_t RoomIn(const std::wstring& folder) {
  std::wstring there = folder;
  while (!there.empty() && !Exists(there + L"\\")) there = ParentOf(there);
  ULARGE_INTEGER free{};
  return GetDiskFreeSpaceExW((there + L"\\").c_str(), &free, nullptr, nullptr) ? free.QuadPart : ~0ull;
}

std::wstring OwnFolder(const std::wstring& chosen) {
  std::wstring folder = chosen;
  while (!folder.empty() && folder.back() == L'\\') folder.pop_back();
  const bool isDrive = folder.size() == 2;
  if (!isDrive && (Exists(folder + L"\\" EXE) || Inside(folder).empty())) return folder;
  return folder + L"\\" BRAND;
}

bool IsAllowed(const std::wstring& folder) {
  std::wstring there = ParentOf(folder);
  while (!there.empty() && !Exists(there + L"\\")) there = ParentOf(there);
  const std::wstring probe = there + L"\\" BRAND L"-" + std::to_wstring(GetCurrentProcessId()) + L".try";
  if (!CreateDirectoryW(probe.c_str(), nullptr)) return false;
  RemoveDirectoryW(probe.c_str());
  return true;
}

bool RemoveTree(const std::wstring& folder) {
  const DWORD kind = GetFileAttributesW(folder.c_str());
  if (kind == INVALID_FILE_ATTRIBUTES) return true;
  if (!(kind & FILE_ATTRIBUTE_REPARSE_POINT)) {
    for (const auto& one : Inside(folder)) {
      const std::wstring path = folder + L"\\" + one.cFileName;
      if (IsFolder(one)) {
        RemoveTree(path);
        continue;
      }
      if (one.dwFileAttributes & FILE_ATTRIBUTE_READONLY) SetFileAttributesW(path.c_str(), FILE_ATTRIBUTE_NORMAL);
      Patiently([&] { return DeleteFileW(path.c_str()) || !Exists(path); }, 4);
    }
  }
  return RemoveDirectoryW(folder.c_str());
}

Outcome Install(const Wanted& wanted, const Tell& tell, std::wstring& detail) {
  const auto& [place, hasIcon] = wanted;
  const std::wstring fresh = place.folder + L".new", old = place.folder + L".old";

  Archive archive;
  if (!archive.Open()) return Outcome::Damaged;
  if (RoomIn(place.folder) < RoomNeeded()) return Outcome::NoRoom;

  // An earlier try can have been interrupted at any moment, also between the two moves below.
  if (!Exists(place.folder) && Exists(old + L"\\" EXE)) MoveFileExW(old.c_str(), place.folder.c_str(), 0);
  RemoveTree(fresh);
  const int made = SHCreateDirectoryExW(nullptr, fresh.c_str(), nullptr);
  if (made != ERROR_SUCCESS) return Problem(L"folder", detail, made);

  if (!archive.Unpack(fresh, [&](double part) { return tell(part * 0.85, Step::Unpack); })) {
    const DWORD code = GetLastError();
    RemoveTree(fresh);
    return archive.IsDamaged() ? Outcome::Damaged : code ? Problem(L"files", detail, code) : Outcome::Stopped;
  }

  tell(0.87, Step::Close);
  if (!CloseBrowser(place)) {
    RemoveTree(fresh);
    return Outcome::InUse;
  }

  tell(0.92, Step::Finish);
  const bool isUpdate = Exists(place.folder);
  if (isUpdate) {
    RemoveTree(old);
    if (!Patiently([&] { return MoveFileExW(place.folder.c_str(), old.c_str(), 0); })) {
      const DWORD code = GetLastError();
      RemoveTree(fresh);
      return code == ERROR_ACCESS_DENIED && IsAllowed(place.folder) ? Outcome::InUse : Problem(L"old", detail, code);
    }
  }
  if (!Patiently([&] { return MoveFileExW(fresh.c_str(), place.folder.c_str(), 0); })) {
    const DWORD code = GetLastError();
    if (isUpdate) MoveFileExW(old.c_str(), place.folder.c_str(), 0);
    RemoveTree(fresh);
    return Problem(L"new", detail, code);
  }
  if (isUpdate) {
    RemoveProgram(old);
    BringAlong(old, place.folder);
    RemoveTree(old);
  }

  tell(0.96, Step::Finish);
  // The new files are in their place by now, so nobody may read that nothing has changed.
  if (!Register(place)) {
    detail = L"windows";
    return Outcome::Unfinished;
  }
  AddIcons(place, hasIcon);
  TellWindows();
  tell(1, Step::Finish);
  return Outcome::Done;
}

Outcome Remove(const Place& place, const Tell& tell, std::wstring& detail) {
  tell(0.05, Step::Close);
  if (!CloseBrowser(place)) return Outcome::InUse;

  tell(0.2, Step::Finish);
  // The browser itself knows which messages of it still wait in Windows, and where updates lie that it has fetched.
  Run(L"\"" + place.Program() + L"\" --backgroundtask uninstall", 20'000);
  if (!CloseBrowser(place)) return Outcome::InUse;

  tell(0.6, Step::Finish);
  // The program goes first. If that is not possible everything stays as it was.
  if (!Patiently([&] { return DeleteFileW(place.Program().c_str()) || !Exists(place.Program()); })) return Problem(L"program", detail);
  RemoveIcons(place);
  Unregister(place);
  tell(0.75, Step::Finish);
  RemoveProgram(place.folder);
  // From a try that was interrupted once.
  for (const auto* rest : {L".new", L".old"}) RemoveTree(place.folder + rest);
  TellWindows();
  tell(1, Step::Finish);
  return Outcome::Done;
}

void RemoveData() {
  // Other programs may use the folders around these, so only what the browser itself makes is taken away.
  const std::wstring roaming = Known(FOLDERID_RoamingAppData) + L"\\" DATA_FOLDER, local = Known(FOLDERID_LocalAppData) + L"\\" DATA_FOLDER;
  for (const auto* name : {L"Profiles", L"Crash Reports", L"Pending Pings", L"Profile Groups", L"Background Tasks Profiles"}) RemoveTree(roaming + L"\\" + name);
  for (const auto* name : {L"profiles.ini", L"installs.ini"}) DeleteFileW((roaming + L"\\" + name).c_str());
  RemoveTree(local + L"\\Profiles");
  RemoveDirectoryW(roaming.c_str());
  RemoveDirectoryW(local.c_str());
}
