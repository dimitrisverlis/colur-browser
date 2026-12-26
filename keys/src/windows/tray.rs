//! The small picture beside the clock: it says whether the passwords are open, and locks them. Its window, which nobody sees, also hears when
//! Windows locks, goes to sleep or ends.

use super::guard::{self, pointer};
use super::wide;
use crate::room::Room;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime};
use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows::Win32::UI::Shell::{
    ExtractIconExW, Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_SHOWTIP, NIF_TIP, NIM_ADD, NIM_DELETE, NIM_MODIFY, NIM_SETVERSION, NOTIFYICONDATAW,
    NOTIFYICON_VERSION_4,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DispatchMessageW, GetCursorPos, GetMessageW, LoadIconW, PostMessageW,
    RegisterClassW, RegisterWindowMessageW, SetForegroundWindow, SetTimer, TrackPopupMenu, TranslateMessage, HICON, IDI_APPLICATION, MF_GRAYED, MF_SEPARATOR,
    MF_STRING, MSG, TPM_NONOTIFY, TPM_RETURNCMD, WM_APP, WM_CONTEXTMENU, WM_ENDSESSION, WM_NULL, WM_POWERBROADCAST, WM_TIMER, WM_WTSSESSION_CHANGE, WNDCLASSW,
    WS_EX_TOOLWINDOW, WS_OVERLAPPED,
};

struct Words {
    open: &'static str,
    locked: &'static str,
    show: &'static str,
    lock: &'static str,
    end: &'static str,
}

const GREEK: Words = Words {
    open: "Οι κωδικοί είναι ανοιχτοί", locked: "Οι κωδικοί είναι κλειδωμένοι", show: "Κωδικοί", lock: "Κλείδωμα τώρα", end: "Έξοδος"
};
const ENGLISH: Words = Words { open: "The passwords are open", locked: "The passwords are locked", show: "Passwords", lock: "Lock now", end: "Exit" };

static ROOM: OnceLock<Arc<Room>> = OnceLock::new();
static NAME: OnceLock<String> = OnceLock::new();
/// Windows says this to everybody after its bar has begun anew. All pictures there are gone then.
static BAR: AtomicU32 = AtomicU32::new(0);

const PRESSED: u32 = WM_APP + 1;
const CHANGED: u32 = WM_APP + 2;
const NIN_SELECT: u32 = 0x400;
const EVERY: u32 = 5_000;
const LOOK: usize = 1;

fn words() -> &'static Words {
    let is_greek = ROOM.get().is_some_and(|room| room.desk().keeper.settings.language.starts_with("el"));
    if is_greek {
        &GREEK
    } else {
        &ENGLISH
    }
}

/// Stays until the program ends. `name` is the one of the browser, and `is_seen` whether there is a picture at all.
pub fn run(room: Arc<Room>, name: &str, is_seen: bool) -> windows::core::Result<()> {
    let news = room.listen();
    let _ = ROOM.set(room);
    let _ = NAME.set(name.into());
    unsafe {
        let own = GetModuleHandleW(None)?;
        let class = w!("KeysTray");
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(hear), hInstance: own.into(), lpszClassName: class, ..Default::default() });
        // Not one for messages only: those do not hear what Windows says to everybody.
        let window = CreateWindowExW(WS_EX_TOOLWINDOW, class, &wide(name), WS_OVERLAPPED, 0, 0, 0, 0, None, None, Some(own.into()), None)?;
        BAR.store(RegisterWindowMessageW(w!("TaskbarCreated")), Ordering::Relaxed);
        let _ = WTSRegisterSessionNotification(window, NOTIFY_FOR_THIS_SESSION);
        SetTimer(Some(window), LOOK, EVERY, None);
        if is_seen {
            show(window, true);
            let at = window.0 as usize;
            std::thread::spawn(move || {
                while news.recv().is_ok() {
                    let _ = PostMessageW(Some(HWND(at as *mut _)), CHANGED, WPARAM(0), LPARAM(0));
                }
            });
        }
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        remove(window);
    }
    Ok(())
}

fn data(window: HWND) -> NOTIFYICONDATAW {
    NOTIFYICONDATAW { cbSize: size_of::<NOTIFYICONDATAW>() as u32, hWnd: window, uID: 1, ..Default::default() }
}

fn picture() -> HICON {
    static PICTURE: OnceLock<usize> = OnceLock::new();
    let icon = *PICTURE.get_or_init(|| unsafe {
        let mut small = HICON::default();
        if let Some(path) = guard::browser() {
            ExtractIconExW(pointer(&wide(&path.to_string_lossy())), 0, None, Some(&mut small), 1);
        }
        if small.is_invalid() {
            small = LoadIconW(None, IDI_APPLICATION).unwrap_or_default();
        }
        small.0 as usize
    });
    HICON(icon as *mut _)
}

