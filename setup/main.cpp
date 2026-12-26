// Puts the browser on a computer, and takes it away again.
//
// The same program is made twice. The installer (CARRIES) has the packed browser behind it. The other one lies in the
// browser's own folder as uninstall\helper.exe: Windows starts it to remove the browser, and the updater after an update.
//
// Most people never need the rights of an administrator, because the browser goes into their own folder. Where they are
// needed this program starts itself once more with them; that second one does the work and tells the first how far it is.
#include <windows.h>

#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <versionhelpers.h>
#include <wrl/client.h>

#include <atomic>
#include <cmath>
#include <thread>
#include <vector>

#include "archive.h"
#include "brand.h"
#include "place.h"
#include "window.h"
#include "words.h"
#include "work.h"

using D2D1::RectF;
using Microsoft::WRL::ComPtr;

namespace {

constexpr UINT WM_FAR = WM_APP + 1, WM_ENDED = WM_APP + 2, WM_VISIBLE_NOW = WM_APP + 3;
/** Written on the window when the person has pressed the cross. The one with the rights looks there. */
constexpr wchar_t STOPPED[] = L"stopped";

/* ---- What was asked for on the line that started this program */

struct Asked {
  bool isQuiet = false, isWork = false, isRemoval = false, isAfterUpdate = false, isForAll = false, hasIcon = true, hasData = false;
  std::wstring folder, pictures;
  HWND tell = nullptr;
};

Asked Read() {
  Asked asked;
  int count = 0;
  LPWSTR* parts = CommandLineToArgvW(GetCommandLineW(), &count);
  const auto next = [&](int& n) { return n + 1 < count ? std::wstring(parts[++n]) : L""; };
  for (int n = 1; n < count; n++) {
    const std::wstring part = parts[n];
    const auto is = [&](const wchar_t* name) { return !_wcsicmp(part.c_str(), name); };
    if (is(L"/S") || is(L"/quiet")) asked.isQuiet = true;
    else if (is(L"/work")) asked.isWork = true;
    else if (is(L"/remove")) asked.isRemoval = true;
    else if (is(L"/all")) asked.isForAll = true;
    else if (is(L"/noicon")) asked.hasIcon = false;
    else if (is(L"/data")) asked.hasData = true;
    else if (is(L"/folder")) {
      // In "D:\Colur\" Windows takes the last two marks for one letter of the name, so the mark comes along.
      const std::wstring said = next(n);
      asked.folder = RealName(said.substr(0, said.find(L'"')));
    }
    else if (is(L"/language")) Speak(next(n).c_str());
    else if (is(L"/tell")) asked.tell = reinterpret_cast<HWND>(static_cast<UINT_PTR>(_wcstoui64(next(n).c_str(), nullptr, 10)));
    else if (is(L"/pictures")) asked.pictures = next(n);
    // The browser and its updater ask for these.
    else if (is(L"/PostUpdate") || is(L"/SetAsDefaultAppUser") || is(L"/SetAsDefaultAppGlobal") || is(L"/ShowShortcuts") || is(L"/HideShortcuts")) asked.isAfterUpdate = true;
  }
  LocalFree(parts);
  return asked;
}

std::wstring Self() {
  wchar_t path[32768];
  GetModuleFileNameW(nullptr, path, ARRAYSIZE(path));
  return path;
}

/** With `asker`, a window of ours, it gets the rights of an administrator. Windows asks the person first, in front of that
 * window. Without one its question may only blink in the taskbar. */
HANDLE Start(const std::wstring& program, const std::wstring& line, HWND asker = nullptr) {
  SHELLEXECUTEINFOW how{sizeof(how)};
  how.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
  how.hwnd = asker;
  how.lpVerb = asker ? L"runas" : L"open";
  how.lpFile = program.c_str();
  how.lpParameters = line.c_str();
  how.nShow = SW_SHOWNORMAL;
  return ShellExecuteExW(&how) ? how.hProcess : nullptr;
}

bool IsAdministrator() {
  BOOL is = FALSE;
  PSID group = nullptr;
  SID_IDENTIFIER_AUTHORITY windows = SECURITY_NT_AUTHORITY;
  if (AllocateAndInitializeSid(&windows, 2, SECURITY_BUILTIN_DOMAIN_RID, DOMAIN_ALIAS_RID_ADMINS, 0, 0, 0, 0, 0, 0, &group)) CheckTokenMembership(nullptr, group, &is);
  FreeSid(group);
  return is;
}

/* ---- The window and what it says */

enum Id { START = 100, OPTIONS, BACK, ICON, FOR_ALL, CHOOSE, OPEN, RETRY, ONLY_ME, LEAVE, REMOVE, DATA };

constexpr Letters NAME{34, 700}, TITLE{24, 700}, NOTE{15.5f}, SMALL{13.5f}, TINY{12.5f};
constexpr float MIDDLE = Window::WIDTH / 2, WIDE = Window::WIDTH;
constexpr D2D1_RECT_F LOGO = {MIDDLE - 48, 80, MIDDLE + 48, 176}, MAIN = {MIDDLE - 150, 398, MIDDLE + 150, 448}, SECOND = {MIDDLE - 110, 460, MIDDLE + 110, 496};

class Setup {
 public:
  explicit Setup(const Asked& asked) : asked_(asked), isRemoval_(asked.isRemoval) {
    wanted_.hasIcon = asked.hasIcon;
    isInstalled_ = FindInstalled(wanted_.place, false, isRemoval_ ? asked.folder : L"");
    if (isRemoval_) {
      if (!isInstalled_) wanted_.place = {asked.folder, false};
      return;
    }
    if (isInstalled_) {
      // Whoever has thrown the icon away does not want it back.
      wanted_.hasIcon = false;
      return;
    }
    wanted_.place = UsualPlace(asked.isForAll || IsAdministrator());
    if (!asked.folder.empty()) GoTo(asked.folder);
  }

