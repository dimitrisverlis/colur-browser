//! On a Mac and on Linux. `--talk` holds the file of a `--person` and carries lines between it and whoever has started it, which is the browser
//! (vault.sys.mjs). There is no other way to it: no name under which another program could find it, and nothing that stays when the browser has gone.
//! Then everything is locked. A test names a folder instead of a person, with `--home`.
//!
//! `--forget` takes away what this program itself has kept for a person who was deleted, or for `--everybody`. The file with the passwords stays where
//! somebody has put it.

use keys::desk::Desk;
use keys::keeper::{sweep, Keeper};
use keys::room::Room;
use keys::unix::{all_homes, be_alone, end_now, hide, make_home, worked, Child};
use serde_json::{json, Value};
use std::io::{self, BufRead, Read, Write};
use std::path::PathBuf;
use std::process::exit;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::thread::{sleep, spawn};
use std::time::{Duration, Instant, SystemTime};

/// From brand.json (scripts/keys.mjs).
const FOLDER: &str = match option_env!("KEYS_FOLDER") {
    Some(name) => name,
    None => "Keys",
};
/// No line is longer than that. Everything that a locked file can hold in words fits into one (kdbx::most), and so does a file beside a thing
/// (desk.rs), in the letters that JSON needs for them.
const LONGEST: u64 = 192 << 20;
/// So often it looks whether the file was changed by somebody else.
const EVERY: Duration = Duration::from_secs(5);
/// After so many turns it looks for second files beside ours. That is about a minute.
const TURNS: u32 = 12;
/// A drive can stop answering, for example one of another computer. Whoever locks relies on it all the same. So long this program may stand still then, without
/// doing anything itself.
const TO_LOCK: Duration = Duration::from_secs(15);
/// So long it may stand still over the last wishes of a browser that has gone.
const AFTERWARDS: Duration = Duration::from_secs(20);
/// No longer than this in all. When a new version waits the browser waits for this program too, and the engine ends that after a minute.
const AT_MOST: Duration = Duration::from_secs(50);
/// How long it waits for the one of a browser that has only just closed.
const PATIENCE: Duration = Duration::from_secs(55);

/// It becomes the name of a folder.
fn is_word(person: &str) -> bool {
    (8..=64).contains(&person.len()) && person.bytes().all(|letter| letter.is_ascii_digit() || letter.is_ascii_lowercase())
}

fn after(words: &[String], name: &str) -> Option<String> {
    words.iter().position(|word| word == name).and_then(|at| words.get(at + 1)).cloned()
}

/// Nothing when nobody has said whose it is.
fn home_of(words: &[String]) -> Option<PathBuf> {
    if let Some(home) = after(words, "--home") {
        return Some(PathBuf::from(home));
    }
    Some(all_homes(FOLDER)?.join(after(words, "--person").filter(|person| is_word(person))?))
}

pub fn main() {
    hide();
    let words: Vec<String> = std::env::args().skip(1).collect();
    let has = |word: &str| words.iter().any(|one| one == word);
    let result = match home_of(&words) {
        Some(home) if has("--talk") => talk(home),
        Some(home) if has("--forget") && has("--person") => forget(home),
        None if has("--forget") && has("--everybody") => forget_all(),
        // Nothing stays here, so there is nothing to end. And somebody can have only pressed on it.
        _ => Ok(()),
    };
    if let Err(error) = &result {
        eprintln!("{error}");
    }
    exit(i32::from(result.is_err()));
}

fn line(from: &mut impl BufRead) -> io::Result<Option<String>> {
    let mut line = String::new();
    let length = from.take(LONGEST).read_line(&mut line)?;
    match length {
        0 => Ok(None),
        _ if length as u64 == LONGEST => Err(io::ErrorKind::InvalidData.into()),
        _ => Ok(Some(line)),
    }
}

type Out = Arc<Mutex<io::Stdout>>;

fn say(out: &Out, line: &str) -> io::Result<()> {
    let mut to = out.lock().unwrap_or_else(|broken| broken.into_inner());
    to.write_all(line.as_bytes())?;
    to.write_all(b"\n")?;
    to.flush()
}

/// When something falls over here nobody sees it. So the place in our own code is written down, and nothing of what was there at that moment.
fn note_falls(home: &std::path::Path) {
    let path = home.join("fell.txt");
    std::panic::set_hook(Box::new(move |fall| {
        let place = fall.location().map_or(String::new(), |place| format!("{}:{}", place.file(), place.line()));
        let _ = std::fs::OpenOptions::new().create(true).append(true).open(&path).and_then(|mut file| writeln!(file, "{} {place}", keys::time::now()));
    }));
}

