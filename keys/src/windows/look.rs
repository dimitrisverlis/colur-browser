//! How our small windows look: the same colours, letters and sizes as in the browser (tokens.css) and in the installer (setup/window.cpp).

use std::cell::RefCell;
use std::collections::HashMap;
use windows::core::{w, Interface, Result, HSTRING, PCWSTR};
use windows::Win32::Foundation::{COLORREF, RECT};
use windows::Win32::Graphics::Direct2D::Common::{D2D1_ALPHA_MODE_IGNORE, D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_PIXEL_FORMAT, D2D_RECT_F, D2D_SIZE_U};
use windows::Win32::Graphics::Direct2D::{
    D2D1CreateFactory, ID2D1Bitmap, ID2D1DCRenderTarget, ID2D1Factory, ID2D1SolidColorBrush, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR, D2D1_BITMAP_PROPERTIES,
    D2D1_DRAW_TEXT_OPTIONS_NONE, D2D1_FACTORY_TYPE_SINGLE_THREADED, D2D1_RENDER_TARGET_PROPERTIES, D2D1_ROUNDED_RECT,
};
use windows::Win32::Graphics::DirectWrite::{
    DWriteCreateFactory, IDWriteFactory5, IDWriteFontCollection, IDWriteFontFallback, IDWriteTextFormat, IDWriteTextFormat1, IDWriteTextLayout,
    DWRITE_CONTAINER_TYPE_WOFF2, DWRITE_FACTORY_TYPE_SHARED, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_WEIGHT,
    DWRITE_LINE_SPACING_METHOD_UNIFORM, DWRITE_TEXT_METRICS, DWRITE_TRIMMING, DWRITE_TRIMMING_GRANULARITY_CHARACTER, DWRITE_UNICODE_RANGE,
    DWRITE_WORD_WRAPPING_NO_WRAP,
};
use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM;
use windows::Win32::Graphics::Gdi::{GetSysColor, COLOR_BTNFACE, COLOR_HIGHLIGHT, COLOR_HIGHLIGHTTEXT, COLOR_WINDOW, COLOR_WINDOWTEXT, HDC};
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_WICPixelFormat32bppPBGRA, IWICImagingFactory, WICBitmapDitherTypeNone, WICBitmapInterpolationModeFant,
    WICBitmapPaletteTypeCustom, WICDecodeMetadataCacheOnDemand,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::LibraryLoader::{FindResourceW, LoadResource, LockResource, SizeofResource};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETHIGHCONTRAST, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};

pub type Colour = D2D1_COLOR_F;

const fn of(rgb: u32, a: f32) -> Colour {
    Colour { r: (rgb >> 16 & 0xFF) as f32 / 255.0, g: (rgb >> 8 & 0xFF) as f32 / 255.0, b: (rgb & 0xFF) as f32 / 255.0, a }
}

/// What lies behind it shines through a colour that is not whole.
fn over(top: Colour, below: Colour) -> Colour {
    let mix = |top_: f32, below: f32| top_ * top.a + below * (1.0 - top.a);
    Colour { r: mix(top.r, below.r), g: mix(top.g, below.g), b: mix(top.b, below.b), a: 1.0 }
}

/// For Windows' own drawing.
pub fn plain(colour: Colour) -> COLORREF {
    let part = |value: f32| (value.clamp(0.0, 1.0) * 255.0).round() as u32;
    COLORREF(part(colour.r) | part(colour.g) << 8 | part(colour.b) << 16)
}

#[derive(Clone, Copy)]
pub struct Look {
    pub is_dark: bool,
    pub canvas: Colour,
    pub field: Colour,
    pub ink: Colour,
    pub soft: Colour,
    pub rule: Colour,
    pub edge: Colour,
    pub control: Colour,
    pub control_hover: Colour,
    pub accent: Colour,
    pub chosen: Colour,
    pub chosen_edge: Colour,
    pub chosen_ink: Colour,
    pub primary: Colour,
    pub primary_hover: Colour,
    pub on_primary: Colour,
    pub wrong: Colour,
}