  int Run() {
    if (!window_.Prepare()) return 1;
    window_.onPress = [this](int id) { Press(id); };
    window_.onClose = [this] { Leave(); };
    window_.onMessage = [this](UINT message, WPARAM wide, LPARAM low) { Hear(message, wide, low); };
    if (!asked_.pictures.empty()) return SavePictures();
    window_.Show(isRemoval_ ? AskScene() : Archive().Open() ? FirstScene() : TroubleScene(Outcome::Damaged));
    if (!window_.Open(isRemoval_ ? words().removeTitle : words().installTitle)) return 1;
    CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&taskbar_));
    window_.Loop();
    isStopped_ = true;
    if (worker_.joinable()) worker_.join();
    return 0;
  }

 private:
  /* ---- Scenes */

  /** Words in the middle of the window. Says where they end. */
  float Write(Scene& scene, const std::wstring& what, float top, Letters letters, Colour colour = Colour::Ink, float width = 340) {
    const float bottom = top + window_.HeightOf(what, letters, width);
    scene.texts.push_back({what, RectF(MIDDLE - width / 2, top, MIDDLE + width / 2, bottom), letters, colour, true});
    return bottom;
  }

  Scene FirstScene() {
    Scene scene;
    scene.logo = LOGO;
    const auto& w = words();
    const int age = isInstalled_ ? CompareVersions(VersionIn(wanted_.place.folder), VERSION) : -1;
    const bool isNewer = isInstalled_ && age > 0, isSame = isInstalled_ && !age;
    float end = Write(scene, BRAND, 200, NAME, Colour::Ink, 400);
    end = Write(scene, isNewer ? w.newer : isSame ? w.same : isInstalled_ ? w.older : w.welcome, end + 12, NOTE, Colour::Soft);
    if (isInstalled_ && !isNewer && IsOpen(wanted_.place)) Write(scene, w.isOpen, end + 12, SMALL, Colour::Accent);
    const int main = isNewer ? OPEN : START;
    scene.buttons.push_back({main, Kind::Primary, MAIN, isNewer ? w.open : isSame ? w.again : isInstalled_ ? w.update : w.install});
    if (isSame) scene.buttons.push_back({OPEN, Kind::Quiet, SECOND, w.open});
    if (!isInstalled_) scene.buttons.push_back({OPTIONS, Kind::Quiet, SECOND, w.options});
    scene.enter = main;
    return scene;
  }

  Scene OptionsScene() {
    Scene scene;
    const auto& w = words();
    const float left = 28, right = WIDE - 28, inside = right - left;
    scene.texts.push_back({w.options, RectF(left, 60, right, 92), TITLE});
    const float first = 116, second = first + 64, third = second + 76, end = third + 76;
    scene.panel = RectF(left, first, right, end);
    scene.lines = {second, third};
    // The answers come first for the keyboard, and the way back last.
    scene.buttons.push_back({ICON, Kind::Switch, RectF(left, first, right, second), w.desktop, L"", Picture::Desktop, wanted_.hasIcon});
    scene.buttons.push_back({FOR_ALL, Kind::Switch, RectF(left, second, right, third), w.forAll, IsAdministrator() ? L"" : w.forAllNote, Picture::Everyone, wanted_.place.isForAll});
    const Letters name{14.5f, 500}, path{13};
    const float words = inside - 52 - 118;
    scene.marks.push_back({Picture::Folder, left + 27, third + 38});
    scene.texts.push_back({w.folder, RectF(left + 52, third + 17, left + 52 + words, third + 38), name});
    scene.texts.push_back({window_.Shorten(wanted_.place.folder, path, words), RectF(left + 52, third + 38, left + 52 + words, third + 58), path, Colour::Soft});
    scene.buttons.push_back({CHOOSE, Kind::Plain, RectF(right - 104, third + 21, right - 16, third + 55), w.change, std::wstring(w.folder) + L": " + wanted_.place.folder});
    const std::wstring room = w.room(RoomNeeded(), RoomIn(wanted_.place.folder));
    scene.texts.push_back({room, RectF(left + 2, end + 12, right, end + 12 + window_.HeightOf(room, path, inside)), path, Colour::Soft});
    scene.buttons.push_back({START, Kind::Primary, MAIN, w.install});
    scene.buttons.push_back({BACK, Kind::Round, RectF(14, 8, 46, 40), w.back, L"", Picture::Back});
    scene.enter = START;
    scene.escape = BACK;
    return scene;
  }

  Scene WorkScene(const wchar_t* step) {
    Scene scene;
    const auto& w = words();
    scene.logo = LOGO;
    const bool isUpdate = isInstalled_ && CompareVersions(VersionIn(wanted_.place.folder), VERSION);
    Write(scene, isRemoval_ ? w.removing : isUpdate ? w.updating : w.installing, 200, TITLE);
    scene.bar = RectF(MAIN.left, 420, MAIN.right, 426);
    Write(scene, step, 438, SMALL, Colour::Soft);
    if (isRemoval_) return scene;
    scene.tipBox = RectF(64, 268, WIDE - 64, 340);
    const Picture pictures[] = {Picture::Film, Picture::Cookie, Picture::Voice, Picture::Search};
    for (int n = 0; n < 4; n++) scene.tips.push_back({pictures[n], w.tips[n]});
    return scene;
  }

  /** Until the browser's own window is there. */
  Scene OpeningScene() {
    Scene scene;
    scene.logo = LOGO;
    Write(scene, words().opening, 200, TITLE);
    return scene;
  }

  Scene EndScene() {
    Scene scene;
    scene.logo = LOGO;
    const auto& w = words();
    if (!isRemoval_) {
      Write(scene, w.opening, Write(scene, w.ready, 200, TITLE) + 10, NOTE, Colour::Soft);
      return scene;
    }
    scene.sign = Picture::Check;
    Write(scene, asked_.hasData ? w.gone : w.stayed, Write(scene, w.removed, 200, TITLE, Colour::Ink, 380) + 10, NOTE, Colour::Soft);
    scene.buttons.push_back({LEAVE, Kind::Primary, MAIN, w.leave});
    scene.enter = LEAVE;
    return scene;
  }

  Scene TroubleScene(Outcome outcome) {
    Scene scene;
    scene.logo = LOGO;
    scene.sign = Picture::Warning;
    const auto& w = words();
    const bool canBeOnlyMine = wanted_.place.isForAll && !isRemoval_ && !isInstalled_;
    const auto& said = outcome == Outcome::Damaged ? w.damaged
                       : outcome == Outcome::NoRoom ? (isInstalled_ ? w.noRoomHere : w.noRoom)
                       : outcome == Outcome::InUse ? w.inUse
                       : outcome == Outcome::NoRight && canBeOnlyMine ? w.noRight
                       : outcome == Outcome::NoRight && !isRemoval_ && !isInstalled_ ? w.noRightOther
                       : outcome == Outcome::NoRight && wanted_.place.isForAll ? w.noRightAll
                       : outcome == Outcome::Unfinished ? w.unfinished
                       : isRemoval_ ? w.notRemoved
                                    : w.failed;
    const float end = Write(scene, said[1], Write(scene, said[0], 200, TITLE, Colour::Ink, 380) + 10, NOTE, Colour::Soft, 360);
    if (outcome == Outcome::NoRoom) Write(scene, w.room(RoomNeeded(), RoomIn(wanted_.place.folder)), end + 14, SMALL, Colour::Soft, 400);
    if (!detail_.empty() && (outcome == Outcome::Failed || outcome == Outcome::Unfinished)) Write(scene, w.code + detail_, end + 14, TINY, Colour::Soft);
    // In the same folder it would only fail again, so there the blue button leads to another one.
    const bool isFolder = outcome == Outcome::NoRight && !canBeOnlyMine && !isRemoval_ && !isInstalled_;
    const int main = outcome == Outcome::Damaged ? LEAVE : isFolder ? OPTIONS : outcome == Outcome::NoRight && canBeOnlyMine ? ONLY_ME : RETRY;
    scene.buttons.push_back({main, Kind::Primary, MAIN, main == LEAVE ? w.leave : main == OPTIONS ? w.options : main == ONLY_ME ? w.onlyMe : w.retry});
    if (outcome == Outcome::NoRoom && !isRemoval_ && !isInstalled_) scene.buttons.push_back({OPTIONS, Kind::Quiet, SECOND, w.options});
    else if (main != LEAVE) scene.buttons.push_back({LEAVE, Kind::Quiet, SECOND, w.leave});
    scene.enter = main;
    return scene;
  }

  Scene AskScene(bool hasKeys = HasKeys()) {
    Scene scene;
    // Whoever has it open is told that it closes. Everything stands a little higher then.
    const bool isOpen = IsOpen(wanted_.place);
    scene.logo = isOpen ? RectF(MIDDLE - 36, 44, MIDDLE + 36, 116) : RectF(MIDDLE - 40, 64, MIDDLE + 40, 144);
    const auto& w = words();
    const float top = Write(scene, w.askRemove, isOpen ? 134 : 164, TITLE, Colour::Ink, 400) + 10;
    const std::wstring goes = std::wstring(w.goesToo) + (hasKeys ? w.keysStay : L"");
    Write(scene, asked_.hasData ? goes : w.staysHere, top, NOTE, Colour::Soft, 370);
    // The switch stays where it is, whichever of the two sentences stands above it.
    float end = top + std::max(window_.HeightOf(w.staysHere, NOTE, 370), window_.HeightOf(goes, NOTE, 370));
    if (isOpen) end = Write(scene, w.closesNow, end + 8, SMALL, Colour::Accent, 370);
    scene.panel = RectF(36, end + 22, WIDE - 36, end + 22 + 76);
    // From above to below, also for the keyboard and for screen readers.
    scene.buttons.push_back({DATA, Kind::Switch, scene.panel, w.alsoData, w.alsoDataNote, Picture::Delete, asked_.hasData});
    scene.buttons.push_back({REMOVE, asked_.hasData ? Kind::Danger : Kind::Primary, MAIN, w.remove});
    scene.buttons.push_back({LEAVE, Kind::Quiet, SECOND, w.no});
    scene.enter = REMOVE;
    return scene;
  }

  /* ---- What people do */

  void Press(int id) {
    switch (id) {
      case OPTIONS:
        window_.Show(OptionsScene());
        break;
      case BACK:
        window_.Show(FirstScene());
        break;
      case ICON:
        wanted_.hasIcon = !wanted_.hasIcon;
        window_.Change(OptionsScene());
        break;
      case FOR_ALL: {
        const bool isUsual = wanted_.place.folder == UsualPlace(wanted_.place.isForAll).folder;
        wanted_.place.isForAll = !wanted_.place.isForAll;
        if (isUsual) wanted_.place = UsualPlace(wanted_.place.isForAll);
        window_.Change(OptionsScene());
        break;
      }
      case CHOOSE:
        Choose();
        break;
      case ONLY_ME:
        // The folder that was chosen stays, if one's own rights are enough for it.
        if (IsAllowed(wanted_.place.folder)) wanted_.place.isForAll = false;
        else wanted_.place = UsualPlace(false);
        Begin();
        break;
      case START:
      case RETRY:
      case REMOVE:
        Begin();
        break;
      case DATA:
        asked_.hasData = !asked_.hasData;
        window_.Change(AskScene());
        break;
      case OPEN:
        window_.Show(OpeningScene());
        OpenBrowser();
        break;
      case LEAVE:
        Leave();
        break;
    }
  }

  /** What is written outside of one's own folders belongs to everybody, and Windows asks for the rights. */
  void GoTo(const std::wstring& folder) {
    wanted_.place.folder = OwnFolder(folder);
    if (!IsAllowed(wanted_.place.folder)) wanted_.place.isForAll = true;
  }

  void Choose() {
    ComPtr<IFileOpenDialog> dialog;
    ComPtr<IShellItem> item;
    PWSTR path = nullptr;
    DWORD how = 0;
    if (FAILED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&dialog)))) return;
    dialog->GetOptions(&how);
    dialog->SetOptions(how | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM);
    if (FAILED(dialog->Show(window_.Handle())) || FAILED(dialog->GetResult(&item)) || FAILED(item->GetDisplayName(SIGDN_FILESYSPATH, &path))) return;
    GoTo(path);
    CoTaskMemFree(path);
    window_.Change(OptionsScene());
  }

  void Begin() {
    if (worker_.joinable()) worker_.join();
    isStopped_ = false;
    RemovePropW(window_.Handle(), STOPPED);
    isWorking_ = true;
    // Also after a first try that closed it and then did not work.
    wasOpen_ = wasOpen_ || ((isRemoval_ || isInstalled_) && IsOpen(wanted_.place));
    if (const auto lines = LinesOfOpen(wanted_.place); !lines.empty()) lines_ = lines;
    const bool needsRights = wanted_.place.isForAll && !IsAdministrator();
    step_ = needsRights ? Asking : static_cast<int>(isRemoval_ ? Step::Finish : Step::Unpack);
    window_.Show(WorkScene(NameOf(step_)));
    worker_ = std::thread([this, needsRights, to = window_.Handle()] {
      const HRESULT ready = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
      std::wstring detail;
      const Tell tell = [&](double part, Step step) {
        PostMessageW(to, WM_FAR, static_cast<WPARAM>(std::lround(part * 1000)), static_cast<LPARAM>(step));
        return !isStopped_;
      };
      const std::wstring keys = isRemoval_ && asked_.hasData ? KeepKeys(wanted_.place) : L"";
      const Outcome outcome = needsRights ? WorkWithRights(to) : isRemoval_ ? Remove(wanted_.place, tell, detail) : Install(wanted_, tell, detail);
      // The rights can come from another account, which does not reach what Windows knows for this person.
      if (isRemoval_ && outcome == Outcome::Done && needsRights) {
        RemoveIcons(wanted_.place);
        Unregister(wanted_.place);
      }
      // What a person kept belongs to them, so this never happens under the name of an administrator.
      if (isRemoval_ && outcome == Outcome::Done && asked_.hasData) RemoveData(keys);
      else if (!keys.empty()) DeleteFileW(keys.c_str());
      detail_ = detail;
      PostMessageW(to, WM_ENDED, static_cast<WPARAM>(outcome), 0);
      if (SUCCEEDED(ready)) CoUninitialize();
    });
  }

  /** The same program once more, this time with the rights. Windows asks the person first. */
  Outcome WorkWithRights(HWND to) {
    const std::wstring line = std::wstring(L"/work ") + (isRemoval_ ? L"/remove " : L"") + (wanted_.place.isForAll ? L"/all " : L"") + (wanted_.hasIcon ? L"" : L"/noicon ") + L"/language " + Language() + L" /tell " + std::to_wstring(reinterpret_cast<UINT_PTR>(to)) + L" /folder \"" + wanted_.place.folder + L"\"";
    const HANDLE helper = Start(Self(), line, to);
    if (!helper) return Outcome::NoRight;
    WaitForSingleObject(helper, INFINITE);
    DWORD code = static_cast<DWORD>(Outcome::Failed);
    GetExitCodeProcess(helper, &code);
    CloseHandle(helper);
    return code <= static_cast<DWORD>(Outcome::Unfinished) ? static_cast<Outcome>(code) : Outcome::Failed;
  }

  const wchar_t* NameOf(int step) const {
    const auto& w = words();
    return step == Asking ? w.asksWindows : step == static_cast<int>(Step::Unpack) ? w.unpack : step == static_cast<int>(Step::Close) ? w.close : isRemoval_ ? w.takingAway : w.finish;
  }

  void Hear(UINT message, WPARAM wide, LPARAM low) {
    if (message == WM_FAR && isWorking_) {
      const double part = std::min<double>(static_cast<double>(wide) / 1000, 1);
      window_.SetProgress(part);
      if (taskbar_) taskbar_->SetProgressValue(window_.Handle(), static_cast<ULONGLONG>(part * 1000), 1000);
      if (step_ != static_cast<int>(low)) {
        step_ = static_cast<int>(low);
        // Closing the browser is only worth a word when it was open.
        if (step_ != static_cast<int>(Step::Close) || wasOpen_) window_.Change(WorkScene(NameOf(step_)));
      }
    }
    if (message == WM_ENDED) {
      isWorking_ = false;
      if (taskbar_) taskbar_->SetProgressState(window_.Handle(), TBPF_NOPROGRESS);
      const auto outcome = static_cast<Outcome>(wide);
      if (outcome == Outcome::Stopped) {
        window_.Close();
        return;
      }
      window_.Show(outcome == Outcome::Done ? EndScene() : TroubleScene(outcome));
      if (outcome == Outcome::Done && !isRemoval_) OpenBrowser();
    }
    if (message == WM_VISIBLE_NOW) window_.Close();
  }

  /** The cross. While files are copied it stops that, and nothing has changed on the computer. The short moment in which the
   * new files take the place of the old ones is not interrupted. */
  void Leave() {
    if (!isWorking_) {
      // It was promised that the browser opens again. That is also true when the update did not work.
      if (!isRemoval_ && wasOpen_ && !IsOpen(wanted_.place)) StartAll();
      window_.Close();
    }
    else if (!isRemoval_ && step_ == static_cast<int>(Step::Unpack)) {
      isStopped_ = true;
      SetPropW(window_.Handle(), STOPPED, reinterpret_cast<HANDLE>(1));
    }
  }

  /** Whoever had the browser open has it again, with their pages. */
  void StartAll() {
    if (!wasOpen_) lines_ = {L""};
    else if (lines_.empty()) lines_ = {L"-os-restarted"};
    for (const auto& line : lines_) {
      if (const HANDLE process = Start(wanted_.place.Program(), line)) CloseHandle(process);
    }
  }

  /** Opens it and stays until its window is there, so nobody looks at an empty screen. */
  void OpenBrowser() {
    AllowSetForegroundWindow(ASFW_ANY);
    StartAll();
    wasOpen_ = false;
    if (worker_.joinable()) worker_.join();
    worker_ = std::thread([this, to = window_.Handle(), program = wanted_.place.Program()] {
      for (int n = 0; n < 600 && !isStopped_ && !HasWindow(program); n++) Sleep(100);
      Sleep(350);
      PostMessageW(to, WM_VISIBLE_NOW, 0, 0);
    });
  }

  static bool HasWindow(const std::wstring& program) {
    struct Search {
      const std::wstring& program;
      bool isFound;
    } search{program, false};
    EnumWindows(
        [](HWND window, LPARAM to) -> BOOL {
          auto& [program, isFound] = *reinterpret_cast<Search*>(to);
          wchar_t kind[64], path[32768];
          DWORD process = 0, size = ARRAYSIZE(path);
          if (!IsWindowVisible(window) || !GetClassNameW(window, kind, ARRAYSIZE(kind)) || wcscmp(kind, L"MozillaWindowClass")) return TRUE;
          GetWindowThreadProcessId(window, &process);
          const HANDLE handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, process);
          isFound = handle && QueryFullProcessImageNameW(handle, 0, path, &size) && !_wcsicmp(path, program.c_str());
          if (handle) CloseHandle(handle);
          return !isFound;
        },
        reinterpret_cast<LPARAM>(&search));
    return search.isFound;
  }

  /* ---- Pictures of every scene, to look at them without installing anything */

  int SavePictures() {
    int problems = 0;
    for (const auto* language : {L"el", L"en"}) {
      Speak(language);
      for (const bool isDark : {false, true}) {
        const auto save = [&](const wchar_t* name, Scene scene, double progress = 0) {
          window_.Show(std::move(scene));
          problems += !window_.Save(asked_.pictures + L"\\" + name + L"-" + language + (isDark ? L"-dark" : L"-light") + L".png", 1.5f, isDark, progress);
        };
        isRemoval_ = isInstalled_ = asked_.hasData = false;
        wanted_.place = UsualPlace(false);
        save(L"1-first", FirstScene());
        save(L"2-options", OptionsScene());
        save(L"3-asking", WorkScene(NameOf(Asking)), 0.02);
        isInstalled_ = true;
        save(L"1-first-older", FirstScene());
        save(L"3-closing", WorkScene(words().close), 0.87);
        save(L"5-trouble-no-room-update", TroubleScene(Outcome::NoRoom));
        wanted_.place.isForAll = true;
        save(L"5-trouble-no-right-update", TroubleScene(Outcome::NoRight));
        wanted_.place.isForAll = isInstalled_ = false;
        save(L"5-trouble-no-right-folder", TroubleScene(Outcome::NoRight));
        save(L"3-work", WorkScene(words().unpack), 0.42);
        save(L"4-ready", EndScene());
        detail_ = L"new-1450";
        for (const auto outcome : {Outcome::Damaged, Outcome::NoRoom, Outcome::InUse, Outcome::NoRight, Outcome::Failed}) {
          wanted_.place.isForAll = outcome == Outcome::NoRight;
          save((L"5-trouble-" + std::to_wstring(static_cast<int>(outcome))).c_str(), TroubleScene(outcome));
        }
        isRemoval_ = true;
        save(L"6-ask", AskScene());
        save(L"9-stayed", EndScene());
        save(L"9-not-removed", TroubleScene(Outcome::Failed));
        asked_.hasData = true;
        save(L"7-ask-data", AskScene(false));
        save(L"7-ask-data-keys", AskScene(true));
        save(L"8-removing", WorkScene(words().finish), 0.7);
        save(L"9-gone", EndScene());
      }
    }
    return problems;
  }

  static constexpr int Asking = -1;
  Asked asked_;
  bool isRemoval_, isInstalled_ = false, isWorking_ = false, wasOpen_ = false;
  Wanted wanted_;
  std::vector<std::wstring> lines_;
  Window window_;
  std::thread worker_;
  std::atomic<bool> isStopped_{false};
  int step_ = 0;
  std::wstring detail_;
  ComPtr<ITaskbarList3> taskbar_;
};

