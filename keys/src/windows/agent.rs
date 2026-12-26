//! The ways in for ssh, Git and others: the pipe at which OpenSSH of Windows looks, and a window that PuTTY and WinSCP know. Whoever wants a key
//! gets it only after somebody has said yes: which program it is, which key, and for how long.

use super::front::{about, windows_of};
use super::guard::{is_mine, parent_of, program_of};
use super::look::Look;
use super::panel::{self, About, Button, Event, Next, Part};
use super::pick::{self, picture};
use super::pipe;
use crate::programs::Program;
use crate::room::Room;
use crate::ssh::agent::{answer, Keys, Known, Wanted, What, LONGEST};
use crate::ssh::things::key_of;
use crate::vault::Id;
use ssh_key::{PrivateKey, PublicKey};
use std::fs::File;
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use windows::core::{w, Owned, PCSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::DataExchange::COPYDATASTRUCT;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Memory::{MapViewOfFile, OpenFileMappingA, UnmapViewOfFile, VirtualQuery, FILE_MAP_ALL_ACCESS, MEMORY_BASIC_INFORMATION};
use windows::Win32::System::Threading::{GetProcessIdOfThread, OpenThread, THREAD_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, FindWindowW, GetMessageW, RegisterClassW, MSG, WINDOW_EX_STYLE, WM_COPYDATA, WNDCLASSW, WS_OVERLAPPED,
};
use zeroize::Zeroizing;

/// The name that everybody knows.
pub const USUAL: &str = r"\\.\pipe\openssh-ssh-agent";

struct Words {
    title: &'static str,
    asks: fn(&str, &str) -> String,
    sign_in: fn(&str) -> String,
    commit: &'static str,
    paper: fn(&str) -> String,
    unknown: &'static str,
    not_you: &'static str,
    unlock: &'static str,
    how_long: &'static str,
    times: [&'static str; 3],
    no: &'static str,
    yes: &'static str,
    from: fn(&str, &str) -> String,
    somebody: &'static str,
}

const GREEK: Words = Words {
    title: "Κλειδί SSH",
    asks: |who, key| format!("{who} ζητά το κλειδί «{key}»"),
    sign_in: |user| format!("Για σύνδεση ως «{user}»."),
    commit: "Για να υπογράψει μια αλλαγή στο Git.",
    paper: |kind| format!("Για να υπογράψει κάτι: «{kind}»."),
    unknown: "Δεν λέει για ποιον λόγο.",
    not_you: "Αν δεν το ζητήσατε εσείς, πατήστε «Όχι».",
    unlock: "Γράψτε τον κύριο κωδικό σας για να του το δώσετε.",
    how_long: "Για πόσο",
    times: ["Μόνο τώρα", "Για 8 ώρες", "Μέχρι να κλειδώσουν"],
    no: "Όχι",
    yes: "Ναι, δώστε το",
    from: |leaf, top| format!("Το «{leaf}», από το «{top}»,"),
    somebody: "Κάποιο πρόγραμμα",
};

const ENGLISH: Words = Words {
    title: "SSH key",
    asks: |who, key| format!("{who} asks for the key “{key}”"),
    sign_in: |user| format!("For signing in as “{user}”."),
    commit: "For signing a change in Git.",
    paper: |kind| format!("For signing something: “{kind}”."),
    unknown: "It does not say what for.",
    not_you: "If you have not asked for that, press “No”.",
    unlock: "Type your main password to give it.",
    how_long: "For how long",
    times: ["Only now", "For 8 hours", "Until they lock"],
    no: "No",
    yes: "Yes, give it",
    from: |leaf, top| if leaf == top { format!("“{leaf}”") } else { format!("“{leaf}”, from “{top}”,") },
    somebody: "A program",
};

/* ---- Who asks */

/// The program that asks, and the one with a window from which somebody has started it.
#[derive(Debug, Clone, PartialEq)]
struct Asker {
    leaf: Program,
    top: Program,
}

fn asker(process: u32) -> Option<Asker> {
    let leaf = about(&program_of(process)?);
    let mut at = Some(process);
    // Nobody starts anything over so many steps.
    for _ in 0..16 {
        let Some(now) = at else { break };
        if let Some(path) = program_of(now).filter(|_| !windows_of(now).is_empty()) {
            return Some(Asker { leaf, top: about(&path) });
        }
        at = parent_of(now).filter(|&parent| parent != 0 && parent != now);
    }
    Some(Asker { top: leaf.clone(), leaf })
}

/* ---- What somebody has said */

const HOURS: Duration = Duration::from_secs(8 * 60 * 60);

struct Allowed {
    who: Asker,
    key: Id,
    /// With nothing as long as the file stays open.
    until: Option<Instant>,
    session: u64,
}

static ALLOWED: Mutex<Vec<Allowed>> = Mutex::new(vec![]);
/// One question after the other. Whoever waits here can get a yes meanwhile.
static ASKING: Mutex<()> = Mutex::new(());

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|broken| broken.into_inner())
}

