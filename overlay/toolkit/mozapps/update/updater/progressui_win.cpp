/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The small window while a new version takes the place of the old one, in the
// look of the browser and in the place of Firefox's grey dialog. Only slow
// computers ever show it. It uses nothing but what every Windows has loaded
// anyway, because this program can run with the rights of an administrator.

#include <windows.h>

#include <algorithm>

#include "progressui.h"
#include "resource.h"

static volatile float sProgress = 0;  // between 0 and 100
static volatile bool sQuit = false;
static bool sIndeterminate = false;

namespace {

constexpr int WIDTH = 400, HEIGHT = 128, TICK = 1;

struct Words {
  const wchar_t *title, *note;
};
constexpr Words GREEK = {L"Το {{name}} ενημερώνεται", L"Σε λίγο θα ανοίξει μόνο του, με τις σελίδες σας."};
constexpr Words ENGLISH = {L"{{name}} is being updated", L"It will open by itself in a moment, with your pages."};

/** The same colours as in tokens.css. */
struct Look {
  COLORREF ground, ink, soft, track, accent;
};
constexpr Look LIGHT = {RGB(241, 245, 249), RGB(15, 23, 42), RGB(71, 85, 105), RGB(221, 226, 233), RGB(0, 87, 245)};
constexpr Look DARK = {RGB(12, 18, 24), RGB(232, 235, 239), RGB(163, 176, 194), RGB(44, 51, 60), RGB(98, 152, 255)};

Look sLook = LIGHT;
int sDpi = 96;
/** What the bar shows. It follows what is true, without jumps. */
double sShown = 0;

int Scaled(int size) { return MulDiv(size, sDpi, 96); }

const Words& Say() {
  const bool isGreek =
      PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_GREEK ||
      PRIMARYLANGID(LANGIDFROMLCID(GetUserDefaultLCID())) == LANG_GREEK;
  return isGreek ? GREEK : ENGLISH;
}

Look FindLook() {
  HIGHCONTRASTW contrast = {sizeof(contrast)};
  if (SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(contrast), &contrast, 0) && (contrast.dwFlags & HCF_HIGHCONTRASTON)) {
    return {GetSysColor(COLOR_WINDOW), GetSysColor(COLOR_WINDOWTEXT), GetSysColor(COLOR_WINDOWTEXT), GetSysColor(COLOR_BTNFACE), GetSysColor(COLOR_HIGHLIGHT)};
  }
  DWORD isLight = 1, size = sizeof(isLight);
  RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", L"AppsUseLightTheme", RRF_RT_REG_DWORD, nullptr, &isLight, &size);
  return isLight ? LIGHT : DARK;
}

