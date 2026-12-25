/* The letter box between this browser and an extension of ours in another one on the same computer (bridge.sys.mjs says what for). That
 * browser starts this program for each letter, with one question on its way in and one answer on its way out, and then it ends. So it
 * works while our browser is closed too, and is never in the way of a new version.
 *
 * Each person here has a box: a folder in which their browser has put `box.json`. In it lie the last letter from the extension
 * (`in.json`) and the last one to it (`out.json`). Each letter from there says how everything stands, so a newer one takes the place of the
 * one before. `owner.json` says which extension the box belongs to: the last one to begin. Of `seen` only its time counts.
 *
 * Only an extension with our number may ask (allowed_origins in the description that bridge.sys.mjs writes). Nothing is believed all the
 * same: names are plain, letters have a size, and nothing is written anywhere else. */

use serde_json::{json, Value};
use std::fs;
use std::io::{self, Error, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

/// Somebody can have very many favourites.
const LARGEST: u32 = 48 * 1024 * 1024;
/// The other browser takes no answer of more than a megabyte.
const LARGEST_ANSWER: u64 = 1024 * 1024 - 4096;
const VERSION: u32 = 1;

fn wrong(what: &str) -> Error {
    Error::new(ErrorKind::InvalidData, what)
}

fn read() -> io::Result<Value> {
    let mut size = [0u8; 4];
    let mut input = io::stdin().lock();
    input.read_exact(&mut size)?;
    let size = u32::from_ne_bytes(size);
    if size == 0 || size > LARGEST {
        return Err(wrong("size"));
    }
    let mut bytes = vec![0u8; size as usize];
    input.read_exact(&mut bytes)?;
    serde_json::from_slice(&bytes).map_err(|_| wrong("words"))
}

fn answer(what: &Value) -> io::Result<()> {
    let bytes = what.to_string().into_bytes();
    let mut output = io::stdout().lock();
    output.write_all(&(bytes.len() as u32).to_ne_bytes())?;
    output.write_all(&bytes)?;
    output.flush()
}

/// Where all boxes stand. Only a test gives another place.
fn boxes() -> io::Result<PathBuf> {
    let mut words = std::env::args_os().skip(1);
    while let Some(word) = words.next() {
        if word == "--boxes" {
            return words.next().map(PathBuf::from).ok_or_else(|| wrong("place"));
        }
    }
    let mut place = dirs::config_dir().ok_or_else(|| wrong("place"))?;
    place.push("{{dataFolder}}");
    place.push("Bridge");
    Ok(place)
}

fn is_plain(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.chars().all(|one| one.is_ascii_alphanumeric() || one == '-' || one == '_')
}

fn read_json(file: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(file).ok()?).ok()
}

/// Whoever reads it meanwhile never sees half of it.
fn write_json(file: &Path, what: &Value) -> io::Result<()> {
    let fresh = file.with_extension("new");
    fs::write(&fresh, what.to_string())?;
    fs::rename(&fresh, file)
}

fn remove(file: &Path) {
    let _ = fs::remove_file(file);
}

/// Everybody who has a box here: what it is called, for whom it is, and whether an extension has it already.
fn look(place: &Path) -> Value {
    let mut all: Vec<Value> = Vec::new();
    if let Ok(entries) = fs::read_dir(place) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_plain(&name) {
                continue;
            }
            let folder = entry.path();
            if let Some(about) = read_json(&folder.join("box.json")) {
                all.push(json!({ "box": name, "name": about["name"], "isTaken": folder.join("owner.json").is_file() }));
            }
        }
    }
    json!({ "version": VERSION, "boxes": all })
}

/// The box in the question, if there still is one, and whether it belongs to whoever asks.
fn box_of(place: &Path, question: &Value) -> io::Result<Option<(PathBuf, bool)>> {
    let name = question["box"].as_str().filter(|name| is_plain(name)).ok_or_else(|| wrong("box"))?;
    let start = question["start"].as_str().filter(|start| is_plain(start)).ok_or_else(|| wrong("start"))?;
    let folder = place.join(name);
    if !folder.join("box.json").is_file() {
        return Ok(None);
    }
    let is_own = read_json(&folder.join("owner.json")).map_or(false, |owner| owner["start"] == start);
    Ok(Some((folder, is_own)))
}

fn gone() -> Value {
    json!({ "version": VERSION, "isGone": true })
}

/// From now on the box belongs to this one. What lies in it was not for them.
fn begin(place: &Path, question: &Value) -> io::Result<Value> {
    let Some((folder, _)) = box_of(place, question)? else { return Ok(gone()) };
    remove(&folder.join("in.json"));
    remove(&folder.join("out.json"));
    write_json(&folder.join("owner.json"), &json!({ "start": question["start"] }))?;
    Ok(json!({ "version": VERSION }))
}

fn end(place: &Path, question: &Value) -> io::Result<Value> {
    if let Some((folder, true)) = box_of(place, question)? {
        for name in ["owner.json", "in.json", "out.json", "seen"] {
            remove(&folder.join(name));
        }
    }
    Ok(gone())
}

/// Takes a letter, if there is one, and gives back the one that lies there for the extension.
fn exchange(place: &Path, question: &Value) -> io::Result<Value> {
    let Some((folder, true)) = box_of(place, question)? else { return Ok(gone()) };
    if question["letter"].is_object() {
        write_json(&folder.join("in.json"), &question["letter"])?;
    }
    // Windows leaves the time as it is when nothing is written.
    fs::write(folder.join("seen"), "1")?;
    let file = folder.join("out.json");
    let fits = fs::metadata(&file).map_or(false, |about| about.len() <= LARGEST_ANSWER);
    let letter = if fits { read_json(&file) } else { None };
    let about = read_json(&folder.join("box.json")).unwrap_or(Value::Null);
    Ok(json!({ "version": VERSION, "letter": letter, "isJoined": about["isJoined"] == true, "wants": about["wants"] }))
}

fn main() {
    let done = read().and_then(|question| {
        let place = boxes()?;
        match question["do"].as_str() {
            Some("look") => Ok(look(&place)),
            Some("begin") => begin(&place, &question),
            Some("exchange") => exchange(&place, &question),
            Some("end") => end(&place, &question),
            _ => Err(wrong("question")),
        }
    });
    let words = done.unwrap_or_else(|error| json!({ "version": VERSION, "error": error.to_string() }));
    if answer(&words).is_err() {
        std::process::exit(1);
    }
}
