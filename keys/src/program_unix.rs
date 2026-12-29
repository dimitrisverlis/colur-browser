//! On a Mac and on Linux. `--talk` holds the file of a `--person` and carries lines between it and whoever has started it, which is the browser
//! (vault.sys.mjs). There is no other way to it: no name under which another program could find it, and nothing that stays when the browser has gone.
//! Then everything is locked. A test names a folder instead of a person, with `--home`.
//!
//! `--forget` takes away what this program itself has kept for a person who was deleted, or for `--everybody`. The file with the passwords stays where
//! somebody has put it.

use keys::desk::Desk;
use keys::keeper::Keeper;
use keys::room::Room;
use keys::unix::{all_homes, be_alone, hide, make_home, Child};
use std::io::{self, BufRead, Read, Write};
use std::path::PathBuf;
use std::process::exit;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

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
/// How long it waits for the one of a browser that has only just closed.
const PATIENCE: Duration = Duration::from_secs(10);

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
    make_home(&home)?;
    note_falls(&home);
    let _alone = be_alone(&home, PATIENCE)?;
    let room = Arc::new(Room::new(Desk::new(Keeper::new(&home), Box::new(Child))));
    let out: Out = Arc::new(Mutex::new(io::stdout()));

    let (hears, tells) = (room.clone(), out.clone());
    let news = room.listen();
    say(&out, &room.news())?;
    std::thread::spawn(move || {
        while news.recv().is_ok() {
            // Several things at once are one piece of news.
            while news.try_recv().is_ok() {}
            if say(&tells, &hears.news()).is_err() {
                // Nobody is there any more.
                exit(1);
            }
        }
    });
    let looks = room.clone();
    std::thread::spawn(move || look_now_and_then(&looks));

    let mut from = io::stdin().lock();
    while let Some(words) = line(&mut from)? {
        let answer = room.answer(&words);
        // The other side would take it for the end of everything.
        let is_too_long = answer.len() as u64 >= LONGEST;
        let ask = || serde_json::from_str::<serde_json::Value>(&words).unwrap_or_default();
        say(&out, &if is_too_long { serde_json::json!({ "n": ask()["n"], "wrong": "tooLarge" }).to_string() } else { answer })?;
    }
    // The browser has gone. Whatever it has asked for is done by now.
    room.lock();
    Ok(())
}

/// Whether the file was changed by somebody else, for example by a cloud. When it is time to lock says the browser: it knows when somebody was there last.
fn look_now_and_then(room: &Room) {
    let mut seen: Option<(PathBuf, SystemTime, u64)> = None;
    loop {
        std::thread::sleep(EVERY);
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
