#include "window.h"

#include <initguid.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <oleacc.h>
#include <shellapi.h>
#include <windowsx.h>

#include <algorithm>
#include <cmath>

#include "words.h"

using Microsoft::WRL::ComPtr;
using D2D1::ColorF;
using D2D1::Point2F;
using D2D1::RectF;
using D2D1::RoundedRect;

namespace {

constexpr UINT_PTR TICK = 1;
constexpr int MINIMISE = -1, CLOSE = -2;
constexpr double APPEAR = 0.24, LEAVE = 0.11, MORPH = 0.3, TIP = 5.5, WARM = 0.12;
constexpr float RISE = 9, CONTROL = 6, PANEL = 8;

double Now() {
  static const double frequency = [] {
    LARGE_INTEGER value;
    QueryPerformanceFrequency(&value);
    return static_cast<double>(value.QuadPart);
  }();
  LARGE_INTEGER value;
  QueryPerformanceCounter(&value);
  return value.QuadPart / frequency;
}

float Ease(double part) {
  const double t = std::clamp(part, 0.0, 1.0);
  return static_cast<float>(1 - std::pow(1 - t, 3));
}

float Between(float from, float to, float part) { return from + (to - from) * part; }
D2D1_RECT_F Between(const D2D1_RECT_F& a, const D2D1_RECT_F& b, float t) { return RectF(Between(a.left, b.left, t), Between(a.top, b.top, t), Between(a.right, b.right, t), Between(a.bottom, b.bottom, t)); }
D2D1_COLOR_F Between(const D2D1_COLOR_F& a, const D2D1_COLOR_F& b, float t) { return {Between(a.r, b.r, t), Between(a.g, b.g, t), Between(a.b, b.b, t), Between(a.a, b.a, t)}; }

bool IsEmpty(const D2D1_RECT_F& box) { return box.right <= box.left; }
D2D1_RECT_F Inset(const D2D1_RECT_F& box, float by) { return RectF(box.left + by, box.top + by, box.right - by, box.bottom - by); }
D2D1_COLOR_F Clearer(D2D1_COLOR_F colour, float by) {
  colour.a *= by;
  return colour;
}
D2D1_COLOR_F Of(int system) {
  const COLORREF value = GetSysColor(system);
  return ColorF(GetRValue(value) / 255.f, GetGValue(value) / 255.f, GetBValue(value) / 255.f);
}

bool IsFalse(int question) {
  BOOL answer = TRUE;
  return SystemParametersInfoW(question, 0, &answer, 0) && !answer;
}

bool HasContrast() {
  HIGHCONTRASTW contrast{sizeof(contrast)};
  return SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(contrast), &contrast, 0) && (contrast.dwFlags & HCF_HIGHCONTRASTON);
}

bool IsWindowsDark() {
  DWORD isLight = 1, size = sizeof(isLight);
  RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", L"AppsUseLightTheme", RRF_RT_REG_DWORD, nullptr, &isLight, &size);
  return !isLight;
}

/** Whoever has asked Windows for larger letters gets everything larger here, as in the browser. */
float LetterScale() {
  DWORD percent = 100, size = sizeof(percent);
  RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Accessibility", L"TextScaleFactor", RRF_RT_REG_DWORD, nullptr, &percent, &size);
  return std::clamp<DWORD>(percent, 100, 225) / 100.f;
}

struct Packed {
  const BYTE* data;
  DWORD size;
};
Packed ReadPacked(int id) {
  const HRSRC found = FindResourceW(nullptr, MAKEINTRESOURCEW(id), RT_RCDATA);
  return {static_cast<const BYTE*>(LockResource(LoadResource(nullptr, found))), SizeofResource(nullptr, found)};
}

}  // namespace

/* ---- Colours, the same as in tokens.css */

struct Window::Look {
  D2D1_COLOR_F canvas, tint, surface, ink, soft, rule, ruleStrong, control, controlHover, accent, primary, primaryHover, onPrimary, danger, dangerHover, good, warn;

  static Look Of(bool isDark, bool isPlain) {
    if (isPlain) {
      const auto window = ::Of(COLOR_WINDOW), text = ::Of(COLOR_WINDOWTEXT), chosen = ::Of(COLOR_HIGHLIGHT), button = ::Of(COLOR_BTNFACE);
      return {window, window, window, text, text, text, text, button, button, chosen, chosen, chosen, ::Of(COLOR_HIGHLIGHTTEXT), chosen, chosen, text, text};
    }
    if (isDark) {
      return {ColorF(0x0c1218), ColorF(0x0c1218, 0.62f), ColorF(0x141b22, 0.8f), ColorF(0xf8fafc, 0.92f), ColorF(0xa3b0c2), ColorF(0x94a3b8, 0.22f), ColorF(0x94a3b8, 0.34f), ColorF(0xffffff, 0.08f), ColorF(0xffffff, 0.13f),
              ColorF(0x6298ff), ColorF(0x0057f5), ColorF(0x0b4ac5), ColorF(0xffffff), ColorF(0xbe123c), ColorF(0x9f1239), ColorF(0x6ee7b7), ColorF(0xfcd34d)};
    }
    return {ColorF(0xf1f5f9), ColorF(0xf1f5f9, 0.62f), ColorF(0xffffff, 0.82f), ColorF(0x0f172a), ColorF(0x475569), ColorF(0x64748b, 0.28f), ColorF(0x64748b, 0.45f), ColorF(0x0f172a, 0.05f), ColorF(0x0f172a, 0.09f),
            ColorF(0x0057f5), ColorF(0x0057f5), ColorF(0x0b4ac5), ColorF(0xffffff), ColorF(0xbe123c), ColorF(0x9f1239), ColorF(0x047857), ColorF(0xb45309)};
  }
};

/** What is needed for one drawing. */
struct Window::Pen {
  Window& window;
  ID2D1RenderTarget* target;
  Look look;
  ComPtr<ID2D1SolidColorBrush> brush;

