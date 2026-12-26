#include "place.h"

#include <aclapi.h>
#include <propkey.h>
#include <propvarutil.h>
#include <sddl.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <wrl/client.h>

#include <fstream>
#include <string>
#include <vector>

#include "brand.h"
#include "city.h"
#include "words.h"

using Microsoft::WRL::ComPtr;

namespace {

const std::wstring LISTED = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\" BRAND;
const std::wstring PATHS = L"Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\" EXE;
const std::wstring CLASSES = L"Software\\Classes\\";
const std::wstring CLIENTS = L"Software\\Clients\\StartMenuInternet\\";
const std::wstring REGISTERED = L"Software\\RegisteredApplications";
const std::wstring CRASH_HELPERS = L"Software\\Microsoft\\Windows\\Windows Error Reporting\\RuntimeExceptionHelperModules";

/** Pictures in the program file, in the order of its resources. */
constexpr int PICTURE = 0, PICTURE_PAGE = 1, PICTURE_PDF = 5;

/** What can be opened with it. The first ones can also become its own; the others only stand in "Open with". */
const wchar_t* const PAGES[] = {L".htm", L".html", L".shtml", L".xht", L".xhtml", L".svg", L".webp", L".avif"};
const wchar_t* const OTHERS[] = {L".apng", L".bmp", L".flac", L".gif", L".ico", L".jfif", L".jpeg", L".jpg", L".json", L".m4a", L".mp3", L".mp4", L".oga", L".ogg", L".ogv", L".opus", L".pdf", L".pjpeg", L".pjp", L".png", L".wav", L".webm", L".xml"};
const wchar_t* const LINKS[] = {L"http", L"https", L"mailto"};

/** The parts of the browser that play locked films run with hardly any rights. This name lets them read its files. */
const wchar_t READERS[] = L"S-1-15-3-1024-1238444810-1356253261-2257478630-1143196962-1563090664-2414759320-1282101916-4218287853";

HKEY RootOf(const Place& place) { return place.isForAll ? HKEY_LOCAL_MACHINE : HKEY_CURRENT_USER; }

/** One key of the registry that is written to. */
class Key {
 public:
  Key(HKEY root, const std::wstring& path) { problem_ = RegCreateKeyExW(root, path.c_str(), 0, nullptr, 0, KEY_WRITE, nullptr, &key_, nullptr); }
  Key(const Key&) = delete;
  ~Key() {
    if (key_) RegCloseKey(key_);
  }
  Key& Set(const wchar_t* name, const std::wstring& value) { return Set(name, REG_SZ, value.c_str(), (value.size() + 1) * sizeof(wchar_t)); }
  Key& Set(const wchar_t* name, DWORD value) { return Set(name, REG_DWORD, &value, sizeof(value)); }
  bool IsWritten() const { return problem_ == ERROR_SUCCESS; }

 private:
  Key& Set(const wchar_t* name, DWORD kind, const void* data, size_t size) {
    if (problem_ == ERROR_SUCCESS) problem_ = RegSetValueExW(key_, name, 0, kind, static_cast<const BYTE*>(data), static_cast<DWORD>(size));
    return *this;
  }
  HKEY key_ = nullptr;
  LSTATUS problem_;
};

std::wstring Read(HKEY root, const std::wstring& path, const wchar_t* name) {
  wchar_t value[32768];
  DWORD size = sizeof(value);
  return RegGetValueW(root, path.c_str(), name, RRF_RT_REG_SZ, nullptr, value, &size) == ERROR_SUCCESS ? value : L"";
}

void RemoveValue(HKEY root, const std::wstring& path, const std::wstring& name) { RegDeleteKeyValueW(root, path.c_str(), name.c_str()); }
void RemoveKey(HKEY root, const std::wstring& path) { RegDeleteTreeW(root, path.c_str()); }

bool Exists(const std::wstring& file) { return GetFileAttributesW(file.c_str()) != INVALID_FILE_ATTRIBUTES; }

std::wstring Known(REFKNOWNFOLDERID id) {
  PWSTR path = nullptr;
  const std::wstring found = SUCCEEDED(SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, nullptr, &path)) ? path : L"";
  CoTaskMemFree(path);
  return found;
}

