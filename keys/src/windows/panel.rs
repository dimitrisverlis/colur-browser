//! Small windows of our own, for the moments in which there is no browser: choosing one of many things, typing the main password, and a question
//! with a few answers. Each is one column of parts. Behind every part that somebody can use stands a real control of Windows, so the keyboard and
//! screen readers know what to do with it.

use super::look::{area, letter_scale, plain, Area, Letters, Look, Painter, Pen, Side, NAME, SMALL, TEXT, TITLE};
use std::cell::{Cell, RefCell};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use windows::core::{w, Result, HSTRING, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
};
use windows::Win32::Graphics::Gdi::{
    BeginPaint, CreateFontW, CreateSolidBrush, DeleteObject, EndPaint, GetDC, GetMonitorInfoW, InvalidateRect, MonitorFromPoint, MonitorFromWindow, ReleaseDC, SetBkColor,
    SetTextColor, CLEARTYPE_QUALITY, CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, FW_NORMAL, HBRUSH, HDC, HFONT, HGDIOBJ, MONITORINFO,
    MONITOR_DEFAULTTONEAREST, OUT_DEFAULT_PRECIS, PAINTSTRUCT,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Accessibility::{CAccPropServices, IAccPropServices, PROPID_ACC_NAME};
use windows::Win32::UI::Controls::{
    CDDS_PREPAINT, CDIS_FOCUS, CDIS_HOT, CDIS_SELECTED, CDRF_DODEFAULT, CDRF_SKIPDEFAULT, DRAWITEMSTRUCT, EM_GETSEL, EM_SETPASSWORDCHAR, MEASUREITEMSTRUCT, NMCUSTOMDRAW,
    NMHDR, NM_CUSTOMDRAW, ODS_SELECTED,
};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetFocus, GetKeyState, SetFocus, VIRTUAL_KEY, VK_CONTROL, VK_DOWN, VK_NEXT, VK_PRIOR, VK_SHIFT, VK_UP,
};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::*;

/// What can stand in such a window, from above to below.
#[derive(Clone, PartialEq)]
pub enum Part {
    Head { picture: usize, title: String, note: String },
    /// Something to type into. There is one at most.
    Field { hint: String, words: String, is_secret: bool },
    /// Of these one is always chosen, unless there are none. Then it says so.
    List { rows: Vec<Row>, chosen: usize, none: String },
    /// One out of a few.
    Choices { label: String, names: Vec<String>, chosen: usize },
    Note { words: String, is_wrong: bool },
    /// The last one leads on.
    Buttons(Vec<Button>),
}

#[derive(Clone, PartialEq, Default)]
pub struct Row {
    pub picture: usize,
    pub title: String,
    pub note: String,
}

#[derive(Clone, PartialEq)]
pub struct Button {
    pub id: u32,
    pub words: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// Everything that stands in the field now.
    Typed(String),
    /// Enter in the field or in the list, or a press on a row, and with which key.
    Taken(usize, How),
    /// One out of a few.
    Chosen(usize),
    Pressed(u32),
    /// What was done while the window was away, and why it did not work.
    Done(std::result::Result<(), String>),
    /// Escape, or somebody has turned to another window.
    Left,
}

/// How somebody has taken a row: with Enter, with Shift and Enter, with Ctrl and Enter, or with Ctrl and C.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum How {
    First,
    Second,
    /// The digits that change every half a minute.
    Code,
    Copy,
    /// The same digits, where nothing can be typed.
    CopyCode,
}

/// What comes next. Parts that are the same as before keep the keyboard and what was typed.
pub enum Next<'a> {
    Stay,
    Show(Vec<Part>),
    /// The window makes room while this is done, because Windows asks something itself.
    Away(Box<dyn FnOnce() -> std::result::Result<(), String> + 'a>),
    End,
}

pub struct About<'a> {
    /// For screen readers.
    pub title: &'a str,
    /// On the screen of this one.
    pub beside: Option<HWND>,
    /// Goes when somebody turns to another window, like a menu.
    pub is_menu: bool,
    pub look: Look,
    /// Asked from time to time. When it says so the window goes by itself, as if somebody had left it.
    pub is_over: Option<&'a dyn Fn() -> bool>,
}

/// Whether this program was started for a test, with a folder that anybody could have made. Then every window says so, or somebody could be led to
/// type their main password there.
pub static IS_TEST: AtomicBool = AtomicBool::new(false);

const WIDTH: f32 = 460.0;
const EDGE: f32 = 18.0;
const GAP: f32 = 12.0;
const FIELD: f32 = 42.0;
const ROW: f32 = 54.0;
/// So many rows are seen at once.
const ROWS: usize = 6;
const PILL: f32 = 34.0;
const BUTTON: f32 = 38.0;
/// A question can open just when somebody types or presses something else.
const LOOKING: Duration = Duration::from_millis(600);