  ID2D1SolidColorBrush* With(const D2D1_COLOR_F& colour) {
    brush->SetColor(colour);
    return brush.Get();
  }
  void Fill(const D2D1_RECT_F& box, float round, const D2D1_COLOR_F& colour) { target->FillRoundedRectangle(RoundedRect(box, round, round), With(colour)); }
  void Line(const D2D1_RECT_F& box, float round, const D2D1_COLOR_F& colour, float width = 1) {
    target->DrawRoundedRectangle(RoundedRect(Inset(box, width / 2), round - width / 2, round - width / 2), With(colour), width);
  }
  D2D1_COLOR_F Of(Colour colour) const { return colour == Colour::Ink ? look.ink : colour == Colour::Soft ? look.soft : colour == Colour::Accent ? look.accent : look.onPrimary; }
  void Write(const std::wstring& words, const D2D1_RECT_F& box, Letters letters, const D2D1_COLOR_F& colour, bool isCentred = false, bool isMiddle = false) {
    const auto lines = window.Lay(words, letters, box.right - box.left, isCentred);
    if (!lines) return;
    float top = box.top;
    if (isMiddle) {
      DWRITE_TEXT_METRICS size;
      lines->GetMetrics(&size);
      top += (box.bottom - box.top - size.height) / 2;
    }
    target->DrawTextLayout(Point2F(box.left, top), lines.Get(), With(colour));
  }
  /** Pictures stand exactly on the pixels of the screen. */
  void Show(Picture picture, float centreX, float centreY, float size, const D2D1_COLOR_F& colour, float alpha = 1) {
    const auto bitmap = window.PictureOf(target, picture, size, colour);
    if (!bitmap) return;
    float dpi, same;
    target->GetDpi(&dpi, &same);
    const float grid = dpi / 96;
    const float left = std::round((centreX - size / 2) * grid) / grid, top = std::round((centreY - size / 2) * grid) / grid;
    target->DrawBitmap(bitmap.Get(), RectF(left, top, left + size, top + size), alpha);
  }
};

/* ---- Letters and pictures, which are inside the program itself */

bool Window::Prepare() {
  if (FAILED(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, draws_.GetAddressOf()))) return false;
  if (FAILED(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory), reinterpret_cast<IUnknown**>(writes_.GetAddressOf())))) return false;
  if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&reads_)))) return false;
  LoadLetters();
  Dress();
  return true;
}

/** Fira Sans comes in two files for each weight, one with Latin and one with Greek letters. Without them Windows writes with
 * its own letters. */
bool Window::LoadLetters() {
  // The first versions of Windows 10 cannot take letters out of a program. They have their own.
  ComPtr<IDWriteFactory5> writes;
  if (FAILED(writes_.As(&writes)) || FAILED(writes->CreateInMemoryFontFileLoader(&loader_)) || FAILED(writes->RegisterFontFileLoader(loader_.Get()))) return false;
  const auto collect = [&](int first, ComPtr<IDWriteFontCollection1>& into) {
    ComPtr<IDWriteFontSetBuilder1> builder;
    ComPtr<IDWriteFontSet> set;
    if (FAILED(writes->CreateFontSetBuilder(&builder))) return false;
    for (int n = 0; n < 3; n++) {
      const Packed packed = ReadPacked(first + n);
      ComPtr<IDWriteFontFileStream> stream;
      UINT64 size = 0;
      const void* part = nullptr;
      void* context = nullptr;
      if (!packed.data || FAILED(writes->UnpackFontFile(DWRITE_CONTAINER_TYPE_WOFF2, packed.data, packed.size, &stream)) || FAILED(stream->GetFileSize(&size)) || FAILED(stream->ReadFileFragment(&part, 0, size, &context))) return false;
      ComPtr<IDWriteFontFile> file;
      // Without an owner the loader keeps a copy of its own.
      const HRESULT made = loader_->CreateInMemoryFontFileReference(writes.Get(), part, static_cast<UINT32>(size), nullptr, &file);
      stream->ReleaseFileFragment(context);
      if (FAILED(made) || FAILED(builder->AddFontFile(file.Get()))) return false;
    }
    return SUCCEEDED(builder->CreateFontSet(&set)) && SUCCEEDED(writes->CreateFontCollectionFromFontSet(set.Get(), &into));
  };
  ComPtr<IDWriteFontFallbackBuilder> builder;
  ComPtr<IDWriteFontFallback> system;
  if (!collect(200, latin_) || !collect(203, greek_) || FAILED(writes->CreateFontFallbackBuilder(&builder)) || FAILED(writes->GetSystemFontFallback(&system))) {
    latin_ = nullptr;
    return false;
  }
  const DWRITE_UNICODE_RANGE range{0x370, 0x3FF};
  const wchar_t* name = L"Fira Sans";
  builder->AddMapping(&range, 1, &name, 1, greek_.Get());
  builder->AddMappings(system.Get());
  return SUCCEEDED(builder->CreateFontFallback(&fallback_));
}

ComPtr<IDWriteTextLayout> Window::Lay(const std::wstring& words, Letters letters, float width, bool isCentred) {
  ComPtr<IDWriteTextFormat> format;
  ComPtr<IDWriteTextLayout> layout;
  const auto weight = static_cast<DWRITE_FONT_WEIGHT>(letters.weight);
  if (FAILED(writes_->CreateTextFormat(latin_ ? L"Fira Sans" : L"Segoe UI", latin_.Get(), weight, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, letters.size, L"", &format))) return nullptr;
  ComPtr<IDWriteTextFormat1> more;
  if (fallback_ && SUCCEEDED(format.As(&more))) more->SetFontFallback(fallback_.Get());
  format->SetTextAlignment(isCentred ? DWRITE_TEXT_ALIGNMENT_CENTER : DWRITE_TEXT_ALIGNMENT_LEADING);
  const float line = letters.size * (letters.size > 20 ? 1.22f : 1.42f);
  format->SetLineSpacing(DWRITE_LINE_SPACING_METHOD_UNIFORM, line, (line - letters.size * 1.2f) / 2 + letters.size * 0.935f);
  return SUCCEEDED(writes_->CreateTextLayout(words.c_str(), static_cast<UINT32>(words.size()), format.Get(), std::max(width, 1.f), 4000, &layout)) ? layout : nullptr;
}

float Window::HeightOf(const std::wstring& words, Letters letters, float width) {
  DWRITE_TEXT_METRICS size{};
  if (const auto lines = Lay(words, letters, width, false)) lines->GetMetrics(&size);
  return size.height;
}

std::wstring Window::Shorten(const std::wstring& path, Letters letters, float width) {
  const auto fits = [&](const std::wstring& words) {
    DWRITE_TEXT_METRICS size{};
    if (const auto lines = Lay(words, letters, 4000, false)) lines->GetMetrics(&size);
    return size.width <= width;
  };
  if (fits(path)) return path;
  // Its beginning says on which disk it is, and its end which folder.
  for (size_t keep = path.size() - 4; keep > 8; keep--) {
    const size_t end = keep * 2 / 3, begin = keep - end;
    const std::wstring shorter = path.substr(0, begin) + L"…" + path.substr(path.size() - end);
    if (fits(shorter)) return shorter;
  }
  return path;
}

