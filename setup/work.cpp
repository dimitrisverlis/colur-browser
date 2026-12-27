#include "work.h"

#include <shlobj.h>
#include <tlhelp32.h>

#include <algorithm>
#include <fstream>
#include <set>
#include <vector>

#include "archive.h"
#include "brand.h"

namespace {

/** Where the new files wait, and where the old ones wait until they are not needed any more. Nobody else gives a folder such a
 * name, so what lies there may be deleted. */
const wchar_t FRESH[] = L".setup-new", OLD[] = L".setup-old";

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

/** Whether it runs where this person sees it. After a change of users somebody else can still have the browser open. */
bool IsHere(DWORD process) {
  DWORD here = 0, there = 0;
  return ProcessIdToSessionId(GetCurrentProcessId(), &here) && ProcessIdToSessionId(process, &there) && here == there;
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

/** Everything that runs out of this folder and belongs to the browser. Another program can live in a folder below it. */
std::vector<DWORD> RunningFrom(const std::wstring& folder) {
  const std::vector<std::wstring> files = OwnFiles(folder);
  const auto isOurs = [&](const std::wstring& name) {
    const auto is = [&](const std::wstring& one) { return !_wcsicmp(one.c_str(), name.c_str()); };
    // Without its list, after something went wrong, whatever lies right beside the browser counts.
    return is(EXE) || is(L"uninstall\\helper.exe") || std::any_of(files.begin(), files.end(), is) || (files.empty() && name.find(L'\\') == std::wstring::npos);
  };
  std::vector<DWORD> all;
  const HANDLE list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  PROCESSENTRY32W one{sizeof(one)};
  for (BOOL is = Process32FirstW(list, &one); is; is = Process32NextW(list, &one)) {
    const HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, one.th32ProcessID);
    if (!process) continue;
    wchar_t path[32768];
    DWORD size = ARRAYSIZE(path);
    if (QueryFullProcessImageNameW(process, 0, path, &size) && !_wcsnicmp(path, (folder + L"\\").c_str(), folder.size() + 1) && isOurs(path + folder.size() + 1)) all.push_back(one.th32ProcessID);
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

/** One window of each of these browsers. Several people can have their own one open (people.sys.mjs). */
std::vector<HWND> OneOfEach(const std::vector<HWND>& windows) {
  std::set<DWORD> known;
  std::vector<HWND> each;
  for (const HWND window : windows) {
    DWORD process = 0;
    GetWindowThreadProcessId(window, &process);
    if (known.insert(process).second) each.push_back(window);
  }
  return each;
}

/** Whether the browser lies in this folder, or what is left of it. Only then may anything be deleted there. */
bool HoldsBrowser(const std::wstring& folder) {
  return folder.size() > 3 && (Exists(folder + L"\\" EXE) || Exists(folder + L"\\precomplete") || Exists(folder + L"\\uninstall\\helper.exe"));
}

/** Only what is ours goes. Whatever somebody else put into this folder stays there, empty folders too. */
void RemoveProgram(const std::wstring& folder) {
  if (!HoldsBrowser(folder)) return;
  std::vector<std::wstring> files = OwnFiles(folder);
  for (const auto* name : {L"uninstall\\helper.exe", L"uninstall\\uninstall.log", L"uninstall\\uninstall.update", L"uninstall\\shortcuts_log.ini", L"updates\\last-update.log", L"updates\\backup-update.log", L"removed-files", L"installation_telemetry.json", L"active-update.xml", L"updates.xml", L"update-settings.ini", L"defaults\\pref\\channel-prefs.js", EXE, L"precomplete"}) files.push_back(name);
  // The updater makes these for itself.
  for (const auto* name : {L"updated", L"tobedeleted", L"updates\\0"}) RemoveTree(folder + L"\\" + name);
  std::set<std::wstring> folders;
  for (const auto& file : files) {
    const std::wstring path = folder + L"\\" + file;
    Patiently([&] { return DeleteFileW(path.c_str()) || !Exists(path); }, 4);
    for (std::wstring one = ParentOf(file); !one.empty(); one = ParentOf(one)) folders.insert(one);
  }
  // From the inside out. Windows only removes a folder in which there is nothing.
  for (auto one = folders.rbegin(); one != folders.rend(); ++one) RemoveDirectoryW((folder + L"\\" + *one).c_str());
  RemoveDirectoryW(folder.c_str());
}

/** What somebody else put into the old folder moves over to the new one. False when a part of it had to stay. */
bool BringAlong(const std::wstring& from, const std::wstring& to) {
  bool isAll = true;
  for (const auto& one : Inside(from)) {
    const std::wstring here = from + L"\\" + one.cFileName, there = to + L"\\" + one.cFileName;
    if (IsFolder(one) && !IsLink(one) && Exists(there)) isAll = BringAlong(here, there) && isAll;
    else if (!Exists(there)) isAll = Patiently([&] { return MoveFileExW(here.c_str(), there.c_str(), 0); }) && isAll;
  }
  return isAll;
}

/** The old files go. What somebody else had put among them moves over to the new ones. If another program holds a part of
 * that, the old folder stays, and the next time tries again. */
void PutAway(const std::wstring& old, const std::wstring& folder) {
  RemoveProgram(old);
  if (BringAlong(old, folder)) RemoveTree(old);
}

/** Two at the same time would take each other's files away. The second one waits for the first. */
class Alone {
 public:
  Alone() : mutex_(CreateMutexExW(nullptr, L"Global\\" BRAND L"-setup-work", 0, SYNCHRONIZE | MUTEX_MODIFY_STATE)) {
    const DWORD answer = mutex_ ? WaitForSingleObject(mutex_, 60'000) : WAIT_FAILED;
    isAlone_ = answer == WAIT_OBJECT_0 || answer == WAIT_ABANDONED;
  }
  Alone(const Alone&) = delete;
  ~Alone() {
    if (isAlone_) ReleaseMutex(mutex_);
    if (mutex_) CloseHandle(mutex_);
  }
  explicit operator bool() const { return isAlone_; }

 private:
  HANDLE mutex_;
  bool isAlone_ = false;
};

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
  const std::wstring keys = place.folder + L"\\" KEYS;
  bool areKeysAsked = false;
  for (int n = 0; n < 80; n++) {
    const auto processes = RunningFrom(place.folder);
    if (processes.empty()) return true;
    // Nobody can ask that other person from here, and nobody may take their pages away.
    if (!std::all_of(processes.begin(), processes.end(), IsHere)) return false;
    const auto windows = OneOfEach(WindowsOf(processes));
    // The program that keeps passwords stays when the browser goes, and an open browser would start it again. It ends by itself when it is asked.
    if (windows.empty() && !areKeysAsked && Exists(keys)) {
      areKeysAsked = true;
      Run(L"\"" + keys + L"\" --end", 10'000);
      continue;
    }
    if (n % 20 == 0 && !windows.empty()) {
      // Everybody is asked first. When one of them has to stay open the others do too.
      for (const HWND window : windows) {
        DWORD_PTR isReady = FALSE;
        if (!SendMessageTimeoutW(window, WM_QUERYENDSESSION, 0, ENDSESSION_CLOSEAPP, SMTO_ABORTIFHUNG, 10'000, &isReady) || !isReady) return false;
      }
      // In this moment they note what is open (start.sys.mjs).
      Sleep(800);
      for (const HWND window : windows) SendNotifyMessageW(window, WM_ENDSESSION, TRUE, ENDSESSION_CLOSEAPP);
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

std::vector<std::wstring> LinesOfOpen(const Place& place) {
  std::vector<std::wstring> lines;
  for (const HWND window : OneOfEach(WindowsOf(RunningFrom(place.folder)))) {
    DWORD id = 0;
    GetWindowThreadProcessId(window, &id);
    // Each has told Windows, for the case that it has to start again (nsAppRunner.cpp).
    const HANDLE process = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, id);
    wchar_t line[RESTART_MAX_CMD_LINE + 1] = L"";
    DWORD size = ARRAYSIZE(line);
    const bool isKnown = process && SUCCEEDED(GetApplicationRestartSettings(process, line, &size, nullptr)) && *line;
    if (process) CloseHandle(process);
    lines.push_back(isKnown ? line : L"-os-restarted");
  }
  return lines;
}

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
  const std::wstring folder = RealName(chosen);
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
  // Pages can choose names so long that Windows only finds them written like this.
  if (folder.size() > 3 && folder[1] == L':') return RemoveTree(L"\\\\?\\" + folder);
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
  if (kind & FILE_ATTRIBUTE_READONLY) SetFileAttributesW(folder.c_str(), FILE_ATTRIBUTE_NORMAL);
  return RemoveDirectoryW(folder.c_str());
}

Outcome Install(const Wanted& wanted, const Tell& tell, std::wstring& detail) {
  const auto& [place, hasIcon] = wanted;
  const std::wstring fresh = place.folder + FRESH, old = place.folder + OLD;

  Archive archive;
  if (!archive.Open()) return Outcome::Damaged;
  if (RoomIn(place.folder) < RoomNeeded()) return Outcome::NoRoom;

  const Alone alone;
  if (!alone) return Outcome::InUse;

  // An earlier try can have been interrupted at any moment, also between the two moves below.
  if (!Exists(place.folder) && HoldsBrowser(old)) MoveFileExW(old.c_str(), place.folder.c_str(), 0);
  else if (Exists(place.folder) && Exists(old)) PutAway(old, place.folder);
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
  if (Exists(old)) PutAway(old, place.folder);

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
  // A wrong name on the line that started this must never cost anybody a file.
  if (!HoldsBrowser(place.folder)) {
    detail = L"nothing";
    return Outcome::Failed;
  }
  const Alone alone;
  if (!alone) return Outcome::InUse;
  if (!CloseBrowser(place)) return Outcome::InUse;

  tell(0.2, Step::Finish);
  // The browser itself knows which messages of it still wait in Windows, and where updates lie that it has fetched.
  Run(L"\"" + place.Program() + L"\" --backgroundtask uninstall", 20'000);
  if (!CloseBrowser(place)) return Outcome::InUse;

  // And the one with the passwords knows for whom it begins with Windows.
  if (Exists(place.folder + L"\\" KEYS)) Run(L"\"" + place.folder + L"\\" KEYS L"\" --leave", 10'000);

  tell(0.6, Step::Finish);
  // The program goes first. If that is not possible everything stays as it was.
  if (!Patiently([&] { return DeleteFileW(place.Program().c_str()) || !Exists(place.Program()); })) return Problem(L"program", detail);
  RemoveIcons(place);
  Unregister(place);
  tell(0.75, Step::Finish);
  RemoveProgram(place.folder);
  // From a try that was interrupted once.
  RemoveTree(place.folder + FRESH);
  RemoveProgram(place.folder + OLD);
  TellWindows();
  tell(1, Step::Finish);
  return Outcome::Done;
}

/** It knows what it has kept for each person, also in Windows itself, and is needed for that once more when the browser is gone. */
std::wstring KeepKeys(const Place& place) {
  wchar_t folder[MAX_PATH + 1];
  if (!GetTempPathW(ARRAYSIZE(folder), folder)) return L"";
  const std::wstring to = std::wstring(folder) + BRAND L"-" + std::to_wstring(GetCurrentProcessId()) + L"-keys.exe";
  return CopyFileW((place.folder + L"\\" KEYS).c_str(), to.c_str(), FALSE) ? to : L"";
}

bool HasKeys() { return Exists(Known(FOLDERID_LocalAppData) + L"\\" DATA_FOLDER L"\\Keys"); }

void RemoveData(const std::wstring& keys) {
  if (!keys.empty()) {
    Run(L"\"" + keys + L"\" --forget --everybody", 20'000);
    Patiently([&] { return DeleteFileW(keys.c_str()) || !Exists(keys); }, 4);
  }
  // Other programs may use the folders around these, so only what the browser itself makes is taken away.
  const std::wstring roaming = Known(FOLDERID_RoamingAppData) + L"\\" DATA_FOLDER, local = Known(FOLDERID_LocalAppData) + L"\\" DATA_FOLDER;
  for (const auto* name : {L"Profiles", L"Crash Reports", L"Pending Pings", L"Profile Groups", L"Background Tasks Profiles", L"Bridge"}) RemoveTree(roaming + L"\\" + name);
  for (const auto* name : {L"profiles.ini", L"installs.ini"}) DeleteFileW((roaming + L"\\" + name).c_str());
  RemoveTree(local + L"\\Profiles");
  RemoveTree(local + L"\\Keys");
  RemoveDirectoryW(roaming.c_str());
  RemoveDirectoryW(local.c_str());
}
