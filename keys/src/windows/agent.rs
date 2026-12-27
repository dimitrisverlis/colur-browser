//! The ways in for ssh, Git and others: the pipe at which OpenSSH of Windows looks, and a window that PuTTY and WinSCP know. Whoever wants a key
//! gets it only after somebody has said yes: which program it is, which key, and for how long.

use super::front::{about, windows_of};
use super::guard::{began, is_mine, parent_of, program_of};
use super::look::Look;
use super::panel::{self, About, Button, Event, Next, Part};
use super::pick::{self, picture};
use super::pipe;
use crate::programs::{tidy, tidy_to, Program};
use crate::room::Room;
use crate::ssh::agent::{answer, Keys, Known, Line, Wanted, What, Where, LONGEST};
use crate::ssh::key::read;
use crate::ssh::things::{key_of, Shown};
use crate::vault::{Id, Item, Vault};
use base64::prelude::*;
use signature::{Signer, Verifier};
use ssh_key::public::KeyData;
use ssh_key::{HashAlg, PrivateKey, PublicKey, Signature};
use std::fs::File;
use std::io::{self, Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use windows::core::{w, Owned, PCSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::DataExchange::COPYDATASTRUCT;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Memory::{
    MapViewOfFile, OpenFileMappingA, UnmapViewOfFile, VirtualQuery, FILE_MAP_ALL_ACCESS, MEMORY_BASIC_INFORMATION, MEM_COMMIT, PAGE_READWRITE,
};
use windows::Win32::System::Threading::{GetCurrentThreadId, GetProcessIdOfThread, OpenThread, THREAD_QUERY_LIMITED_INFORMATION, THREAD_TERMINATE};
use windows::Win32::System::IO::CancelSynchronousIo;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, FindWindowW, GetMessageW, MsgWaitForMultipleObjects, PeekMessageW, RegisterClassW, MSG, PM_NOREMOVE,
    PM_QS_SENDMESSAGE, QS_SENDMESSAGE, WINDOW_EX_STYLE, WM_COPYDATA, WNDCLASSW, WS_OVERLAPPED,
};
use zeroize::Zeroizing;

/// The name that everybody knows.
pub const USUAL: &str = r"\\.\pipe\openssh-ssh-agent";

struct Words {
    title: &'static str,
    asks: fn(&str, &str) -> String,
    /// A server asks through ssh.
    asks_from_afar: fn(&str) -> String,
    afar: fn(Option<&str>) -> String,
    sign_in: fn(&str, Option<&str>) -> String,
    commit: &'static str,
    paper: fn(&str) -> String,
    unknown: &'static str,
    not_you: &'static str,
    unlock: &'static str,
    how_long: &'static str,
    times: [&'static str; 3],
    no: &'static str,
    yes: &'static str,
    started: fn(&str) -> String,
    /// Behind the name of a program that nobody has signed, and between the names of two keys.
    unsigned: &'static str,
    or: &'static str,
    signed: fn(&Program) -> String,
    unsure: &'static str,
    somebody: &'static str,
}

const GREEK: Words = Words {
    title: "Κλειδί SSH",
    asks: |who, key| format!("Το «{who}» ζητά το κλειδί «{key}»"),
    asks_from_afar: |key| format!("Ένας διακομιστής ζητά το κλειδί «{key}»"),
    afar: |name| format!("Έχετε συνδεθεί {} με ssh, και το ζητά από εκεί. Αν δεν κάνετε κάτι εκεί αυτή τη στιγμή, πατήστε «Όχι».", name.map_or("κάπου".into(), |name| format!("στο {name}"))),
    sign_in: |user, server| server.map_or_else(|| format!("Για σύνδεση ως «{user}»."), |server| format!("Για σύνδεση ως «{user}» στο {server}.")),
    commit: "Για να υπογράψει μια αλλαγή στο Git.",
    paper: |kind| format!("Για να υπογράψει κάτι: «{kind}»."),
    unknown: "Δεν λέει για ποιον λόγο.",
    not_you: "Αν δεν το ζητήσατε εσείς, πατήστε «Όχι».",
    unlock: "Γράψτε τον κύριο κωδικό σας για να το δώσετε.",
    how_long: "Για πόσο",
    times: ["Μόνο τώρα", "Για 8 ώρες", "Μέχρι να κλειδώσουν"],
    no: "Όχι",
    yes: "Ναι, δώστε το",
    started: |names| format!("Το ξεκίνησαν: {names}."),
    unsigned: "χωρίς υπογραφή",
    or: "» ή «",
    signed: |program| program.publisher.as_ref().map_or_else(|| format!("Κανείς δεν έχει υπογράψει το πρόγραμμα: {}", program.path), |one| format!("Το πρόγραμμα το έχει υπογράψει: {one}.")),
    unsure: "Αυτό λέει το ίδιο για τον εαυτό του, και δεν μπορούμε να το ελέγξουμε.",
    somebody: "Κάποιο πρόγραμμα",
};

const ENGLISH: Words = Words {
    title: "SSH key",
    asks: |who, key| format!("“{who}” asks for the key “{key}”"),
    asks_from_afar: |key| format!("A server asks for the key “{key}”"),
    afar: |name| format!("You are signed in to {} with ssh, and it asks from there. If you are not doing anything there right now, press “No”.", name.unwrap_or("it")),
    sign_in: |user, server| server.map_or_else(|| format!("For signing in as “{user}”."), |server| format!("For signing in as “{user}” to {server}.")),
    commit: "For signing a change in Git.",
    paper: |kind| format!("For signing something: “{kind}”."),
    unknown: "It does not say what for.",
    not_you: "If you have not asked for that, press “No”.",
    unlock: "Type your main password to give it.",
    how_long: "For how long",
    times: ["Only now", "For 8 hours", "Until they lock"],
    no: "No",
    yes: "Yes, give it",
    started: |names| format!("It was started by: {names}."),
    unsigned: "not signed",
    or: "” or “",
    signed: |program| program.publisher.as_ref().map_or_else(|| format!("Nobody has signed this program: {}", program.path), |one| format!("The program is signed by {one}.")),
    unsure: "It says so about itself, and we cannot check that.",
    somebody: "A program",
};

/* ---- Who asks */

/// The program that asks, and all that have started one another before it, up to the one with a window from which somebody has begun it.
#[derive(Debug, Clone)]
struct Asker {
    chain: Vec<Program>,
    /// Whether the last one of these has such a window. When one of them has ended already nobody can tell who has begun it all, and any program could
    /// end that way.
    is_whole: bool,
    /// Its number and when it began, by which Windows knows it.
    process: (u32, u64),
    /// Whoever comes by the way of Pageant says by themselves who they are.
    is_sure: bool,
}

fn asker(process: u32, is_sure: bool) -> Option<Asker> {
    let (mut chain, mut is_whole) = (vec![], false);
    let mut at = Some(process);
    // Nobody starts anything over more steps than that.
    while let Some(now) = at.filter(|_| chain.len() < 10) {
        let Some(path) = program_of(now) else { break };
        chain.push(about(&path));
        is_whole = !windows_of(now).is_empty();
        if is_whole {
            break;
        }
        at = parent_of(now);
    }
    // From the desktop of a test nobody sees the windows of others.
    let is_whole = is_whole || panel::IS_TEST.load(Ordering::Relaxed);
    (!chain.is_empty()).then_some(Asker { chain, is_whole, process: (process, began(process)?), is_sure })
}

/* ---- What somebody has said */

const HOURS: Duration = Duration::from_secs(8 * 60 * 60);
/// Whoever has heard a no does not ask again at once. A server could go on until somebody presses the wrong button.
const PEACE: Duration = Duration::from_secs(10);
const LONG_PEACE: Duration = Duration::from_secs(10 * 60);

struct Allowed {
    who: Vec<Program>,
    key: Id,
    what: What,
    /// The sum of the key of the server.
    server: Option<String>,
    /// With nothing as long as the file stays open.
    until: Option<Instant>,
    session: u64,
}

static ALLOWED: Mutex<Vec<Allowed>> = Mutex::new(vec![]);
static REFUSED: Mutex<Vec<((u32, u64), Instant)>> = Mutex::new(vec![]);
/// One question after the other. Whoever waits here can get a yes meanwhile.
static ASKING: Mutex<()> = Mutex::new(());

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|broken| broken.into_inner())
}