/** The pictures are white shapes; here they get their colour and exactly the size in which they are shown. */
ComPtr<ID2D1Bitmap> Window::PictureOf(ID2D1RenderTarget* target, Picture picture, float size, D2D1_COLOR_F colour) {
  float dpi, same;
  target->GetDpi(&dpi, &same);
  const int pixels = std::max(1, static_cast<int>(std::lround(size * dpi / 96)));
  const bool isLogo = picture == Picture::Logo;
  const auto part = [](float value) { return static_cast<UINT32>(std::lround(std::clamp(value, 0.f, 1.f) * 255)); };
  const UINT32 tone = isLogo ? 0 : part(colour.a) << 24 | part(colour.r) << 16 | part(colour.g) << 8 | part(colour.b);
  auto& known = pictures_[{target, static_cast<int>(picture), pixels, tone}];
  if (known) return known;

  const Packed packed = ReadPacked(static_cast<int>(picture));
  ComPtr<IWICStream> stream;
  ComPtr<IWICBitmapDecoder> decoder;
  ComPtr<IWICBitmapFrameDecode> frame;
  ComPtr<IWICFormatConverter> plain;
  ComPtr<IWICBitmapScaler> scaled;
  if (!packed.data || FAILED(reads_->CreateStream(&stream)) || FAILED(stream->InitializeFromMemory(const_cast<BYTE*>(packed.data), packed.size)) || FAILED(reads_->CreateDecoderFromStream(stream.Get(), nullptr, WICDecodeMetadataCacheOnDemand, &decoder)) ||
      FAILED(decoder->GetFrame(0, &frame)) || FAILED(reads_->CreateFormatConverter(&plain)) || FAILED(plain->Initialize(frame.Get(), GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone, nullptr, 0, WICBitmapPaletteTypeCustom)) ||
      FAILED(reads_->CreateBitmapScaler(&scaled)) || FAILED(scaled->Initialize(plain.Get(), pixels, pixels, WICBitmapInterpolationModeFant)))
    return nullptr;
  std::vector<BYTE> image(static_cast<size_t>(pixels) * pixels * 4);
  if (FAILED(scaled->CopyPixels(nullptr, pixels * 4, static_cast<UINT>(image.size()), image.data()))) return nullptr;
  if (!isLogo) {
    for (size_t at = 0; at < image.size(); at += 4) {
      const float alpha = image[at + 3] / 255.f * colour.a;
      image[at] = static_cast<BYTE>(std::lround(colour.b * alpha * 255));
      image[at + 1] = static_cast<BYTE>(std::lround(colour.g * alpha * 255));
      image[at + 2] = static_cast<BYTE>(std::lround(colour.r * alpha * 255));
      image[at + 3] = static_cast<BYTE>(std::lround(alpha * 255));
    }
  }
  target->CreateBitmap(D2D1::SizeU(pixels, pixels), image.data(), pixels * 4, D2D1::BitmapProperties(D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), dpi, dpi), &known);
  return known;
}

/* ---- Drawing */

void Window::DrawButton(Pen& pen, const Button& button, double now) {
  const auto& look = pen.look;
  const auto warmth = warmth_.find(button.id);
  const float warm = warmth == warmth_.end() ? 0 : static_cast<float>(warmth->second);
  const bool isPressed = pressed_ == button.id && hovered_ == button.id;
  const auto known = buttons_.find(button.id);
  const bool hasKeys = isByKeys_ && known != buttons_.end() && GetFocus() == known->second;
  const float middle = (button.box.top + button.box.bottom) / 2;

  switch (button.kind) {
    case Kind::Primary:
    case Kind::Danger: {
      const bool isDanger = button.kind == Kind::Danger;
      pen.Fill(button.box, CONTROL, isPressed ? Clearer(isDanger ? look.dangerHover : look.primaryHover, 0.9f) : Between(isDanger ? look.danger : look.primary, isDanger ? look.dangerHover : look.primaryHover, warm));
      pen.Write(button.words, button.box, {16.5f, 500}, look.onPrimary, true, true);
      break;
    }
    case Kind::Plain:
      pen.Fill(button.box, CONTROL - 1, Between(look.control, look.controlHover, isPressed ? 1.5f : warm));
      pen.Line(button.box, CONTROL - 1, look.ruleStrong);
      pen.Write(button.words, button.box, {13.5f, 500}, look.ink, true, true);
      break;
    case Kind::Quiet:
      pen.Fill(button.box, CONTROL, Clearer(look.controlHover, isPressed ? 1.4f : warm));
      pen.Write(button.words, button.box, {14.5f, 500}, Between(look.soft, look.ink, warm), true, true);
      break;
    case Kind::Round: {
      const bool isCross = button.id == CLOSE;
      pen.Fill(button.box, CONTROL - 1, isCross ? Clearer(ColorF(0xe11d48), isPressed ? 0.8f : warm) : Clearer(look.controlHover, isPressed ? 1.4f : warm));
      pen.Show(button.picture, (button.box.left + button.box.right) / 2, middle, 18, isCross && warm > 0.5f ? ColorF(0xffffff) : warm > 0.5f ? look.ink : look.soft);
      break;
    }
    case Kind::Switch: {
      if (warm > 0) pen.Fill(Inset(button.box, 4), CONTROL - 1, Clearer(look.control, warm));
      pen.Show(button.picture, button.box.left + 27, middle, 20, look.soft);
      const D2D1_RECT_F words = RectF(button.box.left + 52, button.box.top, button.box.right - 70, button.box.bottom);
      if (button.note.empty()) pen.Write(button.words, words, {14.5f, 500}, look.ink, false, true);
      else {
        const float title = HeightOf(button.words, {14.5f, 500}, words.right - words.left), note = HeightOf(button.note, {13}, words.right - words.left);
        const float top = middle - (title + note) / 2;
        pen.Write(button.words, RectF(words.left, top, words.right, top + title), {14.5f, 500}, look.ink);
        pen.Write(button.note, RectF(words.left, top + title, words.right, top + title + note), {13}, look.soft);
      }
      const D2D1_RECT_F track = RectF(button.box.right - 56, middle - 11, button.box.right - 16, middle + 11);
      const float knob = button.isOn ? track.right - 11 : track.left + 11;
      if (button.isOn) pen.Fill(track, 11, look.primary);
      else {
        pen.Fill(track, 11, look.control);
        pen.Line(track, 11, look.ruleStrong);
      }
      pen.target->FillEllipse(D2D1::Ellipse(Point2F(knob, middle), 7.5f, 7.5f), pen.With(button.isOn ? look.onPrimary : look.soft));
      break;
    }
  }
  if (!hasKeys) return;
  const bool isFilled = button.kind == Kind::Primary || button.kind == Kind::Danger;
  const D2D1_RECT_F ring = button.kind == Kind::Switch ? Inset(button.box, 3) : isFilled ? Inset(button.box, -4) : button.box;
  pen.Line(ring, isFilled ? CONTROL + 4 : CONTROL, look.accent, 2);
}