/* ---- Without a window */

/** Whoever gave the rights may have another account. Without this it does not see what the first person has open. */
void SeeOthers() {
  HANDLE token = nullptr;
  TOKEN_PRIVILEGES wanted{1, {{{}, SE_PRIVILEGE_ENABLED}}};
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES, &token)) return;
  if (LookupPrivilegeValueW(nullptr, SE_DEBUG_NAME, &wanted.Privileges[0].Luid)) AdjustTokenPrivileges(token, FALSE, &wanted, 0, nullptr, nullptr);
  CloseHandle(token);
}

/** The one with the rights: does the work and tells the window of the other one. */
int Work(const Asked& asked) {
  SeeOthers();
  const Tell tell = [&](double part, Step step) {
    if (asked.tell) PostMessageW(asked.tell, WM_FAR, static_cast<WPARAM>(std::lround(part * 1000)), static_cast<LPARAM>(step));
    return !asked.tell || !GetPropW(asked.tell, STOPPED);
  };
  std::wstring detail;
  const Place place{asked.folder, asked.isForAll};
  if (place.folder.empty()) return static_cast<int>(Outcome::Failed);
  return static_cast<int>(asked.isRemoval ? Remove(place, tell, detail) : Install({place, asked.hasIcon}, tell, detail));
}

