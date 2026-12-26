//! Keeps the passwords of whoever wants that, beside the browser and also when it is closed. `--stay` is the one that holds the file. `--talk`
//! carries lines between it and whoever has started that, which is the browser (vault.sys.mjs). `--end` closes it, for a new version.
#![windows_subsystem = "windows"]

use keys::desk::Desk;
use keys::keeper::Keeper;
use keys::room::Room;
use keys::windows::{guard, machine, pipe, tray};
use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::exit;
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// From brand.json (scripts/keys.mjs).
const NAME: &str = match option_env!("KEYS_NAME") {
    Some(name) => name,
    None => "Keys",
};
const FOLDER: &str = match option_env!("KEYS_FOLDER") {
    Some(name) => name,
    None => "Keys",
};
/// No line is longer than that. A file beside a password has to fit into one.
const LONGEST: u64 = 64 << 20;

struct Way {
    home: PathBuf,
    /// The one of the person, and not one of a test.
    is_usual: bool,
    /// Only the browser may ask. A test asks for itself, except in the one about this.
    is_strict: bool,
}

impl Way {
    fn read(words: &[String]) -> Way {
        let given = words.iter().position(|word| word == "--home").and_then(|at| words.get(at + 1)).map(PathBuf::from);
        let is_usual = given.is_none();
        let usual = || PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join(FOLDER).join("Keys");
        Way { home: given.unwrap_or_else(usual), is_usual, is_strict: is_usual || words.iter().any(|word| word == "--strict") }
    }

    fn pipe(&self) -> String {
        guard::name_of_pipe(&self.home)
    }

    fn words(&self, what: &str) -> Vec<std::ffi::OsString> {
        let mut all = vec![what.into()];
        if !self.is_usual {
            all.extend(["--home".into(), self.home.clone().into_os_string()]);
        }
        if self.is_strict {
            all.push("--strict".into());
        }
        all
    }
}

fn main() {
    guard::hide();
    let words: Vec<String> = std::env::args().skip(1).collect();
    let way = Way::read(&words);
    let has = |word: &str| words.iter().any(|one| one == word);
    let result = if has("--talk") {
        talk(&way)
    } else if has("--end") {
        close(&way)
    } else {
        stay(&way)
    };
    if let Err(error) = &result {
        eprintln!("{error}");
    }
    exit(i32::from(result.is_err()));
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
    let desk = Desk::new(Keeper::new(&way.home), Box::new(machine::Windows { name: format!("{NAME} keys") }));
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
    Ok(tray::run(room, NAME, way.is_usual)?)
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

fn serve(pipe: File, room: &Room, is_strict: bool) -> io::Result<()> {
    let who = pipe::who_asks(&pipe);
    let is_ours =
        who.and_then(guard::program_of).is_some_and(|path| std::env::current_exe().is_ok_and(|own| own.as_os_str().eq_ignore_ascii_case(path.as_os_str())));
    let mut to = pipe.try_clone()?;
    let mut from = BufReader::new(pipe);
    while let Some(words) = line(&mut from)? {
        let what = serde_json::from_str::<serde_json::Value>(&words).ok().and_then(|ask| ask.get("do")?.as_str().map(String::from)).unwrap_or_default();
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
            _ => say(&mut to, &room.answer(&words))?,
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
    let is_own = pipe::who_answers(&pipe)
        .and_then(guard::program_of)
        .is_some_and(|path| std::env::current_exe().is_ok_and(|own| own.as_os_str().eq_ignore_ascii_case(path.as_os_str())));
    if is_own {
        Ok(pipe)
    } else {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}

/// Starts the one that stays, unless it is there.
fn reach_or_start(way: &Way) -> io::Result<File> {
    let name = way.pipe();
    let first = reach(&name);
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

fn talk(way: &Way) -> io::Result<()> {
    let out = Arc::new(Mutex::new(io::stdout()));
    let mut ask = reach_or_start(way)?;
    let mut hear = reach(&way.pipe())?;
    say(&mut hear, "{\"do\":\"listen\"}")?;
    let news = out.clone();
    std::thread::spawn(move || {
        let mut from = BufReader::new(hear);
        while let Ok(Some(words)) = line(&mut from) {
            if say(&mut *news.lock().unwrap(), words.trim_end()).is_err() {
                break;
            }
        }
        // Without the other one there is nothing more to say here.
        exit(1);
    });
    let mut answers = BufReader::new(ask.try_clone()?);
    let mut from = io::stdin().lock();
    while let Some(words) = line(&mut from)? {
        say(&mut ask, words.trim_end())?;
        let Some(answer) = line(&mut answers)? else { return Err(io::ErrorKind::BrokenPipe.into()) };
        say(&mut *out.lock().unwrap(), answer.trim_end())?;
    }
    Ok(())
}

/// Without one that stays there is nothing to end.
fn close(way: &Way) -> io::Result<()> {
    let Ok(mut pipe) = reach(&way.pipe()) else { return Ok(()) };
    say(&mut pipe, "{\"do\":\"end\"}")?;
    let _ = pipe.read(&mut [0; 64]);
    Ok(())
}
