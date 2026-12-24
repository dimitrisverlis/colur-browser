// The one window of the installer, in the look of the browser: flat, one thin line around it, the glass of Windows behind it.
// It draws everything itself. Behind every button there is still a real button of Windows, which nobody sees: the keyboard
// and screen readers know what to do with those.
#pragma once
#include <windows.h>

#include <d2d1.h>
#include <dwrite_3.h>
#include <wincodec.h>
#include <wrl/client.h>

#include <functional>
#include <map>
#include <string>
#include <tuple>
#include <vector>

/** The numbers under which the pictures stand in the program (scripts/setup.mjs). */
enum class Picture { None = 0, Logo = 100, Minimise, Close, Back, Check, Warning, Desktop, Everyone, Folder, Delete, Film, Cookie, Voice, Search };

enum class Colour { Ink, Soft, Accent, OnPrimary };

struct Letters {
  float size;
  int weight = 400;
};

struct Text {
  std::wstring words;
  D2D1_RECT_F box;
  Letters letters;
  Colour colour = Colour::Ink;
  bool isCentred = false;
};

enum class Kind {
  Primary,  // the one that leads on
  Danger,   // the same, when something is taken away
  Plain,
  Quiet,   // only its words
  Switch,  // a whole row with an answer at its end
  Round,   // only a picture
};

struct Button {
  int id;
  Kind kind;
  D2D1_RECT_F box;
  std::wstring words, note;
  Picture picture = Picture::None;
  bool isOn = false;
};

struct Tip {
  Picture picture;
  std::wstring words;
};

/** A small picture beside some words. */
struct Mark {
  Picture picture;
  float x, y;
};

/** Everything that stands in the window at one time. */
struct Scene {
  D2D1_RECT_F logo{};
  /** A large sign in the place of the logo. */
  Picture sign = Picture::None;
  D2D1_RECT_F panel{};
  std::vector<float> lines;
  std::vector<Text> texts;
  std::vector<Mark> marks;
  std::vector<Button> buttons;
  D2D1_RECT_F bar{};
  D2D1_RECT_F tipBox{};
  std::vector<Tip> tips;
  /** What Enter and Escape press. */
  int enter = 0, escape = 0;
};

class Window {
 public:
  static constexpr float WIDTH = 460, HEIGHT = 540;

  /** Makes everything that is needed for drawing. */
  bool Prepare();
  bool Open(const wchar_t* title);
  /** Until the window is gone. */
  int Loop();
  void Close();
  HWND Handle() const { return window_; }

  /** Another scene takes the place of this one. */
  void Show(Scene scene);
  /** The same scene with other answers: nothing moves. */
  void Change(Scene scene);

  void SetProgress(double part);
  float HeightOf(const std::wstring& words, Letters letters, float width);
  /** A path that is too long loses something in its middle. */
  std::wstring Shorten(const std::wstring& path, Letters letters, float width);

  std::function<void(int)> onPress;
  /** The cross, Alt F4 and Escape. */
  std::function<void()> onClose;
  std::function<void(UINT, WPARAM, LPARAM)> onMessage;

  /** Draws the scene as it stands, without a window, into a picture file. */
  bool Save(const std::wstring& file, float scale, bool isDark, double progress);

 private:
  struct Look;
  struct Pen;
  static LRESULT CALLBACK Hear(HWND, UINT, WPARAM, LPARAM);
  static LRESULT CALLBACK HearButton(HWND, UINT, WPARAM, LPARAM, UINT_PTR, DWORD_PTR);
  LRESULT On(UINT, WPARAM, LPARAM);
  void Dress();
  void Place(const Scene& scene, bool keepsFocus);
  void Paint(HDC to);
  void Draw(ID2D1RenderTarget* target, double now);
  void DrawScene(Pen& pen, const Scene& scene, double now, bool isLeaving);
  void DrawButton(Pen& pen, const Button& button, double now);
  void DrawBar(Pen& pen, const Scene& scene, double now);
  void Move();
  bool LoadLetters();
  Microsoft::WRL::ComPtr<IDWriteTextLayout> Lay(const std::wstring& words, Letters letters, float width, bool isCentred);
  Microsoft::WRL::ComPtr<ID2D1Bitmap> PictureOf(ID2D1RenderTarget* target, Picture picture, float size, D2D1_COLOR_F colour);

  HWND window_ = nullptr;
  HWND progressForReaders_ = nullptr;
  /** Says the name of a button that is only a picture. */
  HWND hints_ = nullptr;
  std::map<int, HWND> buttons_;
  std::vector<HWND> words_;
  Scene scene_, before_;
  bool hasBefore_ = false;
  double beforeAt_ = 0;
  double shownAt_ = 0, barAt_ = 0, changedAt_ = 0;
  double progress_ = 0, shownProgress_ = 0, lastTick_ = 0;
  int hovered_ = 0, pressed_ = 0;
  /** The button that had the keyboard when the window was left. */
  int left_ = 0;
  std::map<int, double> warmth_;
  bool isByKeys_ = false, isActive_ = true, isDark_ = false, isPlain_ = false, hasGlass_ = false, isStill_ = false;
  float scale_ = 1;

  Microsoft::WRL::ComPtr<ID2D1Factory> draws_;
  Microsoft::WRL::ComPtr<IDWriteFactory> writes_;
  Microsoft::WRL::ComPtr<IWICImagingFactory> reads_;
  Microsoft::WRL::ComPtr<ID2D1DCRenderTarget> target_;
  Microsoft::WRL::ComPtr<IDWriteInMemoryFontFileLoader> loader_;
  Microsoft::WRL::ComPtr<IDWriteFontCollection1> latin_, greek_;
  Microsoft::WRL::ComPtr<IDWriteFontFallback> fallback_;
  std::map<std::tuple<ID2D1RenderTarget*, int, int, UINT32>, Microsoft::WRL::ComPtr<ID2D1Bitmap>> pictures_;
};