fn is_allowed(who: &Asker, key: &Id, wanted: &Wanted, session: u64) -> bool {
    let is_same = |mine: &[Program]| mine.len() == who.chain.len() && mine.iter().zip(&who.chain).all(|(one, other)| one.is_same(other));
    let mut all = locked(&ALLOWED);
    all.retain(|one| one.until.map_or(one.session == session, |until| Instant::now() < until));
    all.iter().any(|one| one.key == *key && one.what == wanted.what && one.server == wanted.server.as_ref().map(sum_of) && is_same(&one.who))
}

/// Whether a yes may count for longer than this once: only when it is clear who asks and what for, and that nobody asks from afar. For signing in,
/// ssh has to say with which server, as it has done since 2022.
fn can_last(who: Option<&Asker>, wanted: &Wanted) -> bool {
    let is_clear = match wanted.what {
        What::SignIn(_) => wanted.server.is_some(),
        What::Paper(_) => true,
        What::Unknown => false,
    };
    is_clear && wanted.from == Where::Here && who.is_some_and(|who| who.is_sure && who.is_whole)
}

/// Where a question really comes from. What is written on this computer is signed by `ssh-keygen`, and never by ssh itself. When that one asks for such a
/// signature it only passes on what a server wants, and one from before 2022 does not say so.
fn as_it_is(who: Option<&Asker>, wanted: &Wanted) -> Wanted {
    let is_ssh = who.and_then(|who| who.chain.first()).is_some_and(|leaf| leaf.file == "ssh.exe");
    let from = if is_ssh && matches!(wanted.what, What::Paper(_)) && wanted.from == Where::Here { Where::Afar(wanted.server.clone()) } else { wanted.from.clone() };
    Wanted { from, ..wanted.clone() }
}

