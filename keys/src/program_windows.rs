//! Keeps the passwords of whoever wants that, beside the browser and also when it is closed. `--stay` is the one that holds the file. `--talk`
//! carries lines between it and whoever has started that, which is the browser (vault.sys.mjs). `--end` closes it, or all of them when it does
//! not say which one: for a new version, and before the browser is removed (setup/work.cpp).
//!
//! Several people can use the same browser (people.sys.mjs). Each has a file, a lock and a picture beside the clock of their own, so there is one
//! of these for each `--person`. A test names a folder instead, with `--home`.
//!
//! `--forget` takes away what this program itself has kept for a person who was deleted, or for `--everybody` when the browser is removed with
//! all that belongs to it. The file with the passwords stays where somebody has put it.

use keys::desk::{Desk, Machine};
use keys::keeper::Keeper;
use keys::room::Room;
use keys::windows::front::Seen;
use keys::windows::{agent, beside, guard, machine, panel, pick, pipe, tray};
use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::exit;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use windows::Win32::Foundation::RECT;

/// From brand.json (scripts/keys.mjs).
const NAME: &str = match option_env!("KEYS_NAME") {
    Some(name) => name,
    None => "Keys",
};
const FOLDER: &str = match option_env!("KEYS_FOLDER") {
    Some(name) => name,
    None => "Keys",
};
/// No line is longer than that. Everything that a locked file can hold in words fits into one (kdbx::most), and so does a file beside a thing
/// (desk.rs), in the letters that JSON needs for them.
const LONGEST: u64 = 192 << 20;

struct Way {
    home: PathBuf,
    /// The word by which the browser knows this person. A test has none.
    person: Option<String>,
    /// Only the browser may ask. A test asks for itself, except in the one about this.
    is_strict: bool,
}

/// It becomes the name of a folder.
fn is_word(person: &str) -> bool {
    (8..=64).contains(&person.len()) && person.bytes().all(|letter| letter.is_ascii_digit() || letter.is_ascii_lowercase())
}

impl Way {
    /// Nothing when nobody has said whose it is.
    fn read(words: &[String]) -> Option<Way> {
        let after = |name: &str| words.iter().position(|word| word == name).and_then(|at| words.get(at + 1)).cloned();
        if let Some(home) = after("--home").map(PathBuf::from) {
            // Without the browser anybody could ask such a one. So it may never be for the folder of a person.
            let is_of_person = all_homes().is_some_and(|all| guard::is_within(&home, &all));
            return (!is_of_person).then(|| Way { home, person: None, is_strict: words.iter().any(|word| word == "--strict") });
        }
        let person = after("--person").filter(|person| is_word(person))?;
        Some(Way { home: all_homes()?.join(&person), person: Some(person), is_strict: true })
    }

    fn pipe(&self) -> String {
        guard::name_of_pipe(&self.home, self.person.is_some())
    }

    fn words(&self, what: &str) -> Vec<std::ffi::OsString> {
        let mut all = vec![what.into()];
        match &self.person {
            Some(person) => all.extend(["--person".into(), person.into()]),
            None => all.extend(["--home".into(), self.home.clone().into_os_string()]),
        }
        if self.is_strict {
            all.push("--strict".into());
        }
        all
    }
}

/// The folder in which each person has one of their own.
fn all_homes() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join(FOLDER).join("Keys"))
}

pub fn main() {
    guard::hide();
    let words: Vec<String> = std::env::args().skip(1).collect();
    let has = |word: &str| words.iter().any(|one| one == word);
    let result = match Way::read(&words) {
        Some(Way { person: Some(person), .. }) if has("--forget") => forget(&person),
        None if has("--forget") && has("--everybody") => forget_all(),
        None if has("--leave") => leave(),
        Some(way) if has("--end") => close(&way.pipe()),
        Some(way) if has("--talk") => talk(&way),
        Some(way) if has("--stay") => stay(&way),
        None if has("--end") => {
            pipe::all().iter().for_each(|name| drop(close(name)));
            Ok(())
        }
        // Somebody has only pressed on it. The browser starts it when it is needed.
        _ => Ok(()),
    };
    if let Err(error) = &result {
        eprintln!("{error}");
    }
    exit(i32::from(result.is_err()));
}

/// Each person has a key of their own there.
fn windows_of(person: &str) -> machine::Windows {
    machine::Windows { name: format!("{NAME} keys {person}") }
}

/* ---- The one that stays */

/// When something falls over here nobody sees it. So the place in our own code is written down, and nothing of what was there at that moment.
fn note_falls(way: &Way) {
    let path = way.home.join("fell.txt");
    std::panic::set_hook(Box::new(move |fall| {
        let place = fall.location().map_or(String::new(), |place| format!("{}:{}", place.file(), place.line()));
        let _ = std::fs::OpenOptions::new().create(true).append(true).open(&path).and_then(|mut file| writeln!(file, "{} {place}", keys::time::now()));
    }));
}