/** For whoever looks after many computers. */
int Quietly(const Asked& asked) {
  Place place;
  const bool isInstalled = FindInstalled(place, asked.isForAll, asked.isRemoval ? asked.folder : L"");
  if (!isInstalled) {
    place = UsualPlace(asked.isForAll || IsAdministrator());
    // Whoever has it already gets the new one in the same place, as in the window. The old one would stay behind otherwise.
    if (!asked.folder.empty()) place.folder = asked.isRemoval ? asked.folder : OwnFolder(asked.folder);
  }
  std::wstring detail;
  const Tell tell = [](double, Step) { return true; };
  const std::wstring keys = asked.isRemoval && asked.hasData ? KeepKeys(place) : L"";
  const Outcome outcome = asked.isRemoval ? Remove(place, tell, detail) : Install({place, !isInstalled && asked.hasIcon}, tell, detail);
  if (asked.isRemoval && asked.hasData && outcome == Outcome::Done) RemoveData(keys);
  else if (!keys.empty()) DeleteFileW(keys.c_str());
  return static_cast<int>(outcome);
}

/** Whoever presses twice gets the window that is there already. */
bool IsThereAlready() {
  CreateMutexW(nullptr, FALSE, L"Local\\" BRAND L"-setup");
  if (GetLastError() != ERROR_ALREADY_EXISTS) return false;
  const HWND other = FindWindowW(L"BrowserSetup", nullptr);
  if (IsIconic(other)) ShowWindow(other, SW_RESTORE);
  SetForegroundWindow(other);
  return true;
}

