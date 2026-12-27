//! A suggestion beside the field in which another program asks for a password. It comes only in programs of which somebody has said once before that
//! one of their passwords is for them (pick.rs), and only while the passwords are open. All others are left alone: to ask a program about its
//! fields makes many of them slower for as long as they run.

use super::front::{Front, Seen};
use super::look::{area, letter_scale, plain, Area, Look, Painter, Side, NAME, SMALL};
use super::pick::{self, picture};
use crate::programs::{self, Program};
use crate::room::Room;
use crate::vault::Item;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use windows::core::{w, Result, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND};
use windows::Win32::Graphics::Gdi::{BeginPaint, EndPaint, GetMonitorInfoW, InvalidateRect, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONEAREST, PAINTSTRUCT};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, SetWinEventHook, TreeScope_Descendants, UIA_EditControlTypeId, UIA_IsPasswordPropertyId, HWINEVENTHOOK,
};
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows::Win32::UI::WindowsAndMessaging::*;

const CLASS: PCWSTR = w!("KeysBeside");
const WIDTH: f32 = 300.0;
const ROW: f32 = 46.0;
const LAST: f32 = 34.0;
const EDGE: f32 = 5.0;
/// More than these would cover what somebody has to read there.
const MOST: usize = 3;
/// It can come just when somebody presses at this place.
const EARLY: Duration = Duration::from_millis(400);

/// What is shown: a picture, a name and for whom, and a last row that leads to all others.
#[derive(Clone, PartialEq)]
pub struct Row {
    pub title: String,
    pub note: String,
}

struct Card {
    window: HWND,
    painter: Painter,
    rows: Vec<Row>,
    others: String,
    over: Option<usize>,
    since: Instant,
    place: RECT,
}

thread_local! {
    static CARD: RefCell<Option<Card>> = const { RefCell::new(None) };
    /// The one that was pressed, for whoever shows it.
    static TAKEN: RefCell<Option<usize>> = const { RefCell::new(None) };
    static WATCH: RefCell<Option<Watch>> = const { RefCell::new(None) };
}

impl Card {
    /// Below the field, or above it when there is no room. It takes no keyboard, so the program does not even notice.
    fn new(rows: Vec<Row>, others: String, field: RECT, look: Look) -> Result<Card> {
        unsafe {
            let own = GetModuleHandleW(None)?;
            RegisterClassW(&WNDCLASSW {
                style: CS_DROPSHADOW,
                lpfnWndProc: Some(receive),
                hInstance: own.into(),
                hCursor: LoadCursorW(None, IDC_HAND)?,
                lpszClassName: CLASS,
                ..Default::default()
            });
            let how = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            let window = CreateWindowExW(how, CLASS, w!(""), WS_POPUP, field.left, field.bottom, 10, 10, None, None, Some(own.into()), None)?;
            let scale = GetDpiForWindow(window) as f32 / 96.0 * letter_scale();
            let (round, line) = (DWMWCP_ROUND, plain(look.edge));
            let _ = DwmSetWindowAttribute(window, DWMWA_WINDOW_CORNER_PREFERENCE, (&raw const round).cast(), 4);
            let _ = DwmSetWindowAttribute(window, DWMWA_BORDER_COLOR, (&raw const line).cast(), 4);
            let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            let _ = GetMonitorInfoW(MonitorFromRect(&field, MONITOR_DEFAULTTONEAREST), &mut screen);
            let work = screen.rcWork;
            let px = |value: f32| (value * scale).round() as i32;
            let (width, height) = (px(WIDTH).max((field.right - field.left).min(px(400.0))), px(2.0 * EDGE + ROW * rows.len() as f32 + LAST));
            let gap = px(6.0);
            let left = field.left.min(work.right - width).max(work.left);
            let below = field.bottom + gap;
            let top = if below + height <= work.bottom { below } else { (field.top - gap - height).max(work.top) };
            let card = Card { window, painter: Painter::new(look, scale)?, rows, others, over: None, since: Instant::now(), place: field };
            let _ = SetWindowPos(window, Some(HWND_TOPMOST), left, top, width, height, SWP_NOACTIVATE);
            let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
            Ok(card)
        }
    }

    fn width(&self) -> f32 {
        let mut whole = RECT::default();
        let _ = unsafe { GetClientRect(self.window, &mut whole) };
        whole.right as f32 / self.painter.scale
    }

    fn row(&self, at: usize) -> Area {
        let top = EDGE + ROW * at as f32;
        area(EDGE, top, self.width() - EDGE, top + if at < self.rows.len() { ROW } else { LAST })
    }

