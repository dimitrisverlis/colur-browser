//! The small picture beside the clock: it says whether the passwords are open, and locks them. Its window, which nobody sees, also hears when
//! Windows locks, goes to sleep or ends.

use super::front::Seen;
use super::guard::{self, pointer};
use super::{agent, pick, wide};
use crate::room::Room;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ};
use windows::Win32::System::RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetLastInputInfo, RegisterHotKey, UnregisterHotKey, LASTINPUTINFO, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, VK_SPACE,
};
use windows::Win32::UI::Shell::{
    ExtractIconExW, Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_SHOWTIP, NIF_TIP, NIM_ADD, NIM_DELETE, NIM_MODIFY, NIM_SETVERSION, NOTIFYICONDATAW,
    NOTIFYICON_VERSION_4,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DispatchMessageW, GetCursorPos, GetMessageW, LoadIconW, PostMessageW,
    RegisterClassW, RegisterWindowMessageW, SetForegroundWindow, SetTimer, TrackPopupMenu, TranslateMessage, HICON, IDI_APPLICATION, MF_GRAYED, MF_SEPARATOR,
    MF_STRING, MSG, TPM_NONOTIFY, TPM_RETURNCMD, WM_APP, WM_CONTEXTMENU, WM_ENDSESSION, WM_HOTKEY, WM_NULL, WM_POWERBROADCAST, WM_TIMER, WM_WTSSESSION_CHANGE, WNDCLASSW,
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
static PERSON: OnceLock<Option<String>> = OnceLock::new();
static SSH: OnceLock<String> = OnceLock::new();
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

/// Stays until the program ends. `name` is the one of the browser, and `person` the word for whoever this is for. A test has none, and then
/// nothing shows beside the clock, no keys are heard and nothing is written into what begins with Windows. `ssh` is the pipe for that.
pub fn run(room: Arc<Room>, name: &str, person: Option<&str>, ssh: &str) -> windows::core::Result<()> {
    let _ = SSH.set(ssh.into());
    let news = room.listen();
    let is_seen = person.is_some();
    let _ = PERSON.set(person.map(String::from));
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
        }
        follow(window);
        let at = window.0 as usize;
        std::thread::spawn(move || {
            while news.recv().is_ok() {
                let _ = PostMessageW(Some(HWND(at as *mut _)), CHANGED, WPARAM(0), LPARAM(0));
            }
        });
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

/* ---- Without the browser */

const KEYS: i32 = 1;
static HAS_KEYS: AtomicBool = AtomicBool::new(false);
static ARE_TAKEN: AtomicBool = AtomicBool::new(false);

pub fn are_keys_taken() -> bool {
    ARE_TAKEN.load(Ordering::Relaxed)
}

/// Does what the settings say about the keys and about beginning with Windows, for whoever has a file at all.
fn follow(window: HWND) {
    let Some(room) = ROOM.get() else { return };
    let (has_file, settings) = {
        let desk = room.desk();
        (desk.keeper.settings.file.is_some(), desk.keeper.settings.clone())
    };
    // Nobody who has no key needs any of this.
    let wants_ssh = has_file && settings.has_ssh && !settings.ssh.is_empty();
    agent::follow(room, SSH.get().map_or("", String::as_str), wants_ssh);
    let Some(Some(person)) = PERSON.get() else { return };
    if wants_ssh {
        agent::listen_like_pageant(room);
    }
    let wants_keys = has_file && settings.has_keys;
    if wants_keys != HAS_KEYS.load(Ordering::Relaxed) {
        let done = unsafe {
            if wants_keys {
                RegisterHotKey(Some(window), KEYS, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, u32::from(VK_SPACE.0)).is_ok()
            } else {
                UnregisterHotKey(Some(window), KEYS).is_err()
            }
        };
        HAS_KEYS.store(done, Ordering::Relaxed);
        let is_taken = wants_keys && !done;
        if ARE_TAKEN.swap(is_taken, Ordering::Relaxed) != is_taken {
            room.tell();
        }
    }
    begin_with_windows(NAME.get().map_or("", String::as_str), person, has_file && settings.begins);
}

/// What begins with Windows, only for whoever has turned this on.
const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");

/// `brand` is the name of the browser.
pub fn begin_with_windows(brand: &str, person: &str, is_wanted: bool) {
    let name = wide(&format!("{brand} keys {person}"));
    let line = std::env::current_exe().map(|own| format!("\"{}\" --stay --person {person}", own.display())).unwrap_or_default();
    unsafe {
        let mut room = vec![0_u16; 2048];
        let mut size = (room.len() * 2) as u32;
        let known = RegGetValueW(HKEY_CURRENT_USER, RUN, &name, RRF_RT_REG_SZ, None, Some(room.as_mut_ptr().cast()), Some(&mut size)).is_ok();
        let is_same = known && String::from_utf16_lossy(&room[..(size as usize / 2).saturating_sub(1)]) == line;
        if is_wanted && !is_same {
            let words = wide(&line);
            let _ = RegSetKeyValueW(HKEY_CURRENT_USER, RUN, &name, REG_SZ.0, Some(words.as_ptr().cast()), (words.len() as u32 + 1) * 2);
        } else if !is_wanted && known {
            let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, &name);
        }
    }
}

/// Somebody has pressed the keys. The program that is in front at this moment is the one that is meant.
fn choose() {
    let (Some(room), seen) = (ROOM.get().cloned(), Seen::now()) else { return };
    std::thread::spawn(move || pick::pick(&room, seen.map(Seen::look)));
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
        CHANGED => {
            if PERSON.get().is_some_and(Option::is_some) {
                show(window, false);
            }
            follow(window);
        }
        WM_HOTKEY => choose(),
        WM_TIMER => turn(),
        WM_WTSSESSION_CHANGE if AWAY.contains(&what.0) => ROOM.get().into_iter().for_each(|room| room.lock()),
        WM_POWERBROADCAST if what.0 == SLEEPS => ROOM.get().into_iter().for_each(|room| room.lock()),
        WM_ENDSESSION if what.0 != 0 => end(window),
        _ if message != 0 && message == BAR.load(Ordering::Relaxed) => show(window, true),
        _ => return unsafe { DefWindowProcW(window, message, what, more) },
    }
    LRESULT(0)
}