fn talk(home: PathBuf) -> io::Result<()> {
    let _alone = match make_home(&home).and_then(|()| be_alone(&home, PATIENCE)) {
        Ok(alone) => alone,
        Err(error) if error.kind() != io::ErrorKind::WouldBlock => return refuse(&home, &error),
        Err(error) => return Err(error),
    };
    note_falls(&home);
    sweep(&home);
    let room = Arc::new(Room::new(Desk::new(Keeper::new(&home), Box::new(Child))));
    let out: Out = Arc::new(Mutex::new(io::stdout()));

    let (hears, tells) = (room.clone(), out.clone());
    let news = room.listen();
    say(&out, &room.news())?;
    spawn(move || {
        while news.recv().is_ok() {
            // Several things at once are one piece of news.
            while news.try_recv().is_ok() {}
            if say(&tells, &hears.news()).is_err() {
                // Nobody is there any more. Whatever they still wanted is done below.
                break;
            }
        }
    });
    let looks = room.clone();
    spawn(move || look_now_and_then(&looks));

    // One only listens. Otherwise nobody would hear of a wish to lock, or of the end of the browser, while something waits for a drive.
    let (pass_on, wishes) = channel();
    spawn(move || {
        let mut from = io::stdin().lock();
        while let Ok(Some(words)) = line(&mut from) {
            let is_done = is_wish_to_lock(&words).then(|| end_unless_done(TO_LOCK));
            if pass_on.send((words, is_done)).is_err() {
                break;
            }
        }
        drop(pass_on);
        stand_still(AFTERWARDS, || false);
        end_now();
    });
    for (words, is_done) in wishes {
        let answer = room.answer(&words);
        // The other side would take it for the end of everything.
        let is_too_long = answer.len() as u64 >= LONGEST;
        // The browser can be gone already. What it wanted before is done all the same.
        let _ = say(&out, &if is_too_long { json!({ "n": number_of(&words), "wrong": "tooLarge" }).to_string() } else { answer });
        if let Some(is_done) = is_done {
            is_done.store(true, Ordering::SeqCst);
        }
    }
    room.lock();
    Ok(())
}

fn number_of(words: &str) -> Value {
    serde_json::from_str::<Value>(words).unwrap_or_default()["n"].take()
}

/// Such a wish is short.
fn is_wish_to_lock(words: &str) -> bool {
    words.len() < 1000 && serde_json::from_str::<Value>(words).is_ok_and(|wish| wish["do"] == "lock")
}

/// With this program everything goes that is open in it.
fn end_unless_done(within: Duration) -> Arc<AtomicBool> {
    let is_done = Arc::new(AtomicBool::new(false));
    let look = is_done.clone();
    spawn(move || {
        stand_still(within, || look.load(Ordering::SeqCst));
        if !look.load(Ordering::SeqCst) {
            end_now();
        }
    });
    is_done
}

/// Until this program has done nothing for so long: then it waits for a drive. What it works on itself, such as a main password that is made to take long, comes
/// to an end.
fn stand_still(patience: Duration, is_done: impl Fn() -> bool) {
    const STEP: Duration = Duration::from_millis(250);
    let (begun, mut still, mut before) = (Instant::now(), Duration::ZERO, worked());
    while still < patience && begun.elapsed() < AT_MOST && !is_done() {
        sleep(STEP);
        let now = worked();
        if now - before < STEP / 10 {
            still += STEP;
        }
        before = now;
    }
}

/// The folder for what this program keeps cannot be written, so it can hold nothing. The first question hears why.
fn refuse(home: &std::path::Path, error: &io::Error) -> io::Result<()> {
    let Some(words) = line(&mut io::stdin().lock())? else { return Ok(()) };
    println!("{}", json!({ "n": number_of(&words), "wrong": "home", "why": format!("{}: {error}", home.display()) }));
    Ok(())
}

/// Whether the file was changed by somebody else, for example by a cloud. When it is time to lock says the browser: it knows when somebody was there last.
fn look_now_and_then(room: &Room) {
    let mut seen: Option<(PathBuf, SystemTime, u64)> = None;
    for turn in 1_u32.. {
        sleep(EVERY);
        let (file, is_waiting) = {
            let desk = room.desk();
            if !desk.keeper.is_open() {
                continue;
            }
            (desk.keeper.settings.file.clone(), desk.keeper.is_waiting())
        };
        let now = file.and_then(|path| std::fs::metadata(&path).ok().and_then(|about| Some((path, about.modified().ok()?, about.len()))));
        // Something that could not be written is tried again until it can, and something damaged is mended when it stays that way. It can also have gone.
        if is_waiting || seen != now {
            seen = now;
            room.look();
        } else if turn % TURNS == 0 {
            // A cloud can have kept a second one beside it.
            room.look_beside();
        }
    }
}

fn forget(home: PathBuf) -> io::Result<()> {
    if !home.exists() {
        return Ok(());
    }
    // Their browser can have only just closed.
    let alone = be_alone(&home, PATIENCE)?;
    std::fs::remove_dir_all(&home)?;
    drop(alone);
    Ok(())
}

fn forget_all() -> io::Result<()> {
    let Some(all) = all_homes(FOLDER) else { return Ok(()) };
    let everybody = std::fs::read_dir(&all).into_iter().flatten().flatten().filter(|one| one.file_name().into_string().is_ok_and(|name| is_word(&name)));
    for one in everybody {
        forget(one.path())?;
    }
    // Whatever somebody else has put there stays.
    let _ = std::fs::remove_dir(all);
    Ok(())
}