/** The button that was pressed becomes the bar. */
void Window::DrawBar(Pen& pen, const Scene& scene, double now) {
  const auto& look = pen.look;
  const Button* from = nullptr;
  for (const auto& button : before_.buttons) if (hasBefore_ && (button.kind == Kind::Primary || button.kind == Kind::Danger)) from = &button;
  const float part = from && IsEmpty(before_.bar) && !isStill_ ? Ease((now - barAt_) / MORPH) : 1;
  const D2D1_RECT_F box = from ? Between(from->box, scene.bar, part) : scene.bar;
  const float round = Between(CONTROL, (scene.bar.bottom - scene.bar.top) / 2, part);
  const D2D1_COLOR_F track = isPlain_ ? look.control : look.controlHover;
  pen.Fill(box, round, from ? Between(from->kind == Kind::Danger ? look.danger : look.primary, track, part) : track);
  // In strong contrast the track has the colour of the window, so a line shows how long it is.
  if (isPlain_ && part >= 1) pen.Line(Inset(box, -3), round + 3, look.rule);
  const float width = (box.right - box.left) * static_cast<float>(shownProgress_);
  if (part > 0.6f && width > 1) {
    const auto shape = RoundedRect(box, round, round);
    ComPtr<ID2D1RoundedRectangleGeometry> geometry;
    ComPtr<ID2D1Layer> layer;
    if (SUCCEEDED(draws_->CreateRoundedRectangleGeometry(shape, &geometry)) && SUCCEEDED(pen.target->CreateLayer(&layer))) {
      pen.target->PushLayer(D2D1::LayerParameters(D2D1::InfiniteRect(), geometry.Get()), layer.Get());
      pen.Fill(RectF(box.left, box.top, box.left + std::max(width, round * 2), box.bottom), round, Clearer(look.accent, (part - 0.6f) / 0.4f));
      pen.target->PopLayer();
    }
  }
}

void Window::DrawScene(Pen& pen, const Scene& scene, double now, bool isLeaving) {
  const auto& look = pen.look;
  const double age = now - shownAt_;
  const float alpha = isLeaving ? 1 - Ease(age / LEAVE) : isStill_ || !hasBefore_ ? 1 : Ease((age - LEAVE * 0.6) / APPEAR);
  if (alpha <= 0) return;

  ComPtr<ID2D1Layer> layer;
  const bool isFading = alpha < 1 && SUCCEEDED(pen.target->CreateLayer(&layer));
  if (isFading) {
    pen.target->PushLayer(D2D1::LayerParameters(D2D1::InfiniteRect(), nullptr, D2D1_ANTIALIAS_MODE_PER_PRIMITIVE, D2D1::IdentityMatrix(), alpha), layer.Get());
    pen.target->SetTransform(D2D1::Matrix3x2F::Translation(0, isLeaving ? 0 : RISE * (1 - alpha)));
  }

  // What has no place in the next scene goes away together with the words, and not at once.
  if (isLeaving) {
    if (scene.sign == Picture::None && !IsEmpty(scene.logo) && (scene_.sign != Picture::None || IsEmpty(scene_.logo))) {
      if (const auto logo = PictureOf(pen.target, Picture::Logo, scene.logo.right - scene.logo.left, {})) pen.target->DrawBitmap(logo.Get(), scene.logo);
    }
    if (!IsEmpty(scene.bar) && IsEmpty(scene_.bar)) DrawBar(pen, scene, now);
  }

  if (scene.sign != Picture::None) {
    const D2D1_COLOR_F tone = scene.sign == Picture::Check ? look.good : look.warn;
    pen.Fill(scene.logo, 18, Clearer(tone, isPlain_ ? 0 : 0.14f));
    pen.Line(scene.logo, 18, Clearer(tone, isPlain_ ? 1 : 0.4f));
    pen.Show(scene.sign, (scene.logo.left + scene.logo.right) / 2, (scene.logo.top + scene.logo.bottom) / 2, (scene.logo.right - scene.logo.left) * 0.48f, tone);
  }
  if (!IsEmpty(scene.panel)) {
    pen.Fill(scene.panel, PANEL, look.surface);
    pen.Line(scene.panel, PANEL, look.rule);
    for (const float line : scene.lines) pen.target->DrawLine(Point2F(scene.panel.left + 1, line + 0.5f), Point2F(scene.panel.right - 1, line + 0.5f), pen.With(Clearer(look.rule, 0.6f)), 1);
  }
  for (const auto& text : scene.texts) pen.Write(text.words, text.box, text.letters, pen.Of(text.colour), text.isCentred);
  for (const auto& mark : scene.marks) pen.Show(mark.picture, mark.x, mark.y, 20, look.soft);
  // A button that becomes the bar is drawn there.
  for (const auto& button : scene.buttons) if (!isLeaving || IsEmpty(scene_.bar) || (button.kind != Kind::Primary && button.kind != Kind::Danger)) DrawButton(pen, button, now);

  if (!scene.tips.empty()) {
    // The one that was read last is also the one that goes away.
    const double turn = std::max(0.0, isLeaving ? shownAt_ - beforeAt_ : now - shownAt_) / TIP;
    const auto& tip = scene.tips[static_cast<size_t>(turn) % scene.tips.size()];
    const double inside = (turn - std::floor(turn)) * TIP;
    const float seen = isStill_ ? 1 : std::min(Ease(inside / 0.35), scene.tips.size() > 1 ? Ease((TIP - inside) / 0.25) : 1.f);
    const auto& box = scene.tipBox;
    const float height = HeightOf(tip.words, {15}, box.right - box.left - 58), middle = (box.top + box.bottom) / 2;
    const D2D1_RECT_F tile = RectF(box.left, middle - 20, box.left + 40, middle + 20);
    pen.Fill(tile, 10, Clearer(look.accent, 0.12f * seen));
    pen.Line(tile, 10, Clearer(look.accent, 0.34f * seen));
    pen.Show(tip.picture, box.left + 20, middle, 20, look.accent, seen);
    pen.Write(tip.words, RectF(box.left + 58, middle - height / 2, box.right, middle + height / 2), {15}, Clearer(look.ink, seen));
  }

  if (isFading) {
    pen.target->SetTransform(D2D1::Matrix3x2F::Identity());
    pen.target->PopLayer();
  }
}