    fn at(&self, y: i16) -> Option<usize> {
        let y = f32::from(y) / self.painter.scale;
        (0..=self.rows.len()).find(|&at| (self.row(at).top..self.row(at).bottom).contains(&y))
    }

    fn paint(&self) {
        let mut about = PAINTSTRUCT::default();
        unsafe {
            let to = BeginPaint(self.window, &mut about);
            let mut whole = RECT::default();
            let _ = GetClientRect(self.window, &mut whole);
            let look = &self.painter.look;
            self.painter.draw(to, &whole, |pen| {
                pen.clear(look.canvas);
                for at in 0..=self.rows.len() {
                    let place = self.row(at);
                    let is_over = self.over == Some(at);
                    if is_over {
                        pen.fill(place, 6.0, look.chosen);
                    }
                    let (ink, soft) = if is_over { (look.chosen_ink, look.chosen_ink) } else { (look.ink, look.soft) };
                    let words = area(place.left + 44.0, place.top, place.right - 10.0, place.bottom);
                    let Some(row) = self.rows.get(at) else {
                        pen.name(&self.others, words, SMALL, soft, Side::Left);
                        continue;
                    };
                    pen.picture(picture::KEY, (place.left + 22.0, place.top + ROW / 2.0), 18.0, if is_over { look.chosen_ink } else { look.accent });
                    if row.note.is_empty() {
                        pen.name(&row.title, words, NAME, ink, Side::Left);
                    } else {
                        pen.name(&row.title, area(words.left, words.top + 4.0, words.right, words.top + 24.0), NAME, ink, Side::Left);
                        pen.name(&row.note, area(words.left, words.top + 23.0, words.right, words.top + 41.0), SMALL, soft, Side::Left);
                    }
                }
            });
            let _ = EndPaint(self.window, &about);
        }
    }
}

fn hide() {
    if let Some(card) = CARD.take() {
        let _ = unsafe { DestroyWindow(card.window) };
    }
}

unsafe extern "system" fn receive(window: HWND, message: u32, what: WPARAM, more: LPARAM) -> LRESULT {
    let y = (more.0 >> 16) as i16;
    // While it is drawn or goes nobody else holds it.
    let change = |work: &dyn Fn(&mut Card)| {
        CARD.with(|card| {
            if let Ok(mut card) = card.try_borrow_mut() {
                card.iter_mut().filter(|card| card.window == window).for_each(work);
            }
        })
    };
    match message {
        WM_PAINT => {
            CARD.with(|card| card.try_borrow().ok().and_then(|card| card.as_ref().map(Card::paint)));
        }
        WM_ERASEBKGND => return LRESULT(1),
        // The program below keeps the keyboard.
        WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
        WM_MOUSEMOVE | WM_MOUSELEAVE => {
            // Only while it is there: whoever asks to hear of its leaving afterwards hears it at once, again and again.
            if message == WM_MOUSEMOVE {
                let mut leave = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: window, dwHoverTime: 0 };
                let _ = unsafe { TrackMouseEvent(&mut leave) };
            }
            change(&|card| {
                let over = if message == WM_MOUSEMOVE { card.at(y) } else { None };
                if std::mem::replace(&mut card.over, over) != over {
                    let _ = unsafe { InvalidateRect(Some(window), None, false) };
                }
            });
        }
        WM_LBUTTONUP => change(&|card| {
            if card.since.elapsed() > EARLY {
                TAKEN.set(card.at(y));
            }
        }),
        _ => return unsafe { DefWindowProcW(window, message, what, more) },
    }
    LRESULT(0)
}

/* ---- Where somebody is asked for a password */

/// The field in which the keyboard is, if a password belongs there or stands in the same window. Some programs take long to answer, and some never do:
/// these are not asked again before they have.
fn field_of(front: &Front) -> Option<RECT> {
    static IS_ASKING: AtomicBool = AtomicBool::new(false);
    if IS_ASKING.swap(true, Ordering::SeqCst) {
        return None;
    }
    let (tell, hear) = channel();
    let (window, process) = (front.window().0 as usize, front.process());
    let begun = std::thread::Builder::new().spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let look = || -> Result<Option<RECT>> {
            let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
            let field = automation.GetFocusedElement()?;
            if field.CurrentProcessId()? as u32 != process {
                return Ok(None);
            }
            let has_password = || -> Result<bool> {
                let is_password = automation.CreatePropertyCondition(UIA_IsPasswordPropertyId, &VARIANT::from(true))?;
                // Nothing found is an empty answer, which counts as trouble here.
                Ok(automation.ElementFromHandle(HWND(window as *mut _))?.FindFirst(TreeScope_Descendants, &is_password).is_ok())
            };
            if !field.CurrentIsPassword()?.as_bool() && !(field.CurrentControlType()? == UIA_EditControlTypeId && has_password()?) {
                return Ok(None);
            }
            let place = field.CurrentBoundingRectangle()?;
            Ok((place.right - place.left > 30 && place.bottom - place.top > 8).then_some(place))
        };
        let found = look().ok().flatten();
        IS_ASKING.store(false, Ordering::SeqCst);
        let _ = tell.send(found);
    });
    if begun.is_err() {
        IS_ASKING.store(false, Ordering::SeqCst);
    }
    hear.recv_timeout(Duration::from_millis(700)).ok().flatten()
}