const LIST: i32 = 90;
const EDIT: i32 = 91;
const FIRST_CHOICE: i32 = 100;
const FIRST_BUTTON: i32 = 200;

struct Panel<'a> {
    window: Cell<HWND>,
    painter: Painter,
    font: Cell<HFONT>,
    brush: Cell<HBRUSH>,
    ground: Cell<HBRUSH>,
    parts: RefCell<Vec<Part>>,
    /// Where each part begins and ends.
    places: RefCell<Vec<Area>>,
    controls: RefCell<Vec<(i32, HWND)>>,
    /// While the parts are changed the controls say things that nobody has done.
    is_changing: Cell<bool>,
    is_over: Cell<bool>,
    is_away: Cell<bool>,
    is_menu: bool,
    title: &'a str,
    has_gone: Option<&'a dyn Fn() -> bool>,
    since: Instant,
    hear: RefCell<Box<dyn FnMut(Event) -> Next<'a> + 'a>>,
}

fn is_down(key: VIRTUAL_KEY) -> bool {
    let state = unsafe { GetKeyState(i32::from(key.0)) };
    state < 0
}

fn pixels(value: f32, scale: f32) -> i32 {
    (value * scale).round() as i32
}

fn as_test(mut parts: Vec<Part>) -> Vec<Part> {
    if IS_TEST.load(Ordering::Relaxed) {
        parts.insert(0, Part::Note { words: "TEST. Type no password of your own here. / ΔΟΚΙΜΗ. Μη γράψετε εδώ δικό σας κωδικό.".into(), is_wrong: true });
    }
    parts
}

/// Shows such a window and stays until it is gone.
pub fn show<'a>(about: &About<'a>, parts: Vec<Part>, hear: impl FnMut(Event) -> Next<'a> + 'a) -> Result<()> {
    unsafe {
        // The pictures and the names for screen readers come from parts of Windows that want this in each thread.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let own = GetModuleHandleW(None)?;
        let class = w!("KeysPanel");
        let cursor = LoadCursorW(None, IDC_ARROW)?;
        let icon = LoadIconW(Some(own.into()), PCWSTR(1 as *const u16)).unwrap_or_default();
        RegisterClassW(&WNDCLASSW {
            style: CS_DROPSHADOW,
            lpfnWndProc: Some(receive),
            hInstance: own.into(),
            hCursor: cursor,
            hIcon: icon,
            lpszClassName: class,
            ..Default::default()
        });
        let mut mouse = POINT::default();
        let _ = GetCursorPos(&mut mouse);
        let monitor = match about.beside {
            Some(window) => MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST),
            None => MonitorFromPoint(mouse, MONITOR_DEFAULTTONEAREST),
        };
        let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let _ = GetMonitorInfoW(monitor, &mut screen);
        let work = screen.rcWork;

        // Behind it lies nothing, and it stands above everything until somebody has answered.
        let window = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_CONTROLPARENT,
            class,
            &HSTRING::from(about.title),
            WS_POPUP | WS_CLIPCHILDREN,
            work.left + 10,
            work.top + 10,
            10,
            10,
            None,
            None,
            Some(own.into()),
            None,
        )?;
        let scale = GetDpiForWindow(window) as f32 / 96.0 * letter_scale();
        let panel = Panel {
            window: Cell::new(window),
            painter: Painter::new(about.look, scale)?,
            font: Cell::default(),
            brush: Cell::default(),
            ground: Cell::default(),
            parts: RefCell::default(),
            places: RefCell::default(),
            controls: RefCell::default(),
            is_changing: Cell::new(false),
            is_over: Cell::new(false),
            is_away: Cell::new(false),
            is_menu: about.is_menu,
            title: about.title,
            has_gone: about.is_over,
            since: Instant::now(),
            hear: RefCell::new(Box::new(hear)),
        };
        SetWindowLongPtrW(window, GWLP_USERDATA, (&raw const panel) as isize);
        panel.dress();
        panel.set(as_test(parts));
        let height = pixels(panel.height(), scale);
        let width = pixels(WIDTH, scale);
        let (left, top) = ((work.left + work.right - width) / 2, work.top + (work.bottom - work.top - height).max(0) * 2 / 5);
        let _ = SetWindowPos(window, None, left, top, width, height, SWP_NOZORDER | SWP_NOACTIVATE);
        let _ = ShowWindow(window, SW_SHOWNORMAL);
        let _ = SetForegroundWindow(window);
        panel.take_keyboard();
        SetTimer(Some(window), 1, 500, None);

        let mut message = MSG::default();
        while !panel.is_over.get() && GetMessageW(&mut message, None, 0, 0).as_bool() {
            if !panel.is_key_of_list(&message) && !IsDialogMessageW(window, &message).as_bool() {
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
        SetWindowLongPtrW(window, GWLP_USERDATA, 0);
        let _ = DestroyWindow(window);
        panel.undress();
        Ok(())
    }
}