fn number(path: PCWSTR, name: PCWSTR, usual: u32) -> u32 {
    let (mut value, mut size) = (usual, 4);
    let _ = unsafe { RegGetValueW(HKEY_CURRENT_USER, path, name, RRF_RT_REG_DWORD, None, Some((&raw mut value).cast()), Some(&mut size)) };
    value
}

fn has_contrast() -> bool {
    let mut contrast = HIGHCONTRASTW { cbSize: size_of::<HIGHCONTRASTW>() as u32, ..Default::default() };
    let how = SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0);
    unsafe { SystemParametersInfoW(SPI_GETHIGHCONTRAST, contrast.cbSize, Some((&raw mut contrast).cast()), how) }.is_ok()
        && contrast.dwFlags.contains(HCF_HIGHCONTRASTON)
}

/// Whoever has asked Windows for larger letters gets everything larger here, as in the browser.
pub fn letter_scale() -> f32 {
    number(w!("Software\\Microsoft\\Accessibility"), w!("TextScaleFactor"), 100).clamp(100, 225) as f32 / 100.0
}

impl Look {
    pub fn now() -> Look {
        let is_dark = number(w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"), w!("AppsUseLightTheme"), 1) == 0;
        if has_contrast() {
            return Look::of_windows();
        }
        Look::of(is_dark)
    }

    pub fn of(is_dark: bool) -> Look {
        if is_dark {
            let canvas = of(0x141c25, 1.0);
            let on = |colour| over(colour, canvas);
            Look {
                is_dark,
                canvas,
                field: on(of(0xffffff, 0.08)),
                ink: on(of(0xf8fafc, 0.92)),
                soft: of(0xa3b0c2, 1.0),
                rule: on(of(0x94a3b8, 0.22)),
                edge: on(of(0x94a3b8, 0.34)),
                control: on(of(0xffffff, 0.08)),
                control_hover: on(of(0xffffff, 0.13)),
                accent: of(0x6298ff, 1.0),
                chosen: on(of(0x3679fe, 0.24)),
                chosen_edge: on(of(0x6298ff, 0.48)),
                chosen_ink: of(0xa9c7ff, 1.0),
                primary: of(0x0057f5, 1.0),
                primary_hover: of(0x0b4ac5, 1.0),
                on_primary: of(0xffffff, 1.0),
                wrong: of(0xfda4af, 1.0),
            }
        } else {
            let canvas = of(0xffffff, 1.0);
            let on = |colour| over(colour, canvas);
            Look {
                is_dark,
                canvas,
                field: on(of(0x0f172a, 0.05)),
                ink: of(0x0f172a, 1.0),
                soft: of(0x475569, 1.0),
                rule: on(of(0x64748b, 0.28)),
                edge: on(of(0x64748b, 0.45)),
                control: on(of(0x0f172a, 0.05)),
                control_hover: on(of(0x0f172a, 0.09)),
                accent: of(0x0057f5, 1.0),
                chosen: on(of(0x3679fe, 0.13)),
                chosen_edge: on(of(0x0057f5, 0.4)),
                chosen_ink: of(0x0b4ac5, 1.0),
                primary: of(0x0057f5, 1.0),
                primary_hover: of(0x0b4ac5, 1.0),
                on_primary: of(0xffffff, 1.0),
                wrong: of(0xbe123c, 1.0),
            }
        }
    }

    /// The colours that somebody has chosen in Windows because they see little.
    fn of_windows() -> Look {
        let system = |which| {
            let COLORREF(value) = COLORREF(unsafe { GetSysColor(which) });
            of((value & 0xFF) << 16 | value & 0xFF00 | value >> 16 & 0xFF, 1.0)
        };
        let (window, text, chosen, on, button) =
            (system(COLOR_WINDOW), system(COLOR_WINDOWTEXT), system(COLOR_HIGHLIGHT), system(COLOR_HIGHLIGHTTEXT), system(COLOR_BTNFACE));
        Look {
            is_dark: false,
            canvas: window,
            field: window,
            ink: text,
            soft: text,
            rule: text,
            edge: text,
            control: button,
            control_hover: button,
            accent: chosen,
            chosen,
            chosen_edge: chosen,
            chosen_ink: on,
            primary: chosen,
            primary_hover: chosen,
            on_primary: on,
            wrong: text,
        }
    }
}

#[derive(Clone, Copy)]
pub struct Letters {
    pub size: f32,
    pub weight: i32,
}

pub const TITLE: Letters = Letters { size: 17.0, weight: 700 };
pub const NAME: Letters = Letters { size: 15.0, weight: 500 };
pub const TEXT: Letters = Letters { size: 14.0, weight: 400 };
pub const SMALL: Letters = Letters { size: 13.0, weight: 400 };

/// The parts that lie in the program itself (scripts/keys.mjs): letters from 200 on, pictures from 101 on.
fn packed(id: usize) -> Option<&'static [u8]> {
    unsafe {
        let found = FindResourceW(None, PCWSTR(id as *const u16), PCWSTR(10 as *const u16));
        let size = SizeofResource(None, found) as usize;
        let place = LockResource(LoadResource(None, found).ok()?);
        (!place.is_null() && size > 0).then(|| std::slice::from_raw_parts(place.cast(), size))
    }
}