/// How often it looks after somebody has come to such a program or to another field in it, and how often while something is shown.
const SOON: u32 = 250;
const OFTEN: u32 = 500;
/// A window that has only just opened needs some time until there are fields in it.
const TRIES: u32 = 16;
/// Nobody wants to have it there for ever.
const LONGEST: Duration = Duration::from_secs(45);
const LOOK: usize = 1;

struct Watch {
    room: Arc<Room>,
    window: HWND,
    /// The program in front, and what belongs to it.
    front: Option<(Front, Vec<Item>)>,
    tries: u32,
    /// Somebody has begun to type there, or does not want any of it. Until they go elsewhere nothing comes.
    is_quiet: bool,
    /// What we type ourselves goes from field to field, and nobody wants to be asked again on the way.
    until: Instant,
    /// Who has signed a file, as long as it is the same one. To look takes a moment.
    known: HashMap<PathBuf, (SystemTime, u64, Program)>,
}

impl Watch {
    fn begin(&mut self, is_new: bool) {
        hide();
        if is_new {
            self.front = None;
            self.is_quiet = false;
        }
        self.tries = 0;
        unsafe { SetTimer(Some(self.window), LOOK, SOON, None) };
    }

    fn rest(&self) {
        let _ = unsafe { KillTimer(Some(self.window), LOOK) };
    }

    /// Everything that somebody has for the program in front. Most programs are none of these, and then nothing more is done.
    fn find(&mut self) -> Option<(Front, Vec<Item>)> {
        let seen = Seen::now()?;
        let file = seen.path().file_name()?.to_string_lossy().to_lowercase();
        let all: Vec<Item> = {
            let desk = self.room.desk();
            desk.keeper.vault().ok()?.items()
        };
        let all: Vec<_> = all.into_iter().filter(|item| !item.is_gone && item.ours.programs.iter().any(|one| one["file"] == *file)).collect();
        if all.is_empty() {
            return None;
        }
        let about = std::fs::metadata(seen.path()).ok()?;
        let (changed, size) = (about.modified().ok()?, about.len());
        let known = self.known.get(seen.path()).filter(|(then, long, _)| *then == changed && *long == size).map(|(.., program)| program.clone());
        let path = seen.path().to_path_buf();
        let front = seen.look_with(known);
        self.known.insert(path, (changed, size, front.program.clone()));
        let all: Vec<_> = all.into_iter().filter(|item| programs::is_for(item, &front.program)).collect();
        (!all.is_empty() && !front.is_above).then_some((front, all))
    }

    fn look(&mut self) {
        if self.is_quiet {
            return self.rest();
        }
        if self.front.is_none() {
            self.front = self.find();
        }
        let Some((front, items)) = &self.front else { return self.rest() };
        // Also when the passwords have been locked meanwhile: then not even the names stay there.
        if !front.is_still() || !self.room.desk().keeper.is_open() {
            return self.begin(true);
        }
        let shown = CARD.with(|card| card.borrow().as_ref().map(|card| (card.place, card.since)));
        let field = field_of(front);
        match (field, shown) {
            (Some(field), Some((place, since))) if field == place && since.elapsed() < LONGEST => {}
            (Some(_), Some((_, since))) if since.elapsed() >= LONGEST => {
                self.is_quiet = true;
                hide();
            }
            (Some(field), _) => {
                hide();
                let words = pick::words(&self.room);
                let rows = items.iter().take(MOST).map(|item| Row { title: item.title.clone(), note: item.user.clone() }).collect();
                match Card::new(rows, words.another.into(), field, Look::now()) {
                    Ok(card) => CARD.set(Some(card)),
                    Err(error) => eprintln!("The suggestion beside a field: {error}"),
                }
                unsafe { SetTimer(Some(self.window), LOOK, OFTEN, None) };
            }
            (None, Some(_)) => self.begin(false),
            (None, None) => {
                self.tries += 1;
                if self.tries >= TRIES {
                    self.rest();
                }
            }
        }
    }