fn sum_of(server: &KeyData) -> String {
    server.fingerprint(HashAlg::Sha256).to_string()
}

/// Where ssh of this person keeps what it knows. In a test that is a made-up folder.
pub static HOME: OnceLock<PathBuf> = OnceLock::new();

/// By which name ssh on this computer knows a server, out of the list that it keeps itself.
fn name_of(server: &KeyData) -> Option<String> {
    let key = BASE64_STANDARD.encode(PublicKey::from(server.clone()).to_bytes().ok()?);
    let path = HOME.get()?.join(".ssh").join("known_hosts");
    if std::fs::metadata(&path).ok()?.len() > 4 << 20 {
        return None;
    }
    let list = String::from_utf8_lossy(&std::fs::read(path).ok()?).into_owned();
    list.lines().find_map(|line| {
        let mut parts = line.split_whitespace();
        // Some let ssh write only a sum of the name.
        let names = parts.next().filter(|names| !names.starts_with(['#', '@', '|']))?;
        let is_this = parts.nth(1) == Some(key.as_str());
        is_this.then(|| tidy(&names.split(',').next().unwrap_or_default().replace(['[', ']'], "")))
    })
}

struct Door<'a> {
    room: &'a Room,
    who: Option<Asker>,
    /// Whoever listens there, as long as nobody turns that off (`follow`).
    time: u64,
    /// To see whether the other side is still there.
    pipe: Option<&'a File>,
}