fn stay(way: &Way) -> io::Result<()> {
    note_falls(way);
    // Anybody can start it with a folder that leads to the file of this person. So it says that this is only a test.
    panel::IS_TEST.store(way.person.is_none(), Ordering::Relaxed);
    let home = if way.person.is_some() { std::env::var_os("USERPROFILE").map(PathBuf::from) } else { Some(way.home.clone()) };
    let _ = home.map(|home| agent::HOME.set(home));
    // A test neither brings the question of Windows Hello onto the screen of whoever sits there nor puts something on their clipboard.
    let machine: Box<dyn Machine> = match &way.person {
        Some(person) => Box::new(windows_of(person)),
        None => Box::new(machine::ForTests),
    };
    let desk = Desk::new(Keeper::new(&way.home), machine);
    let room = Arc::new(Room::new(desk));
    let (name, is_strict) = (way.pipe(), way.is_strict);
    let others = room.clone();
    std::thread::spawn(move || {
        let mut is_first = true;
        loop {
            match pipe::wait(&name, is_first) {
                Ok(pipe) => {
                    is_first = false;
                    let room = others.clone();
                    std::thread::spawn(move || serve(pipe, &room, is_strict));
                }
                // Another one stays here already.
                Err(_) if is_first => exit(0),
                Err(_) => std::thread::sleep(Duration::from_millis(200)),
            }
        }
    });
    // The name that ssh of Windows knows, except in a test.
    let ssh = if way.person.is_some() { agent::USUAL.to_string() } else { way.pipe().replace("keys-try.", "keys-try-ssh.") };
    let is_test_of = |what: &str| way.person.is_none() && std::env::args().any(|word| word == what);
    if is_test_of("--pageant") {
        agent::listen_like_pageant(&room);
    }
    if is_test_of("--beside") {
        beside::follow(&room, true);
    }
    Ok(tray::run(room, NAME, way.person.as_deref(), &ssh, is_test_of("--keys"))?)
}

/// One line, or nothing when the other side has gone.
fn line(from: &mut impl BufRead) -> io::Result<Option<String>> {
    let mut line = String::new();
    let length = from.take(LONGEST).read_line(&mut line)?;
    match length {
        0 => Ok(None),
        _ if length as u64 == LONGEST => Err(io::ErrorKind::InvalidData.into()),
        _ => Ok(Some(line)),
    }
}

fn say(to: &mut impl Write, line: &str) -> io::Result<()> {
    to.write_all(line.as_bytes())?;
    to.write_all(b"\n")?;
    to.flush()
}

fn serve(pipe: File, room: &Arc<Room>, is_strict: bool) -> io::Result<()> {
    let who = pipe::who_asks(&pipe);
    let is_ours = who.is_some_and(guard::is_own);
    let mut to = pipe.try_clone()?;
    let mut from = BufReader::new(pipe);
    while let Some(words) = line(&mut from)? {
        let ask = serde_json::from_str::<serde_json::Value>(&words).unwrap_or_default();
        let what = ask.get("do").and_then(|what| what.as_str()).unwrap_or_default().to_string();
        match what.as_str() {
            // For a new version, or when all of it is removed.
            "end" if is_ours => {
                room.lock();
                machine::forget();
                let _ = say(&mut to, "{\"is\":true}");
                exit(0);
            }
            _ if is_strict && !who.is_some_and(guard::is_from_browser) => return Err(io::ErrorKind::PermissionDenied.into()),
            "listen" => return listen(&mut to, room),
            // What stands beside a field of another program, at a place that a test names.
            "beside" if !is_strict => {
                let (rows, at): (Vec<[String; 2]>, [i32; 4]) = serde_json::from_value(ask["is"].clone()).unwrap_or_default();
                let rows = rows.into_iter().map(|[title, note]| beside::Row { title, note }).collect();
                let field = RECT { left: at[0], top: at[1], right: at[2], bottom: at[3] };
                let taken = beside::try_it(rows, "Another password…", field, Duration::from_secs(30));
                say(&mut to, &serde_json::json!({ "n": ask["n"], "is": taken }).to_string())?;
            }
            // The window for other programs, as if somebody had pressed the keys for it.
            "pick" => {
                let room = room.clone();
                // A test on the screen that somebody looks at means the program in front, as the keys do (tests/keys-typing.test.mjs).
                let front = if ask["front"] == true && !is_strict { Seen::now().map(Seen::look) } else { None };
                std::thread::spawn(move || pick::pick(&room, front));
                say(&mut to, &format!("{{\"n\":{},\"is\":true}}", ask.get("n").unwrap_or(&serde_json::Value::Null)))?;
            }
            _ => {
                let answer = room.answer(&words);
                // The other side would take it for the end of everything.
                let is_too_long = answer.len() as u64 >= LONGEST;
                say(&mut to, &if is_too_long { serde_json::json!({ "n": ask["n"], "wrong": "tooLarge" }).to_string() } else { answer })?;
            }
        }
    }
    Ok(())
}

fn listen(to: &mut File, room: &Room) -> io::Result<()> {
    let news = room.listen();
    say(to, &room.news())?;
    loop {
        match news.recv_timeout(Duration::from_secs(20)) {
            // Several things at once are one piece of news.
            Ok(()) => {
                while news.try_recv().is_ok() {}
                say(to, &room.news())?;
            }
            Err(_) if pipe::is_open(to) => {}
            Err(_) => return Ok(()),
        }
    }
}