void Window::Draw(ID2D1RenderTarget* target, double now) {
  Pen pen{*this, target, Look::Of(isDark_, isPlain_), nullptr};
  if (FAILED(target->CreateSolidColorBrush(ColorF(0), &pen.brush))) return;
  target->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
  const D2D1_RECT_F whole = RectF(0, 0, WIDTH, HEIGHT);
  target->Clear(hasGlass_ ? ColorF(0, 0) : pen.look.canvas);
  if (hasGlass_) target->FillRectangle(whole, pen.With(pen.look.tint));

  const bool isTurning = hasBefore_ && !isStill_ && now - shownAt_ < APPEAR + LEAVE;
  if (isTurning) DrawScene(pen, before_, now, true);
  if (!IsEmpty(scene_.bar)) DrawBar(pen, scene_, now);
  DrawScene(pen, scene_, now, false);

  // The logo does not go away and come back. It moves to its new place.
  if (scene_.sign == Picture::None && !IsEmpty(scene_.logo)) {
    const bool wasThere = isTurning && before_.sign == Picture::None && !IsEmpty(before_.logo);
    const float part = isTurning ? Ease((now - shownAt_ - (wasThere ? 0 : LEAVE * 0.6)) / APPEAR) : 1;
    const D2D1_RECT_F box = wasThere ? Between(before_.logo, scene_.logo, part) : scene_.logo;
    if (const auto logo = PictureOf(target, Picture::Logo, scene_.logo.right - scene_.logo.left, {})) target->DrawBitmap(logo.Get(), box, wasThere || !hasBefore_ ? 1 : part);
  }
  for (const auto& button : {Button{MINIMISE, Kind::Round, RectF(WIDTH - 78, 8, WIDTH - 46, 40), L"", L"", Picture::Minimise}, Button{CLOSE, Kind::Round, RectF(WIDTH - 42, 8, WIDTH - 10, 40), L"", L"", Picture::Close}}) DrawButton(pen, button, now);

  // Windows 11 draws the line around the window itself, in the colour that it was given.
  if (!hasGlass_) target->DrawRectangle(Inset(whole, 0.5f), pen.With(isActive_ && !isPlain_ ? pen.look.accent : pen.look.ruleStrong), 1);
}

void Window::Paint(HDC to) {
  RECT client;
  GetClientRect(window_, &client);
  const HDC memory = CreateCompatibleDC(to);
  BITMAPINFO info{};
  info.bmiHeader = {sizeof(info.bmiHeader), client.right, -client.bottom, 1, 32, BI_RGB};
  void* bits = nullptr;
  const HBITMAP bitmap = CreateDIBSection(to, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
  const HGDIOBJ old = SelectObject(memory, bitmap);
  if (!target_) {
    const auto how = D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_SOFTWARE, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96 * scale_, 96 * scale_);
    draws_->CreateDCRenderTarget(&how, &target_);
  }
  if (target_ && SUCCEEDED(target_->BindDC(memory, &client))) {
    target_->SetDpi(96 * scale_, 96 * scale_);
    target_->BeginDraw();
    Draw(target_.Get(), Now());
    if (target_->EndDraw() == D2DERR_RECREATE_TARGET) {
      pictures_.clear();
      target_ = nullptr;
    }
    // This copies how clear every pixel is as well, and that is how the glass gets through.
    BitBlt(to, 0, 0, client.right, client.bottom, memory, 0, 0, SRCCOPY);
  }
  SelectObject(memory, old);
  DeleteObject(bitmap);
  DeleteDC(memory);
}

bool Window::Save(const std::wstring& file, float scale, bool isDark, double progress) {
  ComPtr<IWICBitmap> bitmap;
  ComPtr<ID2D1RenderTarget> target;
  ComPtr<IWICStream> stream;
  ComPtr<IWICBitmapEncoder> encoder;
  ComPtr<IWICBitmapFrameEncode> frame;
  const UINT width = static_cast<UINT>(std::lround(WIDTH * scale)), height = static_cast<UINT>(std::lround(HEIGHT * scale));
  if (FAILED(reads_->CreateBitmap(width, height, GUID_WICPixelFormat32bppPBGRA, WICBitmapCacheOnLoad, &bitmap)) ||
      FAILED(draws_->CreateWicBitmapRenderTarget(bitmap.Get(), D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_SOFTWARE, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96 * scale, 96 * scale), &target)))
    return false;
  isDark_ = isDark;
  isStill_ = true;
  shownProgress_ = progress;
  target->BeginDraw();
  Draw(target.Get(), shownAt_ + 1);
  target->EndDraw();
  for (auto one = pictures_.begin(); one != pictures_.end();) one = std::get<0>(one->first) == target.Get() ? pictures_.erase(one) : std::next(one);
  WICPixelFormatGUID kind = GUID_WICPixelFormat32bppBGRA;
  return SUCCEEDED(reads_->CreateStream(&stream)) && SUCCEEDED(stream->InitializeFromFilename(file.c_str(), GENERIC_WRITE)) && SUCCEEDED(reads_->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder)) && SUCCEEDED(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache)) &&
         SUCCEEDED(encoder->CreateNewFrame(&frame, nullptr)) && SUCCEEDED(frame->Initialize(nullptr)) && SUCCEEDED(frame->SetSize(width, height)) && SUCCEEDED(frame->SetPixelFormat(&kind)) && SUCCEEDED(frame->WriteSource(bitmap.Get(), nullptr)) && SUCCEEDED(frame->Commit()) && SUCCEEDED(encoder->Commit());
}

/* ---- The window */

/** Light or dark, glass or not: as Windows is now. */
void Window::Dress() {
  isPlain_ = HasContrast();
  isDark_ = IsWindowsDark();
  isStill_ = IsFalse(SPI_GETCLIENTAREAANIMATION);
  if (!window_) return;
  const BOOL isDark = isDark_;
  DwmSetWindowAttribute(window_, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, &isDark, sizeof(isDark));
  const int round = 2, glass = isPlain_ ? 1 : 2;
  DwmSetWindowAttribute(window_, 33 /* DWMWA_WINDOW_CORNER_PREFERENCE */, &round, sizeof(round));
  hasGlass_ = SUCCEEDED(DwmSetWindowAttribute(window_, 38 /* DWMWA_SYSTEMBACKDROP_TYPE */, &glass, sizeof(glass))) && !isPlain_;
  const MARGINS all{-1, -1, -1, -1};
  DwmExtendFrameIntoClientArea(window_, &all);
  const Look look = Look::Of(isDark_, isPlain_);
  const auto& line = isActive_ ? look.accent : look.soft;
  const COLORREF colour = RGB(line.r * 255, line.g * 255, line.b * 255);
  DwmSetWindowAttribute(window_, 34 /* DWMWA_BORDER_COLOR */, &colour, sizeof(colour));
  InvalidateRect(window_, nullptr, FALSE);
}