/** The remover works from a copy of itself, which cannot delete itself. The next one that comes along does it. */
void SweepUp() {
  wchar_t temporary[MAX_PATH + 1];
  GetTempPathW(ARRAYSIZE(temporary), temporary);
  WIN32_FIND_DATAW found;
  const HANDLE search = FindFirstFileW((temporary + std::wstring(BRAND L"-remove-*")).c_str(), &found);
  if (search == INVALID_HANDLE_VALUE) return;
  do {
    const std::wstring folder = temporary + std::wstring(found.cFileName);
    if (DeleteFileW((folder + L"\\" BRAND L".exe").c_str())) RemoveDirectoryW(folder.c_str());
  } while (FindNextFileW(search, &found));
  FindClose(search);
}

#ifndef CARRIES
std::wstring ParentOf(const std::wstring& path) { return path.substr(0, path.find_last_of(L'\\')); }

/** A program cannot delete itself, so a copy in the folder for temporary files does the work. */
int GoElsewhere(const Asked& asked) {
  wchar_t temporary[MAX_PATH + 1];
  GetTempPathW(ARRAYSIZE(temporary), temporary);
  const std::wstring folder = temporary + std::wstring(BRAND L"-remove-") + std::to_wstring(GetCurrentProcessId()), copy = folder + L"\\" BRAND L".exe";
  if (!CreateDirectoryW(folder.c_str(), nullptr) || !CopyFileW(Self().c_str(), copy.c_str(), FALSE)) return 1;
  AllowSetForegroundWindow(ASFW_ANY);
  const HANDLE process = Start(copy, std::wstring(L"/remove /language ") + Language() + (asked.isQuiet ? L" /S" : L"") + (asked.hasData ? L" /data" : L"") + L" /folder \"" + ParentOf(ParentOf(Self())) + L"\"");
  if (!process) return 1;
  CloseHandle(process);
  return 0;
}