impl Panel<'_> {
    fn look(&self) -> &Look {
        &self.painter.look
    }

    fn px(&self, value: f32) -> i32 {
        pixels(value, self.painter.scale)
    }

    fn dress(&self) {
        unsafe {
            let window = self.window.get();
            let is_dark = windows::core::BOOL::from(self.look().is_dark);
            let round = DWMWCP_ROUND;
            let edge = plain(self.look().accent);
            let _ = DwmSetWindowAttribute(window, DWMWA_USE_IMMERSIVE_DARK_MODE, (&raw const is_dark).cast(), 4);
            let _ = DwmSetWindowAttribute(window, DWMWA_WINDOW_CORNER_PREFERENCE, (&raw const round).cast(), 4);
            let _ = DwmSetWindowAttribute(window, DWMWA_BORDER_COLOR, (&raw const edge).cast(), 4);
            let height = -self.px(15.0);
            let name = w!("Segoe UI Variable Text");
            self.font.set(CreateFontW(
                height,
                0,
                0,
                0,
                FW_NORMAL.0 as i32,
                0,
                0,
                0,
                DEFAULT_CHARSET,
                OUT_DEFAULT_PRECIS,
                CLIP_DEFAULT_PRECIS,
                CLEARTYPE_QUALITY,
                0,
                name,
            ));
            self.brush.set(CreateSolidBrush(plain(self.look().field)));
            self.ground.set(CreateSolidBrush(plain(self.look().canvas)));
        }
    }

    fn undress(&self) {
        for one in [HGDIOBJ(self.font.get().0), HGDIOBJ(self.brush.get().0), HGDIOBJ(self.ground.get().0)] {
            let _ = unsafe { DeleteObject(one) };
        }
    }

    /* ---- Where everything stands */

    fn height_of(&self, part: &Part) -> f32 {
        let room = WIDTH - 2.0 * EDGE;
        match part {
            Part::Head { title, note, .. } => {
                let note = if note.is_empty() { 0.0 } else { self.painter.size(note, TEXT, room - 52.0).1 + 2.0 };
                (self.painter.size(title, TITLE, room - 52.0).1 + note).max(38.0) + 4.0
            }
            Part::Field { .. } => FIELD,
            Part::List { rows, .. } => ROW * rows.len().clamp(1, ROWS) as f32,
            Part::Choices { .. } => PILL,
            Part::Note { words, .. } => {
                if words.is_empty() {
                    0.0
                } else {
                    self.painter.size(words, SMALL, room).1
                }
            }
            Part::Buttons(_) => BUTTON + 4.0,
        }
    }

    fn height(&self) -> f32 {
        self.places.borrow().last().map_or(0.0, |last| last.bottom) + EDGE
    }

    fn arrange(&self) {
        let mut top = EDGE;
        let parts = self.parts.borrow();
        let places = parts.iter().map(|part| {
            let height = self.height_of(part);
            let place = area(EDGE, top, WIDTH - EDGE, top + height);
            top += if height > 0.0 { height + GAP } else { 0.0 };
            place
        });
        self.places.replace(places.collect());
    }

    fn control(&self, id: i32) -> Option<HWND> {
        self.controls.borrow().iter().find(|(known, _)| *known == id).map(|(_, window)| *window)
    }

    fn make(&self, id: i32, class: PCWSTR, words: &str, style: u32) -> HWND {
        if let Some(known) = self.control(id) {
            return known;
        }
        unsafe {
            let own = GetModuleHandleW(None).unwrap_or_default();
            let style = WINDOW_STYLE(style) | WS_CHILD | WS_VISIBLE | WS_TABSTOP;
            let made = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                class,
                &HSTRING::from(words),
                style,
                0,
                0,
                1,
                1,
                Some(self.window.get()),
                Some(HMENU(id as usize as *mut _)),
                Some(own.into()),
                None,
            );
            let made = made.unwrap_or_default();
            SendMessageW(made, WM_SETFONT, Some(WPARAM(self.font.get().0 as usize)), Some(LPARAM(0)));
            self.controls.borrow_mut().push((id, made));
            made
        }
    }

    fn put(&self, control: HWND, place: Area) {
        let (left, top) = (self.px(place.left), self.px(place.top));
        let how = SWP_NOZORDER | SWP_NOACTIVATE;
        let _ = unsafe { SetWindowPos(control, None, left, top, self.px(place.right) - left, self.px(place.bottom) - top, how) };
    }

    /// Puts these parts there. A control that is needed again stays, with the keyboard in it.
    fn set(&self, parts: Vec<Part>) {
        self.is_changing.set(true);
        // What is only drawn has no control behind it. So it is the name of the window for screen readers, and they say that first. Its title stays a
        // plain one: any program can read that, and some write down which windows somebody has had open.
        let said = parts.iter().filter_map(|part| match part {
            Part::Head { title, note, .. } => Some(format!("{title}. {note}")),
            Part::Note { words, .. } if !words.is_empty() => Some(words.replace('\n', " ")),
            _ => None,
        });
        let words = std::iter::once(self.title.to_string()).chain(said).collect::<Vec<_>>().join(": ");
        name_it(self.window.get(), &words);
        // A test has no other way to hear it (tests/lib/desktop.ps1).
        if IS_TEST.load(Ordering::Relaxed) {
            let _ = unsafe { SetWindowTextW(self.window.get(), &HSTRING::from(&words)) };
        }
        self.parts.replace(parts);
        self.arrange();
        let mut used = Vec::new();
        for (part, &place) in self.parts.borrow().iter().zip(self.places.borrow().iter()) {
            match part {
                Part::Field { hint, words, is_secret } => {
                    let field = self.make(EDIT, w!("EDIT"), words, ES_AUTOHSCROLL as u32);
                    let line = 21.0;
                    let top = place.top + (FIELD - line) / 2.0;
                    self.put(field, area(place.left + 14.0, top, place.right - 14.0, top + line));
                    unsafe {
                        // A dot as Windows draws it.
                        SendMessageW(field, EM_SETPASSWORDCHAR, Some(WPARAM(if *is_secret { 0x25CF } else { 0 })), None);
                        name_it(field, hint);
                        let _ = SetWindowSubclass(field, Some(receive_field), 1, self.window.get().0 as usize);
                    }
                    used.push(EDIT);
                }
                Part::List { rows, chosen, .. } if !rows.is_empty() => {
                    let style = LBS_OWNERDRAWFIXED | LBS_HASSTRINGS | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT;
                    let list = self.make(LIST, w!("LISTBOX"), "", style as u32);
                    self.put(list, area(place.left - 6.0, place.top, place.right + 6.0, place.bottom));
                    unsafe {
                        let _ = SetWindowSubclass(list, Some(receive_list), 1, self.window.get().0 as usize);
                        SendMessageW(list, WM_SETREDRAW, Some(WPARAM(0)), None);
                        SendMessageW(list, LB_RESETCONTENT, None, None);
                        for row in rows {
                            // What a screen reader says.
                            let words = HSTRING::from([row.title.as_str(), row.note.as_str()].join(", "));
                            SendMessageW(list, LB_ADDSTRING, None, Some(LPARAM(words.as_ptr() as isize)));
                        }
                        SendMessageW(list, LB_SETITEMHEIGHT, None, Some(LPARAM(self.px(ROW) as isize)));
                        SendMessageW(list, LB_SETCURSEL, Some(WPARAM(*chosen)), None);
                        SendMessageW(list, WM_SETREDRAW, Some(WPARAM(1)), None);
                        let _ = InvalidateRect(Some(list), None, true);
                    }
                    used.push(LIST);
                }
                Part::Choices { names, chosen, .. } => {
                    let mut left = place.left;
                    for (at, name) in names.iter().enumerate() {
                        let id = FIRST_CHOICE + at as i32;
                        let first = if at == 0 { WS_GROUP.0 } else { 0 };
                        let choice = self.make(id, w!("BUTTON"), name, BS_AUTORADIOBUTTON as u32 | BS_PUSHLIKE as u32 | first);
                        let width = self.painter.size(name, SMALL, 1000.0).0 + 26.0;
                        self.put(choice, area(left, place.top, left + width, place.bottom));
                        unsafe { SendMessageW(choice, BM_SETCHECK, Some(WPARAM(usize::from(at == *chosen))), None) };
                        left += width + 8.0;
                        used.push(id);
                    }
                }
                Part::Buttons(all) => {
                    let mut right = place.right;
                    for (at, button) in all.iter().enumerate().rev() {
                        let id = FIRST_BUTTON + button.id as i32;
                        let is_main = at + 1 == all.len();
                        let kind = if is_main { BS_DEFPUSHBUTTON } else { BS_PUSHBUTTON };
                        let control = self.make(id, w!("BUTTON"), &button.words, kind as u32 | WS_GROUP.0);
                        let width = (self.painter.size(&button.words, NAME, 1000.0).0 + 36.0).max(90.0);
                        self.put(control, area(right - width, place.top + 4.0, right, place.bottom));
                        right -= width + 10.0;
                    }
                    used.extend(all.iter().map(|button| FIRST_BUTTON + button.id as i32));
                }
                _ => {}
            }
        }
        let gone: Vec<_> = self.controls.borrow().iter().filter(|(id, _)| !used.contains(id)).copied().collect();
        self.controls.borrow_mut().retain(|(id, _)| used.contains(id));
        for (_, window) in gone {
            let _ = unsafe { DestroyWindow(window) };
        }
        // From above to below, also for whoever goes from one to the next with the keyboard.
        for id in &used {
            if let Some(control) = self.control(*id) {
                let _ = unsafe { SetWindowPos(control, Some(HWND_BOTTOM), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) };
            }
        }
        self.is_changing.set(false);
        let _ = unsafe { InvalidateRect(Some(self.window.get()), None, false) };
    }

    fn change(&self, parts: Vec<Part>) {
        let parts = as_test(parts);
        if *self.parts.borrow() == parts {
            return;
        }
        self.set(parts);
        let how = SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOMOVE;
        let _ = unsafe { SetWindowPos(self.window.get(), None, 0, 0, self.px(WIDTH), self.px(self.height()), how) };
        let at = unsafe { GetFocus() };
        if !self.controls.borrow().iter().any(|(_, control)| *control == at) {
            self.take_keyboard();
        }
    }

    fn take_keyboard(&self) {
        // In a question the first button is the one that changes nothing.
        let harmless = self.parts.borrow().iter().find_map(|part| if let Part::Buttons(all) = part { all.first().map(|one| FIRST_BUTTON + one.id as i32) } else { None });
        let first = [Some(EDIT), Some(LIST), harmless].into_iter().flatten().find_map(|id| self.control(id));
        if let Some(control) = first {
            let _ = unsafe { SetFocus(Some(control)) };
        }
    }

    fn tell(&self, event: Event) {
        if self.is_changing.get() || self.is_over.get() || self.is_away.get() {
            return;
        }
        // Whoever is told can bring about the next one before this is done.
        let Ok(mut hear) = self.hear.try_borrow_mut() else { return };
        let next = hear(event);
        drop(hear);
        match next {
            Next::Stay => {}
            Next::Show(parts) => self.change(parts),
            Next::Away(work) => {
                let window = self.window.get();
                self.is_away.set(true);
                let _ = unsafe { ShowWindow(window, SW_HIDE) };
                let done = work();
                unsafe {
                    let _ = ShowWindow(window, SW_SHOWNORMAL);
                    let _ = SetForegroundWindow(window);
                }
                self.take_keyboard();
                self.is_away.set(false);
                self.tell(Event::Done(done));
            }
            Next::End => self.is_over.set(true),
        }
    }

    fn is_early(&self) -> bool {
        !self.is_menu && self.since.elapsed() < LOOKING
    }

    /* ---- What somebody does */

    fn chosen(&self) -> Option<usize> {
        let list = self.control(LIST)?;
        usize::try_from(unsafe { SendMessageW(list, LB_GETCURSEL, None, None) }.0).ok()
    }

    /// While somebody types, these keys go through the list below.
    fn is_key_of_list(&self, message: &MSG) -> bool {
        const KEYS: [VIRTUAL_KEY; 4] = [VK_UP, VK_DOWN, VK_PRIOR, VK_NEXT];
        let key = VIRTUAL_KEY(message.wParam.0 as u16);
        let Some(list) = self.control(LIST).filter(|_| message.message == WM_KEYDOWN) else { return false };
        // Only when nothing is marked in the field, or somebody wants to copy that.
        if key == VIRTUAL_KEY(u16::from(b'C')) && is_down(VK_CONTROL) && !self.is_marked() {
            self.take(How::Copy);
            return true;
        }
        if Some(message.hwnd) != self.control(EDIT) || !KEYS.contains(&key) {
            return false;
        }
        unsafe { SendMessageW(list, WM_KEYDOWN, Some(message.wParam), Some(message.lParam)) };
        true
    }

    fn typed(&self) -> String {
        let Some(field) = self.control(EDIT) else { return String::new() };
        unsafe {
            let mut room = vec![0_u16; GetWindowTextLengthW(field) as usize + 1];
            let length = GetWindowTextW(field, &mut room) as usize;
            let words = String::from_utf16_lossy(&room[..length]);
            room.fill(0);
            words
        }
    }

    fn command(&self, id: i32, what: u32) {
        match id {
            EDIT if what == EN_CHANGE => self.tell(Event::Typed(self.typed())),
            LIST if what == LBN_DBLCLK => self.take(How::First),
            LIST => {}
            // Enter, wherever the keyboard is.
            1 if self.is_early() => {}
            1 => match self.control(LIST).and(self.chosen()) {
                Some(_) if is_down(VK_CONTROL) => self.take(How::Code),
                Some(_) => self.take(if is_down(VK_SHIFT) { How::Second } else { How::First }),
                None => self.press_main(),
            },
            2 => self.tell(Event::Left),
            _ if self.is_early() => {}
            FIRST_CHOICE..FIRST_BUTTON => self.tell(Event::Chosen((id - FIRST_CHOICE) as usize)),
            FIRST_BUTTON.. => self.tell(Event::Pressed((id - FIRST_BUTTON) as u32)),
            _ => {}
        }
    }

    fn take(&self, how: How) {
        if let Some(at) = self.chosen() {
            self.tell(Event::Taken(at, how));
        }
    }

    fn is_marked(&self) -> bool {
        let Some(field) = self.control(EDIT) else { return false };
        let (mut from, mut to) = (0_u32, 0_u32);
        unsafe { SendMessageW(field, EM_GETSEL, Some(WPARAM((&raw mut from) as usize)), Some(LPARAM((&raw mut to) as isize))) };
        from != to
    }

    /// The last button leads on, unless the keyboard is on another one.
    fn press_main(&self) {
        let at = unsafe { GetFocus() };
        let focused = self.controls.borrow().iter().find(|(id, control)| *control == at && *id >= FIRST_BUTTON).map(|(id, _)| *id);
        let main = self.parts.borrow().iter().find_map(|part| if let Part::Buttons(all) = part { all.last().map(|one| FIRST_BUTTON + one.id as i32) } else { None });
        if let Some(id) = focused.or(main) {
            self.command(id, BN_CLICKED);
        }
    }

    /* ---- Drawing */

    fn paint(&self) {
        let window = self.window.get();
        let mut about = PAINTSTRUCT::default();
        unsafe {
            let to = BeginPaint(window, &mut about);
            let mut whole = RECT::default();
            let _ = GetClientRect(window, &mut whole);
            self.painter.draw(to, &whole, |pen| self.draw(pen));
            let _ = EndPaint(window, &about);
        }
    }

    fn draw(&self, pen: &Pen) {
        let look = self.look();
        pen.clear(look.canvas);
        for (part, &place) in self.parts.borrow().iter().zip(self.places.borrow().iter()) {
            match part {
                Part::Head { picture, title, note } => {
                    let tile = area(place.left, place.top + 1.0, place.left + 38.0, place.top + 39.0);
                    pen.fill(tile, 8.0, look.chosen);
                    pen.picture(*picture, (tile.left + 19.0, tile.top + 19.0), 20.0, look.accent);
                    let right = area(place.left + 52.0, place.top, place.right, place.bottom);
                    pen.write(title, right, TITLE, look.ink);
                    let height = self.painter.size(title, TITLE, right.right - right.left).1;
                    pen.write(note, area(right.left, right.top + height + 2.0, right.right, right.bottom), TEXT, look.soft);
                }
                Part::Field { .. } => {
                    pen.fill(place, 6.0, look.field);
                    let is_here = self.control(EDIT) == Some(unsafe { GetFocus() });
                    pen.line(place, 6.0, if is_here { look.accent } else { look.edge }, if is_here { 2.0 } else { 1.0 });
                }
                Part::List { rows, none, .. } if rows.is_empty() => pen.name(none, place, TEXT, look.soft, Side::Middle),
                // How much of it there is, and where one is in it.
                Part::List { rows, .. } if rows.len() > ROWS => {
                    let first = self.control(LIST).map_or(0, |list| unsafe { SendMessageW(list, LB_GETTOPINDEX, None, None) }.0) as f32;
                    let height = place.bottom - place.top;
                    let (all, top) = (rows.len() as f32, place.top + height * first / rows.len() as f32);
                    pen.fill(area(place.right + 10.0, top + 2.0, place.right + 14.0, top + height * ROWS as f32 / all - 2.0), 2.0, look.edge);
                }
                Part::Note { words, is_wrong } => pen.write(words, place, SMALL, if *is_wrong { look.wrong } else { look.soft }),
                _ => {}
            }
        }
    }

    fn draw_hint(&self, field: HWND, given: Option<HDC>) {
        let parts = self.parts.borrow();
        let hint = parts.iter().find_map(|part| if let Part::Field { hint, .. } = part { Some(hint) } else { None });
        unsafe {
            let Some(hint) = hint.filter(|_| GetWindowTextLengthW(field) == 0) else { return };
            let mut whole = RECT::default();
            let _ = GetClientRect(field, &mut whole);
            let to = given.unwrap_or_else(|| GetDC(Some(field)));
            self.painter.draw(to, &whole, |pen| {
                pen.clear(self.look().field);
                let (width, height) = (whole.right as f32 / self.painter.scale, whole.bottom as f32 / self.painter.scale);
                pen.name(hint, area(2.0, 0.0, width, height), Letters { size: 15.0, weight: 400 }, self.look().soft, Side::Left);
            });
            if given.is_none() {
                ReleaseDC(Some(field), to);
            }
        }
    }

    fn draw_row(&self, about: &DRAWITEMSTRUCT) {
        let parts = self.parts.borrow();
        let Some(row) = parts.iter().find_map(|part| if let Part::List { rows, .. } = part { rows.get(about.itemID as usize) } else { None }) else { return };
        let look = self.look();
        let is_chosen = about.itemState.0 & ODS_SELECTED.0 != 0;
        let width = (about.rcItem.right - about.rcItem.left) as f32 / self.painter.scale;
        self.painter.draw(about.hDC, &about.rcItem, |pen| {
            pen.clear(look.canvas);
            let whole = area(0.0, 1.0, width, ROW - 1.0);
            if is_chosen {
                pen.fill(whole, 6.0, look.chosen);
                pen.line(whole, 6.0, look.chosen_edge, 1.0);
            }
            let (ink, soft) = if is_chosen { (look.chosen_ink, look.chosen_ink) } else { (look.ink, look.soft) };
            pen.picture(row.picture, (28.0, ROW / 2.0), 20.0, if is_chosen { look.chosen_ink } else { look.accent });
            let right = width - 14.0;
            if row.note.is_empty() {
                pen.name(&row.title, area(54.0, 0.0, right, ROW), NAME, ink, Side::Left);
            } else {
                pen.name(&row.title, area(54.0, 7.0, right, 28.0), NAME, ink, Side::Left);
                pen.name(&row.note, area(54.0, 27.0, right, 46.0), SMALL, soft, Side::Left);
            }
        });
    }

    fn draw_button(&self, about: &NMCUSTOMDRAW) {
        let id = about.hdr.idFrom as i32;
        let words = {
            let mut room = [0_u16; 200];
            let length = unsafe { GetWindowTextW(about.hdr.hwndFrom, &mut room) } as usize;
            String::from_utf16_lossy(&room[..length])
        };
        let look = self.look();
        let is = |state| about.uItemState.contains(state);
        let is_main = self.parts.borrow().iter().any(|part| matches!(part, Part::Buttons(all) if all.last().is_some_and(|one| FIRST_BUTTON + one.id as i32 == id)));
        let is_on = id < FIRST_BUTTON && unsafe { SendMessageW(about.hdr.hwndFrom, BM_GETCHECK, None, None) }.0 == 1;
        let (width, height) =
            ((about.rc.right - about.rc.left) as f32 / self.painter.scale, (about.rc.bottom - about.rc.top) as f32 / self.painter.scale);
        self.painter.draw(about.hdc, &about.rc, |pen| {
            pen.clear(look.canvas);
            let whole = area(0.0, 0.0, width, height);
            let (ground, ink, edge) = if is_main {
                (if is(CDIS_HOT) || is(CDIS_SELECTED) { look.primary_hover } else { look.primary }, look.on_primary, None)
            } else if is_on {
                (look.chosen, look.chosen_ink, Some(look.chosen_edge))
            } else {
                (if is(CDIS_HOT) { look.control_hover } else { look.control }, look.ink, Some(look.rule))
            };
            pen.fill(whole, 6.0, ground);
            if let Some(edge) = edge {
                pen.line(whole, 6.0, edge, 1.0);
            }
            if is(CDIS_FOCUS) {
                let inside = area(2.0, 2.0, width - 2.0, height - 2.0);
                pen.line(inside, 4.5, if is_main { look.on_primary } else { look.accent }, 1.5);
            }
            pen.name(&words, whole, if id < FIRST_BUTTON { SMALL } else { NAME }, ink, Side::Middle);
        });
    }
}