fn is_allowed(who: &Asker, key: &Id, session: u64) -> bool {
    let is_same = |one: &Program, other: &Program| one.is_same(other);
    let mut all = locked(&ALLOWED);
    all.retain(|one| one.until.map_or(one.session == session, |until| Instant::now() < until));
    all.iter().any(|one| one.key == *key && is_same(&one.who.leaf, &who.leaf) && is_same(&one.who.top, &who.top))
}

struct Door<'a> {
    room: &'a Room,
    who: Option<Asker>,
}

impl Keys for Door<'_> {
    fn known(&self) -> Vec<Known> {
        let all = self.room.desk().ssh_keys();
        all.into_iter().filter_map(|one| Some(Known { public: PublicKey::from_openssh(&one.public).ok()?.key_data().clone(), name: one.name })).collect()
    }

    fn give(&self, wanted: &Wanted) -> Option<PrivateKey> {
        let all = self.room.desk().ssh_keys();
        let one = all.into_iter().find(|one| PublicKey::from_openssh(&one.public).is_ok_and(|public| *public.key_data() == wanted.public))?;
        let _one_after_the_other = locked(&ASKING);
        let is_open = self.room.desk().keeper.is_open();
        let is_known = is_open && self.who.as_ref().is_some_and(|who| is_allowed(who, &one.id, self.room.desk().keeper.session()));
        if !is_known && !self.ask(&one.name, &one.id, &wanted.what) {
            return None;
        }
        let desk = self.room.desk();
        let vault = desk.keeper.vault().ok()?;
        let item = vault.items().into_iter().find(|item| item.id == one.id && !item.is_gone)?;
        key_of(vault, &item)
    }
}

const NO: u32 = 1;
const YES: u32 = 2;
const HELLO: u32 = 3;