bool Window::Open(const wchar_t* title) {
  WNDCLASSEXW kind{sizeof(kind)};
  kind.lpfnWndProc = Hear;
  kind.hInstance = GetModuleHandleW(nullptr);
  kind.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  kind.hIcon = LoadIconW(kind.hInstance, MAKEINTRESOURCEW(1));
  kind.lpszClassName = L"BrowserSetup";
  RegisterClassExW(&kind);

  POINT mouse;
  GetCursorPos(&mouse);
  MONITORINFO screen{sizeof(screen)};
  GetMonitorInfoW(MonitorFromPoint(mouse, MONITOR_DEFAULTTOPRIMARY), &screen);
  // Without WS_SYSMENU, because with it Windows draws its own three buttons too, and they shine through the glass.
  const DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_MINIMIZEBOX;
  window_ = CreateWindowExW(WS_EX_APPWINDOW, kind.lpszClassName, title, style, screen.rcWork.left + 10, screen.rcWork.top + 10, 100, 100, nullptr, nullptr, kind.hInstance, this);
  if (!window_) return false;
  // Named here, an older Windows would refuse to start the program, and nobody could tell why (main.cpp).
  const auto dpiOf = reinterpret_cast<UINT(WINAPI*)(HWND)>(GetProcAddress(GetModuleHandleW(L"user32.dll"), "GetDpiForWindow"));
  scale_ = (dpiOf ? dpiOf(window_) : 96) / 96.f * LetterScale();
  // A very small screen, or very large letters: then everything is drawn a little smaller.
  scale_ = std::min(scale_, (screen.rcWork.bottom - screen.rcWork.top - 16) / HEIGHT);
  const int width = std::lround(WIDTH * scale_), height = std::lround(HEIGHT * scale_);
  SetWindowPos(window_, nullptr, (screen.rcWork.left + screen.rcWork.right - width) / 2, (screen.rcWork.top + screen.rcWork.bottom - height) / 2, width, height, SWP_NOZORDER | SWP_FRAMECHANGED);
  Dress();
  Place(scene_, false);
  // Nobody sees it before its first drawing is there.
  BOOL isCovered = TRUE;
  DwmSetWindowAttribute(window_, 13 /* DWMWA_CLOAK */, &isCovered, sizeof(isCovered));
  ShowWindow(window_, SW_SHOWNORMAL);
  UpdateWindow(window_);
  isCovered = FALSE;
  DwmSetWindowAttribute(window_, 13 /* DWMWA_CLOAK */, &isCovered, sizeof(isCovered));
  SetForegroundWindow(window_);
  return true;
}

int Window::Loop() {
  MSG message;
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    if (message.message == WM_KEYDOWN && (message.wParam == VK_TAB || message.wParam == VK_RETURN || message.wParam == VK_SPACE || (message.wParam >= VK_LEFT && message.wParam <= VK_DOWN))) {
      isByKeys_ = true;
      InvalidateRect(window_, nullptr, FALSE);
    }
    if (message.message == WM_LBUTTONDOWN) isByKeys_ = false;
    if (window_ && IsDialogMessageW(window_, &message)) continue;
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  return static_cast<int>(message.wParam);
}

void Window::Close() {
  if (window_) DestroyWindow(window_);
}

/** Says to screen readers what a button really is. What is said here takes the place of everything that Windows knows about it,
 * so whether it has the keyboard must be said as well. Without that NVDA is silent on it. */
static void Describe(HWND button, bool isOn, bool hasKeys) {
  ComPtr<IAccPropServices> says;
  if (FAILED(CoCreateInstance(CLSID_AccPropServices, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&says)))) return;
  VARIANT value;
  value.vt = VT_I4;
  value.lVal = ROLE_SYSTEM_CHECKBUTTON;
  says->SetHwndProp(button, OBJID_CLIENT, CHILDID_SELF, PROPID_ACC_ROLE, value);
  value.lVal = STATE_SYSTEM_FOCUSABLE | (isOn ? STATE_SYSTEM_CHECKED : 0) | (hasKeys ? STATE_SYSTEM_FOCUSED : 0);
  says->SetHwndProp(button, OBJID_CLIENT, CHILDID_SELF, PROPID_ACC_STATE, value);
}

/** Lets screen readers say everything that a new scene says, not only its first words. */
static void Announce(HWND first, const std::vector<Text>& texts) {
  std::wstring all;
  for (const auto& text : texts) {
    if (all.empty()) all = text.words;
    else if (text.isCentred) all += (wcschr(L".…;?", all.back()) ? L" " : L". ") + text.words;
  }
  ComPtr<IAccPropServices> says;
  VARIANT role;
  role.vt = VT_I4;
  role.lVal = ROLE_SYSTEM_ALERT;
  if (SUCCEEDED(CoCreateInstance(CLSID_AccPropServices, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&says)))) {
    says->SetHwndPropStr(first, OBJID_CLIENT, CHILDID_SELF, PROPID_ACC_NAME, all.c_str());
    says->SetHwndProp(first, OBJID_CLIENT, CHILDID_SELF, PROPID_ACC_ROLE, role);
  }
  NotifyWinEvent(EVENT_SYSTEM_ALERT, first, OBJID_CLIENT, CHILDID_SELF);
}