impl Keys for Door<'_> {
    fn known(&self) -> Vec<Known> {
        let all = self.room.desk().ssh_keys();
        all.into_iter().filter_map(|one| Some(Known { public: PublicKey::from_openssh(&one.public).ok()?.key_data().clone(), name: one.name })).collect()
    }

    fn give(&self, wanted: &Wanted) -> Option<PrivateKey> {
        // The same one can be there twice, and somebody else can have written the public part of one beside something of their own.
        let mut all = self.room.desk().ssh_keys();
        all.retain(|one| PublicKey::from_openssh(&one.public).is_ok_and(|public| *public.key_data() == wanted.public));
        self.choose(&mut all, &wanted.public);
        // When nobody can tell which one it is their names are said.
        let or = if self.is_greek() { GREEK.or } else { ENGLISH.or };
        let first = &Shown { name: all.iter().take(MOST).map(|one| one.name.as_str()).collect::<Vec<_>>().join(or), ..all.first()?.clone() };
        let wanted = &as_it_is(self.who.as_ref(), wanted);
        let _one_after_the_other = locked(&ASKING);
        if !is_time(self.time) || self.is_refused() {
            return None;
        }
        let is_open = self.room.desk().keeper.is_open();
        let session = self.room.desk().keeper.session();
        let is_known = is_open && can_last(self.who.as_ref(), wanted) && self.who.as_ref().is_some_and(|who| is_allowed(who, &first.id, wanted, session));
        if !is_known && !self.ask(first, wanted) {
            self.refuse(wanted);
            return None;
        }
        // Somebody can have turned it off meanwhile.
        if !is_time(self.time) {
            return None;
        }
        // It can have been locked until now.
        self.choose(&mut all, &wanted.public);
        all.truncate(MOST);
        let desk = self.room.desk();
        let vault = desk.keeper.vault().ok()?;
        let items = vault.items();
        all.iter().find_map(|one| {
            let item = items.iter().find(|item| item.id == one.id && !item.is_gone)?;
            key_of(vault, item).filter(|key| *key.public_key().key_data() == wanted.public)
        })
    }
}

/// Whether both halves of this one belong together. Only one that opens without a password can be looked at so quickly, and all that are made here do.
fn is_whole(vault: &Vault, item: &Item, public: &KeyData) -> bool {
    let is_right = |key: PrivateKey| {
        let proof: Option<Signature> = Signer::try_sign(&key, b"both halves").ok();
        proof.is_some_and(|proof| Verifier::verify(public, b"both halves", &proof).is_ok())
    };
    item.files.iter().filter_map(|name| vault.attachment(&item.id, name)).any(|bytes| std::str::from_utf8(&bytes).ok().and_then(|words| read(words, None).ok()).is_some_and(is_right))
}

const NO: u32 = 1;
const YES: u32 = 2;
const HELLO: u32 = 3;

/// Nobody has the same key more often than this. Each can take a moment to open.
const MOST: usize = 3;
const LONGEST_LOOK: Duration = Duration::from_millis(1500);