struct Fonts {
    latin: IDWriteFontCollection,
    fallback: IDWriteFontFallback,
}

fn load_fonts(writes: &IDWriteFactory5) -> Option<Fonts> {
    unsafe {
        let loader = writes.CreateInMemoryFontFileLoader().ok()?;
        writes.RegisterFontFileLoader(&loader).ok()?;
        let collect = |first: usize| {
            let builder = writes.CreateFontSetBuilder().ok()?;
            for id in first..first + 3 {
                let bytes = packed(id)?;
                let stream = writes.UnpackFontFile(DWRITE_CONTAINER_TYPE_WOFF2, bytes.as_ptr().cast(), bytes.len() as u32).ok()?;
                let size = stream.GetFileSize().ok()?;
                let (mut part, mut context) = (std::ptr::null_mut(), std::ptr::null_mut());
                stream.ReadFileFragment(&mut part, 0, size, &mut context).ok()?;
                // Without an owner the loader keeps a copy of its own.
                let file = loader.CreateInMemoryFontFileReference(writes, part, size as u32, None);
                stream.ReleaseFileFragment(context);
                builder.AddFontFile(&file.ok()?).ok()?;
            }
            writes.CreateFontCollectionFromFontSet(&builder.CreateFontSet().ok()?).ok()?.cast::<IDWriteFontCollection>().ok()
        };
        let (latin, greek) = (collect(200)?, collect(203)?);
        let builder = writes.CreateFontFallbackBuilder().ok()?;
        let name = HSTRING::from("Fira Sans");
        builder
            .AddMapping(&[DWRITE_UNICODE_RANGE { first: 0x370, last: 0x3FF }], &[name.as_ptr()], &greek, PCWSTR::null(), PCWSTR::null(), 1.0)
            .ok()?;
        builder.AddMappings(&writes.GetSystemFontFallback().ok()?).ok()?;
        Some(Fonts { latin, fallback: builder.CreateFontFallback().ok()? })
    }
}

/// Everything that is needed for drawing, for one window and as long as that is there.
pub struct Painter {
    target: ID2D1DCRenderTarget,
    brush: ID2D1SolidColorBrush,
    writes: IDWriteFactory5,
    fonts: Option<Fonts>,
    reads: Option<IWICImagingFactory>,
    pictures: RefCell<HashMap<(usize, u32, u32), Option<ID2D1Bitmap>>>,
    pub look: Look,
    pub scale: f32,
}