/** Puts the real buttons and words of Windows where the drawn ones are. */
void Window::Place(const Scene& scene, bool keepsFocus) {
  if (!window_) return;
  int focused = 0;
  for (const auto& [id, button] : buttons_) if (keepsFocus && GetFocus() == button) focused = id;
  for (const auto& [id, button] : buttons_) DestroyWindow(button);
  for (const HWND text : words_) DestroyWindow(text);
  buttons_.clear();
  words_.clear();
  if (hints_) DestroyWindow(hints_);
  hints_ = CreateWindowExW(WS_EX_TOPMOST, TOOLTIPS_CLASSW, nullptr, WS_POPUP | TTS_ALWAYSTIP | TTS_NOPREFIX, 0, 0, 0, 0, window_, nullptr, nullptr, nullptr);
  const auto add = [&](const wchar_t* kind, const std::wstring& words, const D2D1_RECT_F& box, DWORD style, int id) {
    return CreateWindowExW(0, kind, words.c_str(), WS_CHILD | WS_VISIBLE | style, std::lround(box.left * scale_), std::lround(box.top * scale_), std::lround((box.right - box.left) * scale_), std::lround((box.bottom - box.top) * scale_), window_, reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), nullptr, nullptr);
  };
  for (const auto& text : scene.texts) {
    // Not SS_OWNERDRAW: screen readers would say "picture" before every sentence.
    words_.push_back(add(L"STATIC", text.words, text.box, SS_NOPREFIX, 0));
    SetWindowSubclass(words_.back(), HearButton, 0, reinterpret_cast<DWORD_PTR>(this));
  }
  if (!IsEmpty(scene.bar)) {
    progressForReaders_ = add(PROGRESS_CLASSW, scene.texts.empty() ? L"" : scene.texts[0].words, scene.bar, 0, 0);
    SendMessageW(progressForReaders_, PBM_SETPOS, static_cast<WPARAM>(std::lround(progress_ * 100)), 0);
    words_.push_back(progressForReaders_);
    SetWindowSubclass(progressForReaders_, HearButton, 0, reinterpret_cast<DWORD_PTR>(this));
  } else progressForReaders_ = nullptr;

  auto all = scene.buttons;
  all.push_back({MINIMISE, Kind::Round, RectF(WIDTH - 78, 8, WIDTH - 46, 40), words().minimise});
  all.push_back({CLOSE, Kind::Round, RectF(WIDTH - 42, 8, WIDTH - 10, 40), words().leave});
  for (const auto& button : all) {
    const bool isSwitch = button.kind == Kind::Switch;
    const std::wstring name = button.words + (isSwitch ? std::wstring(L", ") + (button.isOn ? words().yes : words().notSo) : L"") + (button.note.empty() ? L"" : L". " + button.note);
    const HWND made = add(L"BUTTON", name, button.box, WS_TABSTOP | BS_OWNERDRAW, button.id);
    SetWindowSubclass(made, HearButton, static_cast<UINT_PTR>(button.id + 1000), reinterpret_cast<DWORD_PTR>(this));
    if (isSwitch) Describe(made, button.isOn, false);
    if (button.kind == Kind::Round) {
      TTTOOLINFOW hint{sizeof(hint), TTF_IDISHWND | TTF_SUBCLASS, window_, reinterpret_cast<UINT_PTR>(made)};
      hint.lpszText = const_cast<wchar_t*>(name.c_str());
      SendMessageW(hints_, TTM_ADDTOOLW, 0, reinterpret_cast<LPARAM>(&hint));
    }
    buttons_[button.id] = made;
    // The mouse is over this new window without having come to it, so Windows is asked again to say when it leaves.
    if (hovered_ == button.id) {
      TRACKMOUSEEVENT track{sizeof(track), TME_LEAVE, made, 0};
      TrackMouseEvent(&track);
    }
  }
  const auto first = buttons_.find(focused ? focused : scene.enter);
  SetFocus(first == buttons_.end() ? window_ : first->second);
}

void Window::Show(Scene scene) {
  before_ = std::move(scene_);
  scene_ = std::move(scene);
  hasBefore_ = !before_.texts.empty();
  beforeAt_ = shownAt_;
  // When everything is done the bar goes away full.
  if (!IsEmpty(before_.bar) && progress_ >= 1) shownProgress_ = 1;
  shownAt_ = barAt_ = Now();
  if (!IsEmpty(scene_.bar) && IsEmpty(before_.bar)) shownProgress_ = progress_ = 0;
  hovered_ = pressed_ = left_ = 0;
  warmth_.clear();
  Place(scene_, false);
  if (window_) {
    if (!words_.empty()) Announce(words_[0], scene_.texts);
    SetTimer(window_, TICK, USER_TIMER_MINIMUM, nullptr);
    InvalidateRect(window_, nullptr, FALSE);
  }
}

void Window::Change(Scene scene) {
  scene_ = std::move(scene);
  changedAt_ = Now();
  Place(scene_, true);
  if (window_) InvalidateRect(window_, nullptr, FALSE);
}

void Window::SetProgress(double part) {
  progress_ = std::clamp(part, progress_, 1.0);
  if (progressForReaders_) SendMessageW(progressForReaders_, PBM_SETPOS, static_cast<WPARAM>(std::lround(progress_ * 100)), 0);
  if (window_) SetTimer(window_, TICK, USER_TIMER_MINIMUM, nullptr);
}

/** One small step of everything that moves. When nothing does, the clock stops. */
void Window::Move() {
  const double now = Now(), passed = std::min(now - lastTick_, 0.1);
  lastTick_ = now;
  bool isMoving = now - shownAt_ < APPEAR + LEAVE + 0.05 || !scene_.tips.empty();
  if (!IsEmpty(scene_.bar)) {
    // A large file says nothing for a moment. The bar then goes on a little by itself, so nobody thinks that it is stuck.
    const double ahead = std::min(progress_ + 0.05, 0.99);
    shownProgress_ += (progress_ - shownProgress_) * (1 - std::exp(-passed * 7));
    if (progress_ < 1 && shownProgress_ < ahead) shownProgress_ += (ahead - shownProgress_) * passed * 0.25;
    if (progress_ >= 1 && progress_ - shownProgress_ < 0.002) shownProgress_ = 1;
    isMoving = true;
  }
  const auto warm = [&](int id) {
    double& warmth = warmth_[id];
    const double wanted = hovered_ == id ? 1 : 0;
    if (warmth == wanted) return;
    warmth = isStill_ ? wanted : wanted > warmth ? std::min(1.0, warmth + passed / WARM) : std::max(0.0, warmth - passed / WARM);
    isMoving = true;
  };
  for (const auto& button : scene_.buttons) warm(button.id);
  warm(MINIMISE);
  warm(CLOSE);
  InvalidateRect(window_, nullptr, FALSE);
  if (!isMoving) KillTimer(window_, TICK);
}

LRESULT CALLBACK Window::Hear(HWND handle, UINT message, WPARAM wide, LPARAM low) {
  if (message == WM_NCCREATE) {
    auto* self = static_cast<Window*>(reinterpret_cast<CREATESTRUCTW*>(low)->lpCreateParams);
    self->window_ = handle;
    SetWindowLongPtrW(handle, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(self));
  }
  auto* self = reinterpret_cast<Window*>(GetWindowLongPtrW(handle, GWLP_USERDATA));
  return self ? self->On(message, wide, low) : DefWindowProcW(handle, message, wide, low);
}