/** After an update other things may be true of the browser. A copy that was never installed stays unknown to Windows. */
int AfterUpdate() {
  const std::wstring folder = ParentOf(ParentOf(Self()));
  Place place;
  if (!FindInstalled(place, false, RealName(folder))) return 0;
  const bool isRegistered = Register(place);
  TellWindows();
  return isRegistered ? 0 : 1;
}
#endif

}  // namespace

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
  // Beside a downloaded file there may lie anything. Nothing from there is loaded.
  SetDllDirectoryW(L"");
  SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
  const Asked asked = Read();
  if (!IsWindows10OrGreater()) {
    MessageBoxW(nullptr, Language() == std::wstring(L"el") ? L"Χρειάζονται Windows 10 ή νεότερα." : L"Windows 10 or newer is needed.", BRAND, MB_ICONINFORMATION);
    return 1;
  }
  if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE))) return 1;
  if (asked.isWork) return Work(asked);
#ifndef CARRIES
  if (asked.isAfterUpdate) return AfterUpdate();
  if (!asked.isRemoval && asked.pictures.empty()) {
    SweepUp();
    return GoElsewhere(asked);
  }
#else
  SweepUp();
#endif
  if (asked.isQuiet) return Quietly(asked);
  if (asked.pictures.empty() && IsThereAlready()) return 0;
  return Setup(asked).Run();
}