/** The browser and Windows know each installed copy by this. The browser works it out the same way (GetInstallHash). */
std::wstring IdOf(const Place& place) {
  wchar_t id[17];
  swprintf_s(id, L"%I64X", CityHash64(reinterpret_cast<const char*>(place.folder.data()), place.folder.size() * sizeof(wchar_t)));
  return id;
}

uint64_t SizeOf(const std::wstring& folder) {
  uint64_t size = 0;
  WIN32_FIND_DATAW found;
  const HANDLE search = FindFirstFileW((folder + L"\\*").c_str(), &found);
  if (search == INVALID_HANDLE_VALUE) return 0;
  do {
    const std::wstring name = found.cFileName;
    if (name == L"." || name == L"..") continue;
    if (found.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) size += SizeOf(folder + L"\\" + name);
    else size += (static_cast<uint64_t>(found.nFileSizeHigh) << 32) | found.nFileSizeLow;
  } while (FindNextFileW(search, &found));
  FindClose(search);
  return size;
}

void LetReadersIn(const std::wstring& folder) {
  PSID readers = nullptr;
  PACL old = nullptr, now = nullptr;
  PSECURITY_DESCRIPTOR described = nullptr;
  if (ConvertStringSidToSidW(READERS, &readers) && GetNamedSecurityInfoW(folder.c_str(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, &old, nullptr, &described) == ERROR_SUCCESS) {
    EXPLICIT_ACCESSW access{GENERIC_READ | GENERIC_EXECUTE, GRANT_ACCESS, SUB_CONTAINERS_AND_OBJECTS_INHERIT, {}};
    BuildTrusteeWithSidW(&access.Trustee, readers);
    if (SetEntriesInAclW(1, &access, old, &now) == ERROR_SUCCESS) SetNamedSecurityInfoW(const_cast<wchar_t*>(folder.c_str()), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, now, nullptr);
  }
  LocalFree(now);
  LocalFree(described);
  LocalFree(readers);
}

/** Values that begin with the way to this program, such as "C:\…\colur.exe|Launcher". */
void RemoveNotes(const std::wstring& path, const std::wstring& program) {
  HKEY key;
  if (RegOpenKeyExW(HKEY_CURRENT_USER, path.c_str(), 0, KEY_READ | KEY_WRITE, &key) != ERROR_SUCCESS) return;
  wchar_t name[16384];
  for (DWORD n = 0, size = ARRAYSIZE(name); RegEnumValueW(key, n, name, &size, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS; size = ARRAYSIZE(name)) {
    const bool isOurs = !_wcsnicmp(name, program.c_str(), program.size()) && (!name[program.size()] || name[program.size()] == L'|');
    if (!isOurs || RegDeleteValueW(key, name) != ERROR_SUCCESS) n++;
  }
  RegCloseKey(key);
}

/** An extension of ours in another browser finds a small program of this one by an entry there (bridge.sys.mjs). It names a file, and in that
 * stands which copy of the program is meant. */
void ForgetBridge(const Place& place) {
  char folder[4 * MAX_PATH] = {};
  WideCharToMultiByte(CP_UTF8, 0, place.folder.c_str(), -1, folder, sizeof(folder) - 1, nullptr, nullptr);
  std::string written;
  for (const char one : std::string(folder) + "\\") written += one == '\\' ? "\\\\" : std::string(1, one);
  for (const auto* browser : {L"Google\\Chrome", L"Chromium", L"Microsoft\\Edge", L"BraveSoftware\\Brave-Browser", L"Vivaldi"}) {
    const std::wstring hosts = std::wstring(L"Software\\") + browser + L"\\NativeMessagingHosts", entry = hosts + L"\\custom.browser_bridge", file = Read(HKEY_CURRENT_USER, entry, nullptr);
    if (file.empty()) continue;
    std::ifstream in(file, std::ios::binary);
    const std::string words{std::istreambuf_iterator<char>(in), {}};
    if (!words.empty() && words.find(written) == std::string::npos) continue;
    RemoveKey(HKEY_CURRENT_USER, entry);
    SHDeleteEmptyKeyW(HKEY_CURRENT_USER, hosts.c_str());
  }
}

/** The browser keeps a few notes about each copy of itself outside of what a person owns (LauncherRegistryInfo.cpp,
 * DllPrefetchExperimentRegistryInfo.cpp, PreXULSkeletonUI.cpp, InstallerPrefs.sys.mjs, commonupdatedir.cpp). */
void ForgetCopy(const Place& place) {
  const std::wstring notes = L"Software\\" VENDOR L"\\" BRAND, updates = Known(FOLDERID_ProgramData) + L"\\" UPDATES, id = IdOf(place);
  for (const auto* part : {L"\\Launcher", L"\\DllPrefetchExperiment", L"\\PreXULSkeletonUISettings"}) {
    RemoveNotes(notes + part, place.Program());
    SHDeleteEmptyKeyW(HKEY_CURRENT_USER, (notes + part).c_str());
  }
  RemoveKey(HKEY_CURRENT_USER, notes + L"\\Installer\\" + id);
  for (const auto& path : {notes + L"\\Installer", notes, std::wstring(L"Software\\" VENDOR)}) SHDeleteEmptyKeyW(HKEY_CURRENT_USER, path.c_str());
  DeleteFileW((updates + L"\\updates\\" + id + L"\\parent.lock").c_str());
  DeleteFileW((updates + L"\\UpdateLock-" + id).c_str());
  for (const auto& path : {updates + L"\\updates\\" + id, updates + L"\\updates", updates}) RemoveDirectoryW(path.c_str());
}

/** One kind of thing that opens with this browser. */
bool RegisterKind(const Place& place, const std::wstring& name, const wchar_t* about, int picture, bool isLink) {
  const HKEY root = RootOf(place);
  const std::wstring path = CLASSES + name;
  Key kind(root, path);
  kind.Set(nullptr, about).Set(L"FriendlyTypeName", about);
  if (isLink) kind.Set(L"URL Protocol", L"").Set(L"EditFlags", 2);
  Key application(root, path + L"\\Application");
  application.Set(L"ApplicationName", BRAND).Set(L"ApplicationCompany", VENDOR).Set(L"ApplicationIcon", place.Program() + L"," + std::to_wstring(PICTURE)).Set(L"AppUserModelId", IdOf(place));
  Key icon(root, path + L"\\DefaultIcon");
  icon.Set(nullptr, place.Program() + L"," + std::to_wstring(picture));
  Key open(root, path + L"\\shell\\open\\command");
  open.Set(nullptr, L"\"" + place.Program() + L"\" -osint -url \"%1\"");
  return kind.IsWritten() && application.IsWritten() && icon.IsWritten() && open.IsWritten();
}

/** Messages of web pages appear outside the browser, under its name and with its picture. A press on one of them finds the
 * browser through these entries, even when it is closed. */
bool RegisterMessages(const Place& place) {
  const HKEY root = RootOf(place);
  const std::wstring path = CLASSES + L"AppUserModelId\\" MESSAGES L"Toast-" + IdOf(place);
  std::wstring id = Read(root, path, L"CustomActivator");
  if (id.empty()) {
    GUID made;
    wchar_t text[40];
    if (FAILED(CoCreateGuid(&made)) || !StringFromGUID2(made, text, ARRAYSIZE(text))) return false;
    id = text;
  }
  Key messages(root, path);
  messages.Set(L"CustomActivator", id).Set(L"DisplayName", BRAND).Set(L"IconUri", place.folder + L"\\browser\\VisualElements\\VisualElements_70.png");
  Key app(root, CLASSES + L"AppID\\" + id);
  app.Set(L"DllSurrogate", L"");
  Key kind(root, CLASSES + L"CLSID\\" + id);
  kind.Set(L"AppID", id);
  Key server(root, CLASSES + L"CLSID\\" + id + L"\\InProcServer32");
  server.Set(nullptr, place.folder + L"\\notificationserver.dll");
  return messages.IsWritten() && app.IsWritten() && kind.IsWritten() && server.IsWritten();
}

bool MakeIcon(const std::wstring& file, const Place& place) {
  ComPtr<IShellLinkW> link;
  ComPtr<IPropertyStore> store;
  ComPtr<IPersistFile> saved;
  PROPVARIANT id;
  if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&link))) || FAILED(link.As(&store)) || FAILED(link.As(&saved))) return false;
  link->SetPath(place.Program().c_str());
  link->SetWorkingDirectory(place.folder.c_str());
  link->SetIconLocation(place.Program().c_str(), PICTURE);
  link->SetDescription(words().about);
  if (SUCCEEDED(InitPropVariantFromString(IdOf(place).c_str(), &id))) {
    store->SetValue(PKEY_AppUserModel_ID, id);
    store->Commit();
    PropVariantClear(&id);
  }
  return SUCCEEDED(saved->Save(file.c_str(), TRUE));
}