LRESULT Window::On(UINT message, WPARAM wide, LPARAM low) {
  switch (message) {
    case WM_NCCALCSIZE:
      if (wide) return 0;  // There is no title bar. The whole window is ours.
      break;
    case WM_NCHITTEST:
      return HTCAPTION;  // It can be taken anywhere. The buttons are windows of their own.
    case WM_NCACTIVATE:
      isActive_ = wide;
      Dress();
      return TRUE;
    case WM_ACTIVATE:
      // Whoever comes back finds the keyboard where it was.
      if (LOWORD(wide) == WA_INACTIVE) {
        if (IsChild(window_, GetFocus())) left_ = GetDlgCtrlID(GetFocus());
      } else if (!HIWORD(wide)) {
        const auto back = buttons_.find(left_ > 0 ? left_ : scene_.enter);
        SetFocus(back == buttons_.end() ? window_ : back->second);
      }
      return 0;
    case WM_ERASEBKGND:
      return 1;
    case WM_PAINT: {
      PAINTSTRUCT paint;
      Paint(BeginPaint(window_, &paint));
      EndPaint(window_, &paint);
      return 0;
    }
    case WM_CTLCOLORBTN:
    case WM_CTLCOLORSTATIC:
      return reinterpret_cast<LRESULT>(GetStockObject(NULL_BRUSH));
    case WM_DRAWITEM:
      return TRUE;
    case WM_TIMER:
      Move();
      return 0;
    case WM_SETTINGCHANGE:
    case WM_THEMECHANGED:
      Dress();
      return 0;
    case WM_DPICHANGED: {
      const auto* box = reinterpret_cast<const RECT*>(low);
      MONITORINFO screen{sizeof(screen)};
      GetMonitorInfoW(MonitorFromRect(box, MONITOR_DEFAULTTONEAREST), &screen);
      scale_ = std::min(HIWORD(wide) / 96.f * LetterScale(), (screen.rcWork.bottom - screen.rcWork.top - 16) / HEIGHT);
      SetWindowPos(window_, nullptr, box->left, box->top, std::lround(WIDTH * scale_), std::lround(HEIGHT * scale_), SWP_NOZORDER | SWP_NOACTIVATE);
      Place(scene_, true);
      InvalidateRect(window_, nullptr, FALSE);
      return 0;
    }
    case WM_GETMINMAXINFO:
      // Windows would not let a window without a title bar become smaller than one with it.
      reinterpret_cast<MINMAXINFO*>(low)->ptMinTrackSize = {1, 1};
      return 0;
    case DM_GETDEFID: {
      // Enter presses the button that has the keyboard, and otherwise the main one.
      const int focused = IsChild(window_, GetFocus()) ? GetDlgCtrlID(GetFocus()) : 0, id = focused ? focused : scene_.enter;
      return id ? MAKELRESULT(id, DC_HASDEFID) : 0;
    }
    case WM_COMMAND: {
      if (HIWORD(wide) != BN_CLICKED) break;
      const int id = static_cast<short>(LOWORD(wide));
      // Many people press everything twice. The second press must not reach what has just appeared in the same place.
      if (id > 0 && (Now() - shownAt_ < 0.4 || Now() - changedAt_ < GetDoubleClickTime() / 1000.0)) return 0;
      if (id == MINIMISE) ShowWindow(window_, SW_MINIMIZE);
      else if (id == IDCANCEL && scene_.escape) onPress(scene_.escape);
      else if (id == CLOSE || id == IDCANCEL) SendMessageW(window_, WM_CLOSE, 0, 0);
      else if (id > IDCANCEL) onPress(id);
      return 0;
    }
    case WM_CLOSE:
      if (onClose) onClose();
      else DestroyWindow(window_);
      return 0;
    case WM_DESTROY:
      window_ = nullptr;
      PostQuitMessage(0);
      return 0;
  }
  if (message >= WM_APP && onMessage) {
    onMessage(message, wide, low);
    return 0;
  }
  return DefWindowProcW(window_, message, wide, low);
}

LRESULT CALLBACK Window::HearButton(HWND handle, UINT message, WPARAM wide, LPARAM low, UINT_PTR key, DWORD_PTR of) {
  auto* self = reinterpret_cast<Window*>(of);
  const int id = key ? static_cast<int>(key) - 1000 : 0;
  const auto redraw = [&] {
    SetTimer(self->window_, TICK, USER_TIMER_MINIMUM, nullptr);
    InvalidateRect(self->window_, nullptr, FALSE);
  };
  switch (message) {
    case WM_PAINT:
      ValidateRect(handle, nullptr);
      return 0;
    case WM_ERASEBKGND:
    case WM_PRINTCLIENT:
      return 1;
    case WM_NCHITTEST:
      if (!id) return HTTRANSPARENT;
      break;
    case WM_MOUSEMOVE:
      if (id && self->hovered_ != id) {
        self->hovered_ = id;
        TRACKMOUSEEVENT track{sizeof(track), TME_LEAVE, handle, 0};
        TrackMouseEvent(&track);
        redraw();
      }
      break;
    case WM_MOUSELEAVE:
      if (self->hovered_ == id) self->hovered_ = 0;
      redraw();
      break;
    case WM_LBUTTONDOWN:
    case WM_LBUTTONDBLCLK:
      self->pressed_ = id;
      redraw();
      // The second press of two counts as well.
      if (message == WM_LBUTTONDBLCLK) return DefSubclassProc(handle, WM_LBUTTONDOWN, wide, low);
      break;
    case WM_LBUTTONUP:
      self->pressed_ = 0;
      redraw();
      break;
    case WM_SETFOCUS:
    case WM_KILLFOCUS:
      for (const auto& button : self->scene_.buttons) if (button.id == id && button.kind == Kind::Switch) Describe(handle, button.isOn, message == WM_SETFOCUS);
      redraw();
      break;
    case WM_GETDLGCODE:
      // Windows must not turn it into one of its own drawn buttons. What Enter presses is said in DM_GETDEFID.
      return DefSubclassProc(handle, message, wide, low) & ~DLGC_UNDEFPUSHBUTTON;
    case WM_NCDESTROY:
      RemoveWindowSubclass(handle, HearButton, key);
      break;
  }
  return DefSubclassProc(handle, message, wide, low);
}