impl Painter {
    pub fn new(look: Look, scale: f32) -> Result<Painter> {
        unsafe {
            let draws: ID2D1Factory = D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)?;
            let kind = D2D1_PIXEL_FORMAT { format: DXGI_FORMAT_B8G8R8A8_UNORM, alphaMode: D2D1_ALPHA_MODE_IGNORE };
            let target = draws.CreateDCRenderTarget(&D2D1_RENDER_TARGET_PROPERTIES { pixelFormat: kind, dpiX: 96.0, dpiY: 96.0, ..Default::default() })?;
            let writes: IDWriteFactory5 = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
            let fonts = load_fonts(&writes);
            let brush = target.CreateSolidColorBrush(&look.ink, None)?;
            let reads = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).ok();
            target.SetDpi(96.0 * scale, 96.0 * scale);
            Ok(Painter { target, brush, writes, fonts, reads, pictures: RefCell::default(), look, scale })
        }
    }

    fn lay(&self, words: &str, letters: Letters, width: f32, is_one_line: bool) -> Result<IDWriteTextLayout> {
        unsafe {
            let (family, collection) = match &self.fonts {
                Some(fonts) => (w!("Fira Sans"), Some(&fonts.latin)),
                None => (w!("Segoe UI"), None),
            };
            let format: IDWriteTextFormat = self.writes.CreateTextFormat(
                family,
                collection,
                DWRITE_FONT_WEIGHT(letters.weight),
                DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_STRETCH_NORMAL,
                letters.size,
                w!(""),
            )?;
            if let Some(fonts) = &self.fonts {
                format.cast::<IDWriteTextFormat1>()?.SetFontFallback(&fonts.fallback)?;
            }
            let line = letters.size * 1.38;
            format.SetLineSpacing(DWRITE_LINE_SPACING_METHOD_UNIFORM, line, (line - letters.size * 1.2) / 2.0 + letters.size * 0.935)?;
            if is_one_line {
                format.SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP)?;
                let sign = self.writes.CreateEllipsisTrimmingSign(&format)?;
                format.SetTrimming(&DWRITE_TRIMMING { granularity: DWRITE_TRIMMING_GRANULARITY_CHARACTER, delimiter: 0, delimiterCount: 0 }, &sign)?;
            }
            self.writes.CreateTextLayout(&words.encode_utf16().collect::<Vec<_>>(), &format, width.max(1.0), 4000.0)
        }
    }

    /// How much room these words take in a column of this width: { width, height }.
    pub fn size(&self, words: &str, letters: Letters, width: f32) -> (f32, f32) {
        let mut size = DWRITE_TEXT_METRICS::default();
        let _ = self.lay(words, letters, width, false).and_then(|layout| unsafe { layout.GetMetrics(&mut size) });
        (size.widthIncludingTrailingWhitespace.ceil(), size.height.ceil())
    }

    /// Draws into a part of a window that Windows has handed out. `area` is in its pixels, and everything inside counts from its corner.
    pub fn draw(&self, to: HDC, area: &RECT, work: impl FnOnce(&Pen)) {
        unsafe {
            if self.target.BindDC(to, area).is_ok() {
                self.target.BeginDraw();
                work(&Pen(self));
                let _ = self.target.EndDraw(None, None);
            }
        }
    }

    fn picture(&self, id: usize, size: f32, colour: Colour) -> Option<ID2D1Bitmap> {
        let pixels = (size * self.scale).round().max(1.0) as u32;
        let key = (id, pixels, plain(colour).0);
        if let Some(known) = self.pictures.borrow().get(&key) {
            return known.clone();
        }
        let made = self.read_picture(id, pixels, colour);
        self.pictures.borrow_mut().insert(key, made.clone());
        made
    }

    fn read_picture(&self, id: usize, pixels: u32, colour: Colour) -> Option<ID2D1Bitmap> {
        unsafe {
            let (reads, bytes) = (self.reads.as_ref()?, packed(id)?);
            let stream = reads.CreateStream().ok()?;
            stream.InitializeFromMemory(bytes).ok()?;
            let frame = reads.CreateDecoderFromStream(&stream, std::ptr::null(), WICDecodeMetadataCacheOnDemand).ok()?.GetFrame(0).ok()?;
            let even = reads.CreateFormatConverter().ok()?;
            even.Initialize(&frame, &GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone, None, 0.0, WICBitmapPaletteTypeCustom).ok()?;
            let scaled = reads.CreateBitmapScaler().ok()?;
            scaled.Initialize(&even, pixels, pixels, WICBitmapInterpolationModeFant).ok()?;
            let mut image = vec![0_u8; (pixels * pixels * 4) as usize];
            scaled.CopyPixels(std::ptr::null(), pixels * 4, &mut image).ok()?;
            for point in image.chunks_exact_mut(4) {
                let alpha = f32::from(point[3]) / 255.0;
                for (at, part) in [colour.b, colour.g, colour.r].into_iter().enumerate() {
                    point[at] = (part * alpha * 255.0).round() as u8;
                }
            }
            let dpi = 96.0 * self.scale;
            let kind = D2D1_PIXEL_FORMAT { format: DXGI_FORMAT_B8G8R8A8_UNORM, alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED };
            let about = D2D1_BITMAP_PROPERTIES { pixelFormat: kind, dpiX: dpi, dpiY: dpi };
            self.target.CreateBitmap(D2D_SIZE_U { width: pixels, height: pixels }, Some(image.as_ptr().cast()), pixels * 4, &about).ok()
        }
    }
}