/** Round corners and a blue line around it, where Windows can do that. */
void Dress(HWND window) {
  const HMODULE dwm = LoadLibraryExW(L"dwmapi.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
  if (!dwm) return;
  using Set = HRESULT(WINAPI*)(HWND, DWORD, LPCVOID, DWORD);
  if (const auto set = reinterpret_cast<Set>(GetProcAddress(dwm, "DwmSetWindowAttribute"))) {
    const int round = 2;
    set(window, 33 /* DWMWA_WINDOW_CORNER_PREFERENCE */, &round, sizeof(round));
    set(window, 34 /* DWMWA_BORDER_COLOR */, &sLook.accent, sizeof(sLook.accent));
  }
  FreeLibrary(dwm);
}

void Fill(HDC dc, const RECT& box, COLORREF colour) {
  SetDCBrushColor(dc, colour);
  FillRect(dc, &box, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
}

void Write(HDC dc, const wchar_t* words, RECT box, int size, int weight, COLORREF colour) {
  const HFONT font = CreateFontW(-Scaled(size), 0, 0, 0, weight, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
  const HGDIOBJ before = SelectObject(dc, font);
  SetTextColor(dc, colour);
  DrawTextW(dc, words, -1, &box, DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
  SelectObject(dc, before);
  DeleteObject(font);
}

void Paint(HWND window) {
  PAINTSTRUCT paint;
  const HDC screen = BeginPaint(window, &paint);
  RECT all;
  GetClientRect(window, &all);
  const HDC dc = CreateCompatibleDC(screen);
  const HBITMAP picture = CreateCompatibleBitmap(screen, all.right, all.bottom);
  const HGDIOBJ before = SelectObject(dc, picture);

  Fill(dc, all, sLook.ground);
  const int icon = Scaled(44), left = Scaled(24), top = Scaled(24), words = left + icon + Scaled(18);
  if (const auto logo = static_cast<HICON>(LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(IDI_DIALOG), IMAGE_ICON, icon, icon, LR_DEFAULTCOLOR))) {
    DrawIconEx(dc, left, top, logo, icon, icon, 0, nullptr, DI_NORMAL);
    DestroyIcon(logo);
  }
  SetBkMode(dc, TRANSPARENT);
  Write(dc, Say().title, {words, top - Scaled(1), all.right - Scaled(16), top + Scaled(26)}, 18, FW_SEMIBOLD, sLook.ink);
  Write(dc, Say().note, {words, top + Scaled(25), all.right - Scaled(12), top + Scaled(48)}, 14, FW_NORMAL, sLook.soft);

  RECT bar = {left, all.bottom - Scaled(30), all.right - left, all.bottom - Scaled(25)};
  Fill(dc, bar, sLook.track);
  const int width = bar.right - bar.left;
  if (sIndeterminate) {
    const int part = width / 4, at = static_cast<int>(sShown * (width + part)) - part;
    const RECT box = {bar.left + std::max(at, 0), bar.top, bar.left + std::min(at + part, width), bar.bottom};
    Fill(dc, box, sLook.accent);
  } else {
    Fill(dc, {bar.left, bar.top, bar.left + static_cast<int>(sShown * width), bar.bottom}, sLook.accent);
  }

  BitBlt(screen, 0, 0, all.right, all.bottom, dc, 0, 0, SRCCOPY);
  SelectObject(dc, before);
  DeleteObject(picture);
  DeleteDC(dc);
  EndPaint(window, &paint);
}

LRESULT CALLBACK Hear(HWND window, UINT message, WPARAM wide, LPARAM low) {
  switch (message) {
    case WM_NCCALCSIZE:
      if (wide) return 0;  // No title bar: the whole window is ours.
      break;
    case WM_NCHITTEST:
      return HTCAPTION;  // It can be taken anywhere.
    case WM_NCACTIVATE:
      return TRUE;
    case WM_ERASEBKGND:
      return 1;
    case WM_PAINT:
      Paint(window);
      return 0;
    case WM_TIMER:
      if (sQuit) {
        DestroyWindow(window);
        return 0;
      }
      if (sIndeterminate) {
        sShown = sShown >= 1 ? 0 : sShown + 0.012;
      } else {
        sShown += (std::clamp(sProgress / 100.0, 0.0, 1.0) - sShown) * 0.16;
      }
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    case WM_CLOSE:
      return 0;  // Halfway there is no way back.
    case WM_DESTROY:
      PostQuitMessage(0);
      return 0;
  }
  return DefWindowProcW(window, message, wide, low);
}

}  // namespace

int InitProgressUI(int* argc, WCHAR*** argv) { return 0; }

// The words are in here, so there is nothing to look for.
int InitProgressUIStrings() { return 0; }

int ShowProgressUI(bool indeterminate, bool initUIStrings) {
  sIndeterminate = indeterminate;
  if (!indeterminate) {
    // Most of the time it is over before anybody could read this.
    Sleep(500);
    if (sQuit || sProgress > 70.0f) {
      return 0;
    }
  }

  const HINSTANCE self = GetModuleHandleW(nullptr);
  WNDCLASSEXW kind = {sizeof(kind)};
  kind.lpfnWndProc = Hear;
  kind.hInstance = self;
  kind.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  kind.hIcon = LoadIconW(self, MAKEINTRESOURCEW(IDI_DIALOG));
  kind.lpszClassName = L"BrowserUpdate";
  if (!RegisterClassExW(&kind)) {
    return -1;
  }

  sLook = FindLook();
  const HDC screen = GetDC(nullptr);
  sDpi = GetDeviceCaps(screen, LOGPIXELSX);
  ReleaseDC(nullptr, screen);
  RECT place;
  SystemParametersInfoW(SPI_GETWORKAREA, 0, &place, 0);
  const int width = Scaled(WIDTH), height = Scaled(HEIGHT);
  const HWND window = CreateWindowExW(WS_EX_APPWINDOW, kind.lpszClassName, Say().title, WS_OVERLAPPED | WS_CAPTION, (place.left + place.right - width) / 2, (place.top + place.bottom - height) / 2, width, height, nullptr, nullptr, self, nullptr);
  if (!window) {
    return -1;
  }
  Dress(window);
  SetWindowPos(window, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
  SetTimer(window, TICK, 30, nullptr);
  ShowWindow(window, SW_SHOWNORMAL);

  MSG message;
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  return 0;
}

void QuitProgressUI() { sQuit = true; }

void UpdateProgressUI(float progress) {
  sProgress = progress;  // 32-bit writes are atomic
}