/* ---- The ones that ask it */

/// Whoever answers has to be this very program.
fn reach(name: &str) -> io::Result<File> {
    let pipe = pipe::reach(name)?;
    if pipe::who_answers(&pipe).is_some_and(guard::is_own) {
        Ok(pipe)
    } else {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}

/// A new version has taken the place of this program while an older one was still running. Windows lets it run on under another name in the same
/// folder, and there it would answer until the computer starts anew.
fn end_older(name: &str) {
    let Ok(mut pipe) = pipe::reach(name) else { return };
    let Some(process) = pipe::who_answers(&pipe).filter(|&process| guard::is_older(process)) else { return };
    let _ = say(&mut pipe, "{\"do\":\"end\"}");
    drop(pipe);
    guard::end(process, Duration::from_secs(3));
}

/// Starts the one that stays, unless it is there.
fn reach_or_start(way: &Way) -> io::Result<File> {
    let name = way.pipe();
    let mut first = reach(&name);
    if first.as_ref().is_err_and(|error| error.kind() == io::ErrorKind::PermissionDenied) {
        end_older(&name);
        first = reach(&name);
    }
    if first.as_ref().err().is_none_or(|error| error.kind() != io::ErrorKind::NotFound) {
        return first;
    }
    guard::start_alone(&way.words("--stay"))?;
    for _ in 0..100 {
        std::thread::sleep(Duration::from_millis(50));
        if let Ok(pipe) = reach(&name) {
            return Ok(pipe);
        }
    }
    reach(&name)
}

/// For a test that has one on a desktop of its own. Another one would open its windows on the desktop that somebody looks at.
fn wait_for(way: &Way) -> io::Result<File> {
    let name = way.pipe();
    for _ in 0..1200 {
        if let Ok(pipe) = reach(&name) {
            return Ok(pipe);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    reach(&name)
}

fn talk(way: &Way) -> io::Result<()> {
    let out = Arc::new(Mutex::new(io::stdout()));
    let is_patient = way.person.is_none() && std::env::args().any(|word| word == "--wait");
    let mut ask = if is_patient { wait_for(way)? } else { reach_or_start(way)? };
    let mut hear = reach(&way.pipe())?;
    say(&mut hear, "{\"do\":\"listen\"}")?;
    let news = out.clone();
    std::thread::spawn(move || {
        let mut from = BufReader::new(hear);
        while let Ok(Some(words)) = line(&mut from) {
            // The browser can be gone already while the last of what it wanted is still on its way (below).
            let _ = say(&mut *news.lock().unwrap(), words.trim_end());
        }
        // Without the other one there is nothing more to say here.
        exit(1);
    });
    let mut answers = BufReader::new(ask.try_clone()?);
    let mut from = io::stdin().lock();
    while let Some(words) = line(&mut from)? {
        say(&mut ask, words.trim_end())?;
        let Some(answer) = line(&mut answers)? else { return Err(io::ErrorKind::BrokenPipe.into()) };
        // Whoever closes the browser right after a change finds it there the next time.
        let _ = say(&mut *out.lock().unwrap(), answer.trim_end());
    }
    Ok(())
}

fn forget(person: &str) -> io::Result<()> {
    let Some(way) = Way::read(&["--person".into(), person.into()]) else { return Ok(()) };
    close(&way.pipe())?;
    tray::begin_with_windows(NAME, person, false);
    let was_with_hello = Keeper::new(&way.home).settings.hello.is_some();
    if was_with_hello {
        windows_of(person).forget_hello();
    }
    match std::fs::remove_dir_all(&way.home) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Everybody who has something here.
fn everybody() -> Vec<String> {
    let all = all_homes().and_then(|all| std::fs::read_dir(all).ok()).into_iter().flatten().flatten();
    all.filter_map(|one| one.file_name().into_string().ok()).filter(|name| is_word(name)).collect()
}

fn forget_all() -> io::Result<()> {
    everybody().iter().try_for_each(|person| forget(person))?;
    // Whatever somebody else has put there stays.
    let _ = all_homes().map(std::fs::remove_dir);
    Ok(())
}

/// The browser goes, and what people have here stays. Without this Windows would look for this program each time that it begins.
fn leave() -> io::Result<()> {
    pipe::all().iter().for_each(|name| drop(close(name)));
    everybody().iter().for_each(|person| tray::begin_with_windows(NAME, person, false));
    Ok(())
}

/// Without one that stays there is nothing to end. Gives it a moment, so that its file can be taken away afterwards.
fn close(name: &str) -> io::Result<()> {
    let Ok(mut pipe) = reach(name) else { return Ok(()) };
    let process = pipe::who_answers(&pipe);
    say(&mut pipe, "{\"do\":\"end\"}")?;
    let _ = pipe.read(&mut [0; 64]);
    if let Some(process) = process {
        guard::end(process, Duration::from_secs(3));
    }
    Ok(())
}