pub type Area = D2D_RECT_F;

pub const fn area(left: f32, top: f32, right: f32, bottom: f32) -> Area {
    Area { left, top, right, bottom }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Side {
    Left,
    Middle,
    Right,
}

pub struct Pen<'a>(&'a Painter);

impl Pen<'_> {
    pub fn clear(&self, colour: Colour) {
        unsafe { self.0.target.Clear(Some(&colour)) }
    }

    pub fn fill(&self, area: Area, round: f32, colour: Colour) {
        unsafe {
            self.0.brush.SetColor(&colour);
            self.0.target.FillRoundedRectangle(&D2D1_ROUNDED_RECT { rect: area, radiusX: round, radiusY: round }, &self.0.brush);
        }
    }

    /// A line around it, on its inside.
    pub fn line(&self, within: Area, round: f32, colour: Colour, width: f32) {
        let half = width / 2.0;
        let rect = area(within.left + half, within.top + half, within.right - half, within.bottom - half);
        unsafe {
            self.0.brush.SetColor(&colour);
            self.0.target.DrawRoundedRectangle(&D2D1_ROUNDED_RECT { rect, radiusX: round - half, radiusY: round - half }, &self.0.brush, width, None);
        }
    }

    /// Words that may take several lines.
    pub fn write(&self, words: &str, within: Area, letters: Letters, colour: Colour) {
        if let Ok(layout) = self.0.lay(words, letters, within.right - within.left, false) {
            self.put(&layout, within.left, within.top, colour);
        }
    }

    /// One line in the middle of the height. What does not fit ends in three dots.
    pub fn name(&self, words: &str, within: Area, letters: Letters, colour: Colour, side: Side) {
        let Ok(layout) = self.0.lay(words, letters, within.right - within.left, true) else { return };
        let mut size = DWRITE_TEXT_METRICS::default();
        if unsafe { layout.GetMetrics(&mut size) }.is_err() {
            return;
        }
        let free = (within.right - within.left - size.width).max(0.0);
        let left = within.left + if side == Side::Left { 0.0 } else if side == Side::Middle { free / 2.0 } else { free };
        self.put(&layout, left, within.top + (within.bottom - within.top - size.height) / 2.0, colour);
    }

    fn put(&self, layout: &IDWriteTextLayout, left: f32, top: f32, colour: Colour) {
        unsafe {
            self.0.brush.SetColor(&colour);
            self.0.target.DrawTextLayout(windows_numerics::Vector2 { X: left, Y: top }, layout, &self.0.brush, D2D1_DRAW_TEXT_OPTIONS_NONE);
        }
    }

    /// One of the pictures of the browser, exactly on the pixels of the screen.
    pub fn picture(&self, id: usize, middle: (f32, f32), size: f32, colour: Colour) {
        let Some(picture) = self.0.picture(id, size, colour) else { return };
        let at = |value: f32| ((value - size / 2.0) * self.0.scale).round() / self.0.scale;
        let (left, top) = (at(middle.0), at(middle.1));
        let place = area(left, top, left + size, top + size);
        unsafe { self.0.target.DrawBitmap(&picture, Some(&place), 1.0, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR, None) };
    }
}