impl Door<'_> {
    fn is_greek(&self) -> bool {
        self.room.desk().keeper.settings.language.starts_with("el")
    }

    /// Of several with the same public part the one that really has the other half. A file from somebody else can have any public part in it.
    fn choose(&self, all: &mut Vec<Shown>, public: &KeyData) {
        if all.len() < 2 {
            return;
        }
        let desk = self.room.desk();
        let Ok(vault) = desk.keeper.vault() else { return };
        let items = vault.items();
        // Somebody can also have made very many that each take a moment.
        let end = Instant::now() + LONGEST_LOOK;
        let fits = |one: &Shown| Instant::now() < end && items.iter().find(|item| item.id == one.id && !item.is_gone).is_some_and(|item| is_whole(vault, item, public));
        if let Some(at) = all.iter().position(fits) {
            *all = vec![all.swap_remove(at)];
        }
    }

    fn is_refused(&self) -> bool {
        let mut all = locked(&REFUSED);
        all.retain(|(_, until)| Instant::now() < *until);
        self.who.as_ref().is_some_and(|who| all.iter().any(|(process, _)| *process == who.process))
    }

    fn refuse(&self, wanted: &Wanted) {
        if let Some(who) = &self.who {
            let peace = if wanted.from == Where::Here { PEACE } else { LONG_PEACE };
            locked(&REFUSED).push((who.process, Instant::now() + peace));
        }
    }

    /// Whether somebody says yes. Whoever has just typed the main password for it has said so.
    fn ask(&self, key: &Shown, wanted: &Wanted) -> bool {
        let words = if self.is_greek() { &GREEK } else { &ENGLISH };
        let chain = self.who.as_ref().map_or(&[][..], |who| &who.chain);
        let leaf = chain.first();
        let server = wanted.server.as_ref().and_then(name_of);
        let reason = match &wanted.what {
            What::SignIn(user) => (words.sign_in)(&tidy_to(user, 40), server.as_deref()),
            What::Paper(kind) if kind == "git" => words.commit.into(),
            What::Paper(kind) => (words.paper)(&tidy_to(kind, 40)),
            What::Unknown => words.unknown.into(),
        };
        let (title, reason) = match &wanted.from {
            Where::Here => ((words.asks)(leaf.map_or(words.somebody, |leaf| &leaf.name), &key.name), format!("{reason} {}", words.not_you)),
            Where::Afar(host) => ((words.asks_from_afar)(&key.name), format!("{} {reason}", (words.afar)(host.as_ref().and_then(name_of).as_deref()))),
        };
        // From the window in which somebody has begun it down to this one. Each says its name itself, so behind that stands who has signed it.
        let mut above: Vec<_> = chain.iter().skip(1).rev().collect();
        above.dedup_by(|one, other| one.is_same(other));
        // And no name may look as if it were two.
        let plain = |name: &str| name.replace(['(', ')', ','], " ").split_whitespace().collect::<Vec<_>>().join(" ");
        let names: Vec<_> = above.iter().map(|one| format!("{} ({})", plain(&one.name), one.publisher.as_deref().unwrap_or(words.unsigned))).collect();
        let started = (!names.is_empty()).then(|| (words.started)(&names.join(", ")));
        let unsure = self.who.as_ref().filter(|who| !who.is_sure).map(|_| words.unsure.to_string());
        let details = [started, leaf.map(|leaf| (words.signed)(leaf)), unsure].into_iter().flatten().collect::<Vec<_>>().join("\n");
        let details = || Part::Note { words: details.clone(), is_wrong: false };

        let is_locked = !self.room.desk().keeper.is_open();
        let lock = |wrong: &str| {
            let mut parts = pick::lock_parts(self.room, [&title, &format!("{reason} {}", words.unlock)], wrong);
            if let Some(Part::Head { picture, .. }) = parts.first_mut() {
                *picture = picture::SSH;
            }
            parts.insert(1, details());
            parts
        };
        let can_last = can_last(self.who.as_ref(), wanted);
        let question = |chosen: usize| {
            let mut parts = vec![Part::Head { picture: picture::SSH, title: title.clone(), note: reason.clone() }, details()];
            if can_last {
                parts.push(Part::Choices { label: words.how_long.into(), names: words.times.map(String::from).into(), chosen });
            }
            parts.push(Part::Buttons(vec![Button { id: NO, words: words.no.into() }, Button { id: YES, words: words.yes.into() }]));
            parts
        };
        let (mut is_yes, mut chosen, mut typed) = (false, 0, Zeroizing::new(String::new()));
        let room = self.room;
        let parts = if is_locked { lock("") } else { question(chosen) };
        // Nobody has to answer somebody who has gone.
        let (time, pipe) = (self.time, self.pipe);
        let is_over = move || !is_time(time) || pipe.is_some_and(|pipe| !pipe::is_open(pipe));
        let shown = panel::show(&About { title: words.title, beside: None, is_menu: false, look: Look::now(), is_over: Some(&is_over) }, parts, |event| {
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
        if let (true, true, Some(who), 1 | 2) = (is_yes, can_last, &self.who, chosen) {
            locked(&ALLOWED).push(Allowed {
                who: who.chain.clone(),
                key: key.id.clone(),
                what: wanted.what.clone(),
                server: wanted.server.as_ref().map(sum_of),
                until: (chosen == 1).then(|| Instant::now() + HOURS),
                session: self.room.desk().keeper.session(),
            });
        }
        is_yes
    }
}

/* ---- The pipe */

static IS_WANTED: AtomicBool = AtomicBool::new(false);
/// Another number after each time that somebody has turned it off. Whatever was open before that is over.
static TIME: AtomicU64 = AtomicU64::new(0);

fn is_time(time: u64) -> bool {
    IS_WANTED.load(Ordering::SeqCst) && TIME.load(Ordering::SeqCst) == time
}

/// Every thread that serves somebody, by what Windows calls it, for the moment when that is over while it waits for the next question.
static OPEN: Mutex<Vec<(u32, isize)>> = Mutex::new(vec![]);

/// Stands in that list as long as it is there.
struct Listed(u32);

impl Listed {
    fn new() -> Listed {
        let number = unsafe { GetCurrentThreadId() };
        if let Ok(thread) = unsafe { OpenThread(THREAD_TERMINATE, false, number) } {
            locked(&OPEN).push((number, thread.0 as isize));
        }
        Listed(number)
    }
}

impl Drop for Listed {
    fn drop(&mut self) {
        locked(&OPEN).retain(|(number, thread)| {
            if *number == self.0 {
                let _ = unsafe { CloseHandle(HANDLE(*thread as *mut _)) };
            }
            *number != self.0
        });
    }
}

/// Nobody who was there before hears anything any more, and no yes from before counts.
fn end_all() {
    TIME.fetch_add(1, Ordering::SeqCst);
    locked(&ALLOWED).clear();
    let count = || locked(&OPEN).len();
    let _ = std::thread::Builder::new().spawn(move || {
        let end = Instant::now() + Duration::from_secs(3);
        while count() > 0 && Instant::now() < end {
            for (_, thread) in locked(&OPEN).iter() {
                let _ = unsafe { CancelSynchronousIo(HANDLE(*thread as *mut _)) };
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    });
}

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
    let was_wanted = IS_WANTED.swap(is_wanted, Ordering::SeqCst);
    if !is_wanted {
        IS_TAKEN.store(false, Ordering::Relaxed);
        if was_wanted {
            end_all();
        }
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
    let begun = std::thread::Builder::new().spawn(move || {
        *locked(&PIPE) = Some(name.clone());
        let mut is_first = true;
        while IS_WANTED.load(Ordering::SeqCst) {
            match pipe::wait(&name, is_first) {
                Ok(pipe) if IS_WANTED.load(Ordering::SeqCst) => {
                    is_first = false;
                    let room = room.clone();
                    let time = TIME.load(Ordering::SeqCst);
                    // When Windows gives us none the one who asks hears nothing, and all others do.
                    let _ = std::thread::Builder::new().spawn(move || serve(pipe, &room, time));
                }
                Ok(_) => break,
                // One of our own from before is just ending.
                Err(_) if is_first && !locked(&OPEN).is_empty() => std::thread::sleep(Duration::from_millis(100)),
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
    if begun.is_err() {
        IS_RUNNING.store(false, Ordering::SeqCst);
    }
}

fn serve(mut pipe: File, room: &Room, time: u64) -> io::Result<()> {
    let _listed = Listed::new();
    let mut who = None;
    let mut line = Line::default();
    while is_time(time) {
        let mut size = [0; 4];
        pipe.read_exact(&mut size)?;
        let size = u32::from_be_bytes(size) as usize;
        if size == 0 || size > LONGEST {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let mut question = vec![0; size];
        pipe.read_exact(&mut question)?;
        if !is_time(time) {
            break;
        }
        // Looked up only once, and only when it matters: a look at a large program takes a moment.
        if who.is_none() && question[0] == 13 {
            who = pipe::who_asks(&pipe).and_then(|process| asker(process, true));
        }
        let answer = answer(&Door { room, who: who.clone(), time, pipe: Some(&pipe) }, &mut line, &question);
        pipe.write_all(&(answer.len() as u32).to_be_bytes())?;
        pipe.write_all(&answer)?;
        pipe.flush()?;
    }
    Ok(())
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
        // On a thread of its own. While the question is open this one would otherwise hear the next one who asks in the middle of the first, and
        // wait for itself.
        let (room, name) = (room.clone(), name.to_vec());
        let begun = std::thread::Builder::new().spawn(move || answer_in_memory(&room, &name).is_some());
        begun.is_ok_and(|thread| {
            // Whatever others say to all windows is heard meanwhile, or they would wait as long as the question is open. The next one who asks is heard,
            // too, and gets a thread of its own.
            while !thread.is_finished() {
                unsafe {
                    let _ = MsgWaitForMultipleObjects(None, false, 50, QS_SENDMESSAGE);
                    let _ = PeekMessageW(&mut MSG::default(), None, 0, 0, PM_NOREMOVE | PM_QS_SENDMESSAGE);
                }
            }
            thread.join().unwrap_or(false)
        })
    });
    LRESULT(isize::from(is_done))
}

/// `PageantRequest` and the number of the thread that asks.
fn thread_in(name: &[u8]) -> Option<u32> {
    let words = std::str::from_utf8(name).ok()?.trim_end_matches('\0');
    u32::from_str_radix(words.strip_prefix("PageantRequest")?, 16).ok()
}

fn answer_in_memory(room: &Room, name: &[u8]) -> Option<()> {
    if name.last() != Some(&0) {
        return None;
    }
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
        // Only what is really there can be read. A part can be promised and not given yet.
        let length = if about.State == MEM_COMMIT && about.Protect == PAGE_READWRITE { about.RegionSize.min(4 + LONGEST) } else { 0 };
        let memory = std::slice::from_raw_parts_mut(view.Value.cast::<u8>(), length);
        // Whoever asks has written this number, so it says only who they want to be.
        let who = thread_in(name)
            .and_then(|thread| OpenThread(THREAD_QUERY_LIMITED_INFORMATION, false, thread).ok())
            .map(|thread| Owned::new(thread))
            .and_then(|thread| asker(GetProcessIdOfThread(*thread), false));
        let time = TIME.load(Ordering::SeqCst);
        let done = memory
            .first_chunk::<4>()
            .map(|size| u32::from_be_bytes(*size) as usize)
            .and_then(|size| Some(memory.get(4..size.checked_add(4)?)?.to_vec()))
            .map(|question| answer(&Door { room, who, time, pipe: None }, &mut Line::default(), &question))
            .filter(|answer| answer.len() + 4 <= memory.len())
            .map(|answer| {
                memory[..4].copy_from_slice(&(answer.len() as u32).to_be_bytes());
                memory[4..4 + answer.len()].copy_from_slice(&answer);
            });
        let _ = UnmapViewOfFile(view);
        done
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::key::make;

    #[test]
    fn a_yes_lasts_only_when_it_is_clear_who_asks_and_from_where() {
        let public = make("maria").public_key().key_data().clone();
        let program = |file: &str| Program { name: file.into(), file: file.into(), ..Default::default() };
        let who = |file: &str, is_whole: bool| Asker { chain: vec![program(file), program("terminal.exe")], is_whole, process: (1, 1), is_sure: true };
        let wanted = |what: What, server: bool| Wanted { public: public.clone(), what, server: server.then(|| public.clone()), from: Where::Here };
        let lasts = |who: &Asker, wanted: &Wanted| can_last(Some(who), &as_it_is(Some(who), wanted));
        let (sign_in, paper) = (wanted(What::SignIn("git".into()), true), wanted(What::Paper("git".into()), false));
        assert!(lasts(&who("ssh.exe", true), &sign_in) && lasts(&who("ssh-keygen.exe", true), &paper));
        assert!(!lasts(&who("ssh.exe", false), &sign_in), "the one who has started it has ended, and nobody can tell who that was");
        assert!(!lasts(&who("ssh.exe", true), &wanted(What::SignIn("git".into()), false)));
        assert!(!lasts(&who("ssh-keygen.exe", true), &wanted(What::Unknown, true)));
        // No ssh on this computer wants that by itself.
        assert!(!lasts(&who("ssh.exe", true), &paper));
        assert_eq!(as_it_is(Some(&who("ssh.exe", true)), &wanted(What::Paper("git".into()), true)).from, Where::Afar(Some(public.clone())));
        assert_eq!(as_it_is(Some(&who("ssh.exe", true)), &sign_in).from, Where::Here);
    }
}