/// The panel of a window, as long as `show` still waits for it.
unsafe fn panel_of<'a>(window: HWND) -> Option<&'a Panel<'a>> {
    unsafe { (GetWindowLongPtrW(window, GWLP_USERDATA) as *const Panel).as_ref() }
}

unsafe extern "system" fn receive(window: HWND, message: u32, what: WPARAM, more: LPARAM) -> LRESULT {
    let usual = || unsafe { DefWindowProcW(window, message, what, more) };
    let Some(panel) = (unsafe { panel_of(window) }) else { return usual() };
    match message {
        WM_PAINT => panel.paint(),
        WM_ERASEBKGND => return LRESULT(1),
        WM_COMMAND => panel.command((what.0 & 0xFFFF) as i32, (what.0 >> 16 & 0xFFFF) as u32),
        WM_DRAWITEM => panel.draw_row(unsafe { &*(more.0 as *const DRAWITEMSTRUCT) }),
        WM_MEASUREITEM => unsafe { (*(more.0 as *mut MEASUREITEMSTRUCT)).itemHeight = panel.px(ROW) as u32 },
        WM_NOTIFY => {
            let head = unsafe { &*(more.0 as *const NMHDR) };
            if head.code == NM_CUSTOMDRAW {
                let about = unsafe { &*(more.0 as *const NMCUSTOMDRAW) };
                // Before that Windows only asks about the ground.
                if about.dwDrawStage != CDDS_PREPAINT {
                    return LRESULT(CDRF_DODEFAULT as isize);
                }
                panel.draw_button(about);
                return LRESULT(CDRF_SKIPDEFAULT as isize);
            }
        }
        WM_CTLCOLOREDIT | WM_CTLCOLORSTATIC => {
            let to = HDC(what.0 as *mut _);
            unsafe {
                SetTextColor(to, plain(panel.look().ink));
                SetBkColor(to, plain(panel.look().field));
            }
            return LRESULT(panel.brush.get().0 as isize);
        }
        WM_CTLCOLORLISTBOX => return LRESULT(panel.ground.get().0 as isize),
        WM_ACTIVATE if what.0 & 0xFFFF == 0 && panel.is_menu => panel.tell(Event::Left),
        WM_CLOSE => panel.tell(Event::Left),
        WM_TIMER if panel.has_gone.is_some_and(|has_gone| has_gone()) => panel.tell(Event::Left),
        _ => return usual(),
    }
    LRESULT(0)
}