impl Door<'_> {
    /// Whether somebody says yes. Whoever has just typed the main password for it has said so.
    fn ask(&self, name: &str, key: &Id, what: &What) -> bool {
        let words = if self.room.desk().keeper.settings.language.starts_with("el") { &GREEK } else { &ENGLISH };
        let who = self.who.as_ref().map_or_else(|| words.somebody.to_string(), |who| (words.from)(&who.leaf.name, &who.top.name));
        let title = (words.asks)(&who, name);
        let reason = match what {
            What::SignIn(user) => (words.sign_in)(user),
            What::Paper(kind) if kind == "git" => words.commit.into(),
            What::Paper(kind) => (words.paper)(kind),
            What::Unknown => words.unknown.into(),
        };
        let note = format!("{reason} {}", words.not_you);
        let locked_note = format!("{reason} {}", words.unlock);
        let is_locked = !self.room.desk().keeper.is_open();
        let lock = |wrong: &str| {
            let mut parts = pick::lock_parts(self.room, [&title, &locked_note], wrong);
            if let Some(Part::Head { picture, .. }) = parts.first_mut() {
                *picture = picture::SSH;
            }
            parts
        };
        let question = |chosen: usize| {
            vec![
                Part::Head { picture: picture::SSH, title: title.clone(), note: note.clone() },
                Part::Choices { label: words.how_long.into(), names: words.times.map(String::from).into(), chosen },
                Part::Buttons(vec![Button { id: NO, words: words.no.into() }, Button { id: YES, words: words.yes.into() }]),
            ]
        };
        let (mut is_yes, mut chosen, mut typed) = (false, 0, Zeroizing::new(String::new()));
        let room = self.room;
        let parts = if is_locked { lock("") } else { question(chosen) };
        let shown = panel::show(&About { title: words.title, beside: None, is_menu: false, look: Look::now() }, parts, |event| {
            let done = match event {
                Event::Typed(words) => {
                    typed = Zeroizing::new(words);
                    return Next::Stay;
                }
                Event::Chosen(at) => {
                    chosen = at;
                    return Next::Stay;
                }
                Event::Left | Event::Pressed(NO) => return Next::End,
                Event::Pressed(HELLO) if is_locked => return Next::Away(Box::new(move || pick::unlock(room, HELLO, ""))),
                Event::Pressed(YES) if is_locked => pick::unlock(room, YES, &typed),
                Event::Pressed(_) => Ok(()),
                Event::Done(done) => done,
                Event::Taken(..) => return Next::Stay,
            };
            match done {
                Ok(()) => {
                    is_yes = true;
                    Next::End
                }
                Err(why) => Next::Show(lock(&why)),
            }
        });
        if let Err(error) = shown {
            eprintln!("The question about a key: {error}");
            return false;
        }
        if let (true, Some(who), 1 | 2) = (is_yes, &self.who, chosen) {
            let until = (chosen == 1).then(|| Instant::now() + HOURS);
            locked(&ALLOWED).push(Allowed { who: who.clone(), key: key.clone(), until, session: self.room.desk().keeper.session() });
        }
        is_yes
    }
}

/* ---- The pipe */

static IS_WANTED: AtomicBool = AtomicBool::new(false);
static IS_RUNNING: AtomicBool = AtomicBool::new(false);
/// Another program has this name already, for example the service of Windows itself.
static IS_TAKEN: AtomicBool = AtomicBool::new(false);

pub fn is_taken() -> bool {
    IS_TAKEN.load(Ordering::Relaxed)
}

static PIPE: Mutex<Option<String>> = Mutex::new(None);

pub fn pipe_now() -> Option<String> {
    locked(&PIPE).clone()
}

/// Begins or ends listening. Asked again and again, with whatever the settings say now.
pub fn follow(room: &Arc<Room>, name: &str, is_wanted: bool) {
    IS_WANTED.store(is_wanted, Ordering::SeqCst);
    if !is_wanted {
        IS_TAKEN.store(false, Ordering::Relaxed);
        // It waits for the next one who asks, and that is us.
        if IS_RUNNING.load(Ordering::SeqCst) {
            let _ = pipe::reach(name);
        }
        return;
    }
    if IS_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let (room, name) = (room.clone(), name.to_string());
    std::thread::spawn(move || {
        *locked(&PIPE) = Some(name.clone());
        let mut is_first = true;
        while IS_WANTED.load(Ordering::SeqCst) {
            match pipe::wait(&name, is_first) {
                Ok(pipe) if IS_WANTED.load(Ordering::SeqCst) => {
                    is_first = false;
                    let room = room.clone();
                    std::thread::spawn(move || serve(pipe, &room));
                }
                Ok(_) => break,
                // Somebody can end the other one, so it is tried again from time to time.
                Err(_) if is_first => {
                    if !IS_TAKEN.swap(true, Ordering::Relaxed) {
                        room.tell();
                    }
                    std::thread::sleep(Duration::from_secs(5));
                    continue;
                }
                Err(_) => std::thread::sleep(Duration::from_millis(200)),
            }
            if IS_TAKEN.swap(false, Ordering::Relaxed) {
                room.tell();
            }
        }
        *locked(&PIPE) = None;
        IS_RUNNING.store(false, Ordering::SeqCst);
    });
}