fn show(window: HWND, is_new: bool) {
    let (is_open, person) = ROOM.get().map_or((false, String::new()), |room| {
        let desk = room.desk();
        (desk.keeper.is_open(), desk.keeper.settings.name.clone())
    });
    let words = words();
    let mut all = data(window);
    all.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP | NIF_SHOWTIP;
    all.uCallbackMessage = PRESSED;
    all.hIcon = picture();
    // When several people use this browser each of them has a picture here.
    let whose = if person.is_empty() { String::new() } else { format!(" ({person})") };
    let tip = format!("{}{whose}: {}", NAME.get().map_or("", String::as_str), if is_open { words.open } else { words.locked });
    for (place, letter) in all.szTip.iter_mut().take(127).zip(tip.encode_utf16()) {
        *place = letter;
    }
    unsafe {
        let _ = Shell_NotifyIconW(if is_new { NIM_ADD } else { NIM_MODIFY }, &all);
        if is_new {
            all.Anonymous.uVersion = NOTIFYICON_VERSION_4;
            let _ = Shell_NotifyIconW(NIM_SETVERSION, &all);
        }
    }
}

fn remove(window: HWND) {
    let _ = unsafe { Shell_NotifyIconW(NIM_DELETE, &data(window)) };
}

fn menu(window: HWND) {
    const SHOW: usize = 1;
    const LOCK: usize = 2;
    const END: usize = 3;
    let words = words();
    let is_open = ROOM.get().is_some_and(|room| room.desk().keeper.is_open());
    unsafe {
        let Ok(menu) = CreatePopupMenu() else { return };
        let _ = AppendMenuW(menu, MF_STRING, SHOW, &wide(words.show));
        let _ = AppendMenuW(menu, if is_open { MF_STRING } else { MF_STRING | MF_GRAYED }, LOCK, &wide(words.lock));
        let _ = AppendMenuW(menu, MF_SEPARATOR, 0, None);
        let _ = AppendMenuW(menu, MF_STRING, END, &wide(words.end));
        let mut at = POINT::default();
        let _ = GetCursorPos(&mut at);
        // Without this the list would stay when somebody presses elsewhere.
        let _ = SetForegroundWindow(window);
        let chosen = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_NONOTIFY, at.x, at.y, None, window, None).0 as usize;
        let _ = PostMessageW(Some(window), WM_NULL, WPARAM(0), LPARAM(0));
        let _ = DestroyMenu(menu);
        match chosen {
            SHOW => browse(),
            LOCK => ROOM.get().into_iter().for_each(|room| room.lock()),
            END => end(window),
            _ => {}
        }
    }
}

/// The window with all of them belongs to the browser (vault.mjs), and to that of this person.
fn browse() {
    let Some(path) = guard::browser() else { return };
    let mut browser = std::process::Command::new(path);
    if let Some(profile) = ROOM.get().and_then(|room| room.desk().keeper.settings.profile.clone()).filter(|profile| profile.is_dir()) {
        browser.arg("--profile").arg(profile);
    }
    let _ = browser.args(["-new-tab", "about:logins"]).spawn();
}

fn end(window: HWND) -> ! {
    remove(window);
    super::machine::forget();
    std::process::exit(0)
}

/// For how long nobody has touched the keyboard or the mouse.
fn quiet() -> Duration {
    unsafe {
        let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        let is_known = GetLastInputInfo(&mut last).as_bool();
        Duration::from_millis(if is_known { u64::from(GetTickCount().wrapping_sub(last.dwTime)) } else { 0 })
    }
}

/// Every few seconds: whether it is time to lock, and whether the file was changed by somebody else.
fn turn() {
    static SEEN: std::sync::Mutex<Option<(PathBuf, SystemTime, u64)>> = std::sync::Mutex::new(None);
    let Some(room) = ROOM.get() else { return };
    let (after, file, is_ahead) = {
        let desk = room.desk();
        if !desk.keeper.is_open() {
            return;
        }
        (desk.keeper.settings.lock_after, desk.keeper.settings.file.clone(), desk.keeper.is_ahead())
    };
    if after > 0 && quiet() >= Duration::from_secs(u64::from(after) * 60) {
        return room.lock();
    }
    let now = file.and_then(|path| std::fs::metadata(&path).ok().and_then(|about| Some((path, about.modified().ok()?, about.len()))));
    let mut seen = SEEN.lock().unwrap_or_else(|broken| broken.into_inner());
    // Something that could not be written is tried again until it can.
    if is_ahead || now.is_some() && *seen != now {
        *seen = now;
        // To open it takes a moment, and nobody should wait for that here.
        let room = room.clone();
        std::thread::spawn(move || room.look());
    }
}

extern "system" fn hear(window: HWND, message: u32, what: WPARAM, more: LPARAM) -> LRESULT {
    /// The session was locked, somebody else uses this computer now, or it was left from far away.
    const AWAY: [usize; 4] = [0x2, 0x4, 0x6, 0x7];
    const SLEEPS: usize = 4;
    match message {
        PRESSED => match (more.0 & 0xFFFF) as u32 {
            NIN_SELECT => browse(),
            WM_CONTEXTMENU => menu(window),
            _ => {}
        },
        CHANGED => show(window, false),
        WM_TIMER => turn(),
        WM_WTSSESSION_CHANGE if AWAY.contains(&what.0) => ROOM.get().into_iter().for_each(|room| room.lock()),
        WM_POWERBROADCAST if what.0 == SLEEPS => ROOM.get().into_iter().for_each(|room| room.lock()),
        WM_ENDSESSION if what.0 != 0 => end(window),
        _ if message != 0 && message == BAR.load(Ordering::Relaxed) => show(window, true),
        _ => return unsafe { DefWindowProcW(window, message, what, more) },
    }
    LRESULT(0)
}