/** Takes an icon off the taskbar as well, where the person may have put it. Windows leaves it there otherwise. */
void Unpin(const std::wstring& file) {
  ComPtr<IShellItem> item;
  ComPtr<IStartMenuPinnedList> pinned;
  if (SUCCEEDED(SHCreateItemFromParsingName(file.c_str(), nullptr, IID_PPV_ARGS(&item))) && SUCCEEDED(CoCreateInstance(CLSID_StartMenuPin, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&pinned)))) pinned->RemoveFromList(item.Get());
}

/** Whether an icon leads to this browser. Somebody may have another one with the same name. */
bool LeadsHere(const std::wstring& file, const Place& place) {
  ComPtr<IShellLinkW> link;
  ComPtr<IPersistFile> saved;
  wchar_t target[MAX_PATH];
  return SUCCEEDED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&link))) && SUCCEEDED(link.As(&saved)) && SUCCEEDED(saved->Load(file.c_str(), STGM_READ)) &&
         SUCCEEDED(link->GetPath(target, ARRAYSIZE(target), nullptr, SLGP_RAWPATH)) && !_wcsicmp(target, place.Program().c_str());
}

const wchar_t ICON[] = L"\\" BRAND L".lnk";

}  // namespace

std::wstring RealName(const std::wstring& folder) {
  wchar_t path[32768];
  if (folder.empty() || !GetFullPathNameW(folder.c_str(), ARRAYSIZE(path), path, nullptr)) return folder;
  std::wstring there = path, rest;
  while (!there.empty() && there.back() == L'\\') there.pop_back();
  // What is not there yet stands behind the part that is.
  for (size_t at; !Exists(there + L"\\") && (at = there.find_last_of(L'\\')) != std::wstring::npos && at > 1;) {
    rest = there.substr(at) + rest;
    there.resize(at);
  }
  const HANDLE handle = CreateFileW((there + L"\\").c_str(), 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr);
  if (handle == INVALID_HANDLE_VALUE) return there + rest;
  const DWORD size = GetFinalPathNameByHandleW(handle, path, ARRAYSIZE(path), FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
  CloseHandle(handle);
  if (size && size < ARRAYSIZE(path)) {
    there = path;
    if (!there.compare(0, 8, L"\\\\?\\UNC\\")) there.replace(0, 8, L"\\\\");
    else if (!there.compare(0, 4, L"\\\\?\\")) there.erase(0, 4);
    while (!there.empty() && there.back() == L'\\') there.pop_back();
  }
  return there + rest;
}

std::wstring Place::Program() const { return folder + L"\\" EXE; }
std::wstring Place::Helper() const { return folder + L"\\uninstall\\helper.exe"; }

Place UsualPlace(bool isForAll) {
  // Windows has a folder for the programs of one person. It may not be there yet.
  const std::wstring programs = isForAll ? Known(FOLDERID_ProgramFiles) : Known(FOLDERID_LocalAppData) + L"\\Programs";
  return {RealName(programs + L"\\" BRAND), isForAll};
}

bool FindInstalled(Place& place, bool onlyForAll, const std::wstring& folder) {
  for (const bool isForAll : {false, true}) {
    const Place found{Read(isForAll ? HKEY_LOCAL_MACHINE : HKEY_CURRENT_USER, LISTED, L"InstallLocation"), isForAll};
    if (found.folder.empty() || !Exists(found.Program()) || (onlyForAll && !isForAll) || (!folder.empty() && _wcsicmp(found.folder.c_str(), folder.c_str()))) continue;
    place = found;
    return true;
  }
  return false;
}

std::wstring VersionIn(const std::wstring& folder) {
  wchar_t version[64];
  GetPrivateProfileStringW(L"App", L"DisplayVersion", L"", version, ARRAYSIZE(version), (folder + L"\\application.ini").c_str());
  return version;
}

int CompareVersions(const std::wstring& one, const std::wstring& other) {
  const wchar_t *a = one.c_str(), *b = other.c_str();
  while (*a || *b) {
    wchar_t *nextA, *nextB;
    const long first = wcstol(a, &nextA, 10), second = wcstol(b, &nextB, 10);
    if (first != second) return first < second ? -1 : 1;
    a = nextA + wcsspn(nextA, L".abcdefghijklmnopqrstuvwxyz");
    b = nextB + wcsspn(nextB, L".abcdefghijklmnopqrstuvwxyz");
    if (nextA == a && nextB == b) break;
  }
  return 0;
}

bool Register(const Place& place) {
  const HKEY root = RootOf(place);
  const std::wstring id = IdOf(place), program = place.Program(), icon = program + L"," + std::to_wstring(PICTURE);
  const std::wstring page = BRAND L"HTML-" + id, pdf = BRAND L"PDF-" + id, link = BRAND L"URL-" + id, own = BRAND L"-" + id;

  // The list of programs in the settings of Windows.
  Key listed(root, LISTED);
  listed.Set(L"DisplayName", BRAND)
      .Set(L"DisplayIcon", icon)
      .Set(L"DisplayVersion", VersionIn(place.folder))
      .Set(L"Publisher", VENDOR)
      .Set(L"InstallLocation", place.folder)
      .Set(L"UninstallString", L"\"" + place.Helper() + L"\"")
      .Set(L"QuietUninstallString", L"\"" + place.Helper() + L"\" /S")
      .Set(L"EstimatedSize", static_cast<DWORD>(SizeOf(place.folder) / 1024))
      .Set(L"NoModify", 1)
      .Set(L"NoRepair", 1);
  if (*WEBSITE) listed.Set(L"URLInfoAbout", WEBSITE).Set(L"HelpLink", WEBSITE);

  Key path(root, PATHS);
  path.Set(nullptr, program).Set(L"Path", place.folder);

  const bool hasKinds = RegisterKind(place, page, words().webPage, PICTURE_PAGE, false) && RegisterKind(place, pdf, words().pdf, PICTURE_PDF, false) && RegisterKind(place, link, words().link, PICTURE_PAGE, true);

  // The browsers among which Windows lets people choose.
  const std::wstring client = CLIENTS + own;
  Key browser(root, client);
  browser.Set(nullptr, BRAND);
  Key(root, client + L"\\DefaultIcon").Set(nullptr, icon);
  Key(root, client + L"\\shell\\open\\command").Set(nullptr, L"\"" + program + L"\"");
  Key(root, client + L"\\Capabilities").Set(L"ApplicationName", BRAND).Set(L"ApplicationIcon", icon).Set(L"ApplicationDescription", words().about);
  Key(root, client + L"\\Capabilities\\StartMenu").Set(L"StartMenuInternet", own);
  Key files(root, client + L"\\Capabilities\\FileAssociations");
  for (const auto* ending : PAGES) files.Set(ending, page);
  files.Set(L".pdf", pdf);
  Key links(root, client + L"\\Capabilities\\URLAssociations");
  for (const auto* kind : LINKS) links.Set(kind, link);
  Key registered(root, REGISTERED);
  registered.Set(own.c_str(), client + L"\\Capabilities");

  // "Open with". Without the list of endings Windows would offer the browser for every file.
  const std::wstring application = CLASSES + L"Applications\\" EXE;
  Key(root, application).Set(L"FriendlyAppName", BRAND);
  Key(root, application + L"\\DefaultIcon").Set(nullptr, program + L"," + std::to_wstring(PICTURE_PAGE));
  Key(root, application + L"\\shell\\open\\command").Set(nullptr, L"\"" + program + L"\" -osint -url \"%1\"");
  Key supported(root, application + L"\\SupportedTypes");
  for (const auto* ending : PAGES) supported.Set(ending, L"");
  for (const auto* ending : OTHERS) supported.Set(ending, L"");

  // Some crashes are only noticed by Windows, and it hands them to this part of the browser.
  Key(root, CRASH_HELPERS).Set((place.folder + L"\\mozwer.dll").c_str(), DWORD{0});

  LetReadersIn(place.folder);
  return listed.IsWritten() && path.IsWritten() && hasKinds && browser.IsWritten() && files.IsWritten() && links.IsWritten() && registered.IsWritten() && supported.IsWritten() && RegisterMessages(place);
}

void Unregister(const Place& place) {
  const std::wstring id = IdOf(place), own = BRAND L"-" + id;
  // An older copy may have been there for everybody, and this one only for one person, or the other way round.
  for (const HKEY root : {HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE}) {
    if (!_wcsicmp(Read(root, LISTED, L"InstallLocation").c_str(), place.folder.c_str())) RemoveKey(root, LISTED);
    if (!_wcsicmp(Read(root, PATHS, L"Path").c_str(), place.folder.c_str())) RemoveKey(root, PATHS);
    if (Read(root, CLASSES + L"Applications\\" EXE L"\\shell\\open\\command", nullptr).find(place.Program()) != std::wstring::npos) RemoveKey(root, CLASSES + L"Applications\\" EXE);
    for (const auto* kind : {BRAND L"HTML-", BRAND L"PDF-", BRAND L"URL-"}) RemoveKey(root, CLASSES + kind + id);
    RemoveKey(root, CLIENTS + own);
    RemoveValue(root, REGISTERED, own);
    RemoveValue(root, CRASH_HELPERS, place.folder + L"\\mozwer.dll");
    for (const auto* kind : {L"Toast-", L"PortableToast-"}) {
      const std::wstring messages = CLASSES + L"AppUserModelId\\" MESSAGES + kind + id;
      const std::wstring server = Read(root, messages, L"CustomActivator");
      if (!server.empty()) {
        RemoveKey(root, CLASSES + L"AppID\\" + server);
        RemoveKey(root, CLASSES + L"CLSID\\" + server);
      }
      RemoveKey(root, messages);
    }
  }
  ForgetCopy(place);
  ForgetBridge(place);
}

bool AddIcons(const Place& place, bool onDesktop) {
  const bool isInMenu = MakeIcon(Known(place.isForAll ? FOLDERID_CommonPrograms : FOLDERID_Programs) + ICON, place);
  return (!onDesktop || MakeIcon(Known(place.isForAll ? FOLDERID_PublicDesktop : FOLDERID_Desktop) + ICON, place)) && isInMenu;
}

void RemoveIcons(const Place& place) {
  for (const auto& folder : {FOLDERID_Programs, FOLDERID_CommonPrograms, FOLDERID_Desktop, FOLDERID_PublicDesktop}) {
    const std::wstring file = Known(folder) + ICON;
    if (!Exists(file) || !LeadsHere(file, place)) continue;
    Unpin(file);
    Patiently([&] { return DeleteFileW(file.c_str()) || !Exists(file); });
  }
  // What was put on the taskbar out of an open window has no icon elsewhere.
  const std::wstring taskbar = Known(FOLDERID_UserPinned) + L"\\TaskBar\\";
  WIN32_FIND_DATAW found;
  const HANDLE search = FindFirstFileW((taskbar + L"*.lnk").c_str(), &found);
  if (search == INVALID_HANDLE_VALUE) return;
  do {
    if (LeadsHere(taskbar + found.cFileName, place)) Unpin(taskbar + found.cFileName);
  } while (FindNextFileW(search, &found));
  FindClose(search);
}

void TellWindows() { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr); }