fn serve(mut pipe: File, room: &Room) -> io::Result<()> {
    let mut who = None;
    loop {
        let mut size = [0; 4];
        pipe.read_exact(&mut size)?;
        let size = u32::from_be_bytes(size) as usize;
        if size == 0 || size > LONGEST {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let mut question = vec![0; size];
        pipe.read_exact(&mut question)?;
        // Looked up only once, and only when it matters: a look at a large program takes a moment.
        if who.is_none() && question[0] == 13 {
            who = pipe::who_asks(&pipe).and_then(asker);
        }
        let answer = answer(&Door { room, who: who.clone() }, &question);
        pipe.write_all(&(answer.len() as u32).to_be_bytes())?;
        pipe.write_all(&answer)?;
        pipe.flush()?;
    }
}

/* ---- The window for PuTTY and WinSCP. They write the question into memory that both can see, and send its name. */

const PAGEANT: usize = 0x804E_50BA;
static ROOM: OnceLock<Arc<Room>> = OnceLock::new();

/// Stays until the program ends. When there is a window with this name already, whoever has that one keeps it.
pub fn listen_like_pageant(room: &Arc<Room>) {
    if ROOM.set(room.clone()).is_err() {
        return;
    }
    std::thread::spawn(|| unsafe {
        let name = w!("Pageant");
        if FindWindowW(name, name).is_ok() {
            return;
        }
        let Ok(own) = GetModuleHandleW(None) else { return };
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(hear), hInstance: own.into(), lpszClassName: name, ..Default::default() });
        if CreateWindowExW(WINDOW_EX_STYLE(0), name, name, WS_OVERLAPPED, 0, 0, 0, 0, None, None, Some(own.into()), None).is_err() {
            return;
        }
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            DispatchMessageW(&message);
        }
    });
}

unsafe extern "system" fn hear(window: HWND, message: u32, what: WPARAM, more: LPARAM) -> LRESULT {
    if message != WM_COPYDATA {
        return unsafe { DefWindowProcW(window, message, what, more) };
    }
    let is_done = ROOM.get().filter(|_| IS_WANTED.load(Ordering::SeqCst)).is_some_and(|room| {
        let data = unsafe { &*(more.0 as *const COPYDATASTRUCT) };
        let length = data.cbData as usize;
        if data.dwData != PAGEANT || length == 0 || length > 200 || data.lpData.is_null() {
            return false;
        }
        let name = unsafe { std::slice::from_raw_parts(data.lpData.cast::<u8>(), length) };
        name.last() == Some(&0) && answer_in_memory(room, name).is_some()
    });
    LRESULT(isize::from(is_done))
}

/// `PageantRequest` and the number of the thread that asks.
fn thread_in(name: &[u8]) -> Option<u32> {
    let words = std::str::from_utf8(name).ok()?.trim_end_matches('\0');
    u32::from_str_radix(words.strip_prefix("PageantRequest")?, 16).ok()
}

fn answer_in_memory(room: &Room, name: &[u8]) -> Option<()> {
    unsafe {
        let map = Owned::new(OpenFileMappingA(FILE_MAP_ALL_ACCESS.0, false, PCSTR(name.as_ptr())).ok()?);
        // Another person on this computer could have made it.
        if !is_mine(*map) {
            return None;
        }
        let view = MapViewOfFile(*map, FILE_MAP_ALL_ACCESS, 0, 0, 0);
        if view.Value.is_null() {
            return None;
        }
        let mut about = MEMORY_BASIC_INFORMATION::default();
        VirtualQuery(Some(view.Value), &mut about, size_of::<MEMORY_BASIC_INFORMATION>());
        let memory = std::slice::from_raw_parts_mut(view.Value.cast::<u8>(), about.RegionSize);
        let who = thread_in(name)
            .and_then(|thread| OpenThread(THREAD_QUERY_LIMITED_INFORMATION, false, thread).ok())
            .map(|thread| Owned::new(thread))
            .and_then(|thread| asker(GetProcessIdOfThread(*thread)));
        let done = memory
            .first_chunk::<4>()
            .map(|size| u32::from_be_bytes(*size) as usize)
            .and_then(|size| Some(memory.get(4..4 + size)?.to_vec()))
            .map(|question| answer(&Door { room, who }, &question))
            .filter(|answer| answer.len() + 4 <= memory.len())
            .map(|answer| {
                memory[..4].copy_from_slice(&(answer.len() as u32).to_be_bytes());
                memory[4..4 + answer.len()].copy_from_slice(&answer);
            });
        let _ = UnmapViewOfFile(view);
        done
    }
}