    /// Somebody has pressed on one of them.
    fn take(&mut self, at: usize) {
        hide();
        self.rest();
        self.is_quiet = true;
        self.until = Instant::now() + Duration::from_secs(8);
        let Some((front, items)) = self.front.clone() else { return };
        let room = self.room.clone();
        let _ = std::thread::Builder::new().spawn(move || match items.get(at).filter(|_| at < MOST) {
            Some(item) => pick::type_known(&room, &front, item.clone()),
            None => pick::pick(&room, Some(front)),
        });
    }
}

unsafe extern "system" fn heard(_: HWINEVENTHOOK, event: u32, _window: HWND, object: i32, _: i32, _: u32, _: u32) {
    WATCH.with(|watch| {
        // Our own work can bring such news along.
        let Ok(mut watch) = watch.try_borrow_mut() else { return };
        let Some(watch) = watch.as_mut() else { return };
        match event {
            EVENT_SYSTEM_FOREGROUND => watch.begin(true),
            // Only in a program that is one of these.
            EVENT_OBJECT_FOCUS if watch.front.is_some() && Instant::now() > watch.until => {
                watch.is_quiet = false;
                watch.begin(false);
            }
            EVENT_OBJECT_VALUECHANGE if object == OBJID_CLIENT.0 && CARD.with(|card| card.try_borrow().is_ok_and(|card| card.is_some())) => {
                watch.is_quiet = true;
                hide();
            }
            _ => {}
        }
    });
}

static IS_WANTED: OnceLock<std::sync::atomic::AtomicBool> = OnceLock::new();

/// Looks after this from now on, or leaves every program alone. It begins only once.
pub fn follow(room: &Arc<Room>, is_wanted: bool) {
    if let Some(known) = IS_WANTED.get() {
        return known.store(is_wanted, Ordering::Relaxed);
    }
    if !is_wanted {
        return;
    }
    let _ = IS_WANTED.set(AtomicBool::new(true));
    let room = room.clone();
    std::thread::spawn(move || unsafe {
        // The pictures are read with a part of Windows that wants this.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(own) = GetModuleHandleW(None) else { return };
        let class = w!("KeysWatch");
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(turn), hInstance: own.into(), lpszClassName: class, ..Default::default() });
        let Ok(window) = CreateWindowExW(WINDOW_EX_STYLE(0), class, w!(""), WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, Some(own.into()), None) else { return };
        WATCH.set(Some(Watch { room, window, front: None, tries: 0, is_quiet: false, until: Instant::now(), known: HashMap::new() }));
        let how = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
        for event in [EVENT_SYSTEM_FOREGROUND, EVENT_OBJECT_FOCUS, EVENT_OBJECT_VALUECHANGE] {
            SetWinEventHook(event, event, None, Some(heard), 0, 0, how);
        }
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            DispatchMessageW(&message);
            if let Some(at) = TAKEN.take() {
                WATCH.with(|watch| watch.borrow_mut().iter_mut().for_each(|watch| watch.take(at)));
            }
        }
    });
}

unsafe extern "system" fn turn(window: HWND, message: u32, what: WPARAM, more: LPARAM) -> LRESULT {
    if message != WM_TIMER {
        return unsafe { DefWindowProcW(window, message, what, more) };
    }
    let is_wanted = IS_WANTED.get().is_some_and(|wanted| wanted.load(std::sync::atomic::Ordering::Relaxed));
    WATCH.with(|watch| {
        if let Ok(mut watch) = watch.try_borrow_mut() {
            watch.iter_mut().for_each(|watch| {
                if is_wanted {
                    watch.look();
                } else {
                    hide();
                    watch.rest();
                }
            });
        }
    });
    LRESULT(0)
}

/// For a test: shows it at this place until somebody has pressed on a row, and says which one.
pub fn try_it(rows: Vec<Row>, others: &str, field: RECT, most: Duration) -> Option<usize> {
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    let card = Card::new(rows, others.into(), field, Look::now()).inspect_err(|error| eprintln!("{error}")).ok()?;
    let window = card.window;
    CARD.set(Some(card));
    let end = Instant::now() + most;
    let mut message = MSG::default();
    let mut taken = None;
    while taken.is_none() && Instant::now() < end {
        unsafe {
            while PeekMessageW(&mut message, Some(window), 0, 0, PM_REMOVE).as_bool() {
                DispatchMessageW(&message);
            }
        }
        taken = TAKEN.take();
        std::thread::sleep(Duration::from_millis(15));
    }
    hide();
    taken
}