/// What a screen reader calls it.
fn name_it(control: HWND, name: &str) {
    unsafe {
        let services: Result<IAccPropServices> = CoCreateInstance(&CAccPropServices, None, CLSCTX_INPROC_SERVER);
        let _ = services.and_then(|services| services.SetHwndPropStr(control, OBJID_CLIENT.0 as u32, CHILDID_SELF, PROPID_ACC_NAME, &HSTRING::from(name)));
    }
}

/// The line around the field says whether the keyboard is in it, and as long as it is empty it says what it is for.
unsafe extern "system" fn receive_field(control: HWND, message: u32, what: WPARAM, more: LPARAM, _: usize, window: usize) -> LRESULT {
    let result = unsafe { DefSubclassProc(control, message, what, more) };
    let window = HWND(window as *mut _);
    match message {
        WM_SETFOCUS | WM_KILLFOCUS => drop(unsafe { InvalidateRect(Some(window), None, false) }),
        WM_PAINT | WM_PRINTCLIENT => {
            if let Some(panel) = unsafe { panel_of(window) } {
                let given = (message == WM_PRINTCLIENT).then_some(HDC(what.0 as *mut _));
                panel.draw_hint(control, given);
            }
        }
        _ => {}
    }
    result
}

/// The wheel, and our own bar beside the list instead of the one of Windows.
unsafe extern "system" fn receive_list(control: HWND, message: u32, what: WPARAM, more: LPARAM, _: usize, window: usize) -> LRESULT {
    unsafe {
        // Asked past this function, which would otherwise be asked again.
        let ask = |what_: u32, how: usize| DefSubclassProc(control, what_, WPARAM(how), LPARAM(0)).0;
        let first = || ask(LB_GETTOPINDEX, 0);
        let before = first();
        let result = if message == WM_MOUSEWHEEL {
            let steps = -isize::from((what.0 >> 16) as u16 as i16) / 40;
            let last = (ask(LB_GETCOUNT, 0) - ROWS as isize).max(0);
            ask(LB_SETTOPINDEX, (before + steps).clamp(0, last) as usize);
            LRESULT(0)
        } else {
            DefSubclassProc(control, message, what, more)
        };
        if first() != before {
            let _ = InvalidateRect(Some(HWND(window as *mut _)), None, false);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation};

    /// The title is there for every program, and what is asked only for screen readers.
    #[test]
    fn a_screen_reader_hears_what_the_title_does_not_say() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let own = GetModuleHandleW(None).unwrap();
            let window = CreateWindowExW(WINDOW_EX_STYLE(0), w!("STATIC"), w!("Title"), WS_POPUP, 0, 0, 10, 10, None, None, Some(own.into()), None).unwrap();
            name_it(window, "What is asked");
            let at = window.0 as usize;
            let reader = std::thread::spawn(move || {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).unwrap();
                automation.ElementFromHandle(HWND(at as *mut _)).unwrap().CurrentName().unwrap().to_string()
            });
            let mut message = MSG::default();
            while !reader.is_finished() {
                while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                    DispatchMessageW(&message);
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            assert_eq!(reader.join().unwrap(), "What is asked");
            let mut room = [0_u16; 100];
            let length = GetWindowTextW(window, &mut room) as usize;
            assert_eq!(String::from_utf16_lossy(&room[..length]), "Title");
            let _ = DestroyWindow(window);
        }
    }
}
