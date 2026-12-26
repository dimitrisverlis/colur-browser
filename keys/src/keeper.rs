//! Holds the file while it is open, locks it again, and writes it so that it is never half there. Whatever goes wrong on the way, the file as
//! it was a moment before still lies in its place, and older ones lie beside it.

use crate::kdbx::{sha256, Composite, Wrong};
use crate::merge::merge;
use crate::time;
use crate::vault::Vault;
use serde::{Deserialize, Serialize};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Why something could not be done. Each of these has words of its own in the browser.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Trouble {
    Locked,
    /// There is no file yet, or it does not lie where it was.
    NoFile,
    /// One lies there already.
    Exists,
    Password,
    /// The same file has another password now, for example from another computer.
    OtherPassword,
    Damaged(String),
    /// Windows does not let us read or write there.
    Disk(String),
    /// Nothing has this number.
    Unknown,
}

impl From<io::Error> for Trouble {
    fn from(error: io::Error) -> Self {
        match error.kind() {
            io::ErrorKind::NotFound => Trouble::NoFile,
            io::ErrorKind::AlreadyExists => Trouble::Exists,
            _ => Trouble::Disk(error.to_string()),
        }
    }
}

impl From<Wrong> for Trouble {
    fn from(wrong: Wrong) -> Self {
        match wrong {
            Wrong::Key => Trouble::Password,
            other => Trouble::Damaged(other.to_string()),
        }
    }
}

pub type Result<T> = std::result::Result<T, Trouble>;

/// What has to be known before the file is open. Nothing here is secret, and nothing here makes anything less safe when another program
/// changes it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub file: Option<PathBuf>,
    /// After how many minutes without a key or the mouse it locks. With 0 only when Windows locks.
    pub lock_after: u32,
    /// In which language the picture beside the clock speaks.
    pub language: String,
    /// What this person is called in the browser, when several use it, and the folder with their things: whoever presses on that picture gets
    /// their own window.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<PathBuf>,
    /// The key of the file, locked with what only Windows Hello can say (windows/hello.rs).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hello: Option<Hello>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Hello {
    pub question: String,
    pub locked: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { file: None, lock_after: 15, language: "en".into(), name: String::new(), profile: None, hello: None }
    }
}

struct Open {
    vault: Vault,
    key: Composite,
    /// The sum of the file as it was read or written last.
    seen: [u8; 32],
}

pub struct Keeper {
    home: PathBuf,
    pub settings: Settings,
    open: Option<Open>,
}

const SETTINGS: &str = "settings.json";
const COPIES: &str = "copies";
/// So many of the last ones stay, and one for each of so many days.
const LAST: usize = 10;
const DAYS: i64 = 30;
const DAY: i64 = 86_400;

/// A program for a cloud can hold the file for a moment.
fn patiently<T>(mut work: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    for wait in [20, 80, 200, 500, 1000, 1500] {
        match work() {
            Err(error) if matches!(error.kind(), io::ErrorKind::PermissionDenied | io::ErrorKind::ResourceBusy) || error.raw_os_error() == Some(32) => {
                std::thread::sleep(Duration::from_millis(wait))
            }
            other => return other,
        }
    }
    work()
}

/// First beside it, and then with one step into its place.
fn put(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".new");
    let beside = path.with_file_name(name);
    let write = || {
        let mut file = std::fs::File::create(&beside)?;
        file.write_all(bytes)?;
        // The step after this one must not come first when the light goes out.
        file.sync_all()
    };
    patiently(write).and_then(|()| patiently(|| std::fs::rename(&beside, path))).inspect_err(|_| drop(std::fs::remove_file(&beside)))
}

impl Keeper {
    /// `home` is the folder for the settings and the older files.
    pub fn new(home: &Path) -> Keeper {
        let settings = std::fs::read(home.join(SETTINGS)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        Keeper { home: home.into(), settings, open: None }
    }

    pub fn keep_settings(&self) -> Result<()> {
        std::fs::create_dir_all(&self.home)?;
        Ok(put(&self.home.join(SETTINGS), &serde_json::to_vec_pretty(&self.settings).expect("it is only words"))?)
    }

    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    pub fn has_file(&self) -> bool {
        self.settings.file.as_ref().is_some_and(|path| path.exists())
    }

    pub fn vault(&self) -> Result<&Vault> {
        self.open.as_ref().map(|open| &open.vault).ok_or(Trouble::Locked)
    }

    pub fn key(&self) -> Result<&Composite> {
        self.open.as_ref().map(|open| &open.key).ok_or(Trouble::Locked)
    }

    fn path(&self) -> Result<PathBuf> {
        self.settings.file.clone().ok_or(Trouble::NoFile)
    }

    /// Makes a file with nothing in it, which is open from then on.
    pub fn create(&mut self, path: &Path, password: &str, name: &str) -> Result<()> {
        if path.exists() {
            return Err(Trouble::Exists);
        }
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        let (vault, key) = (Vault::new(name), Composite::from_password(password));
        let bytes = vault.file.write(&key)?;
        put(path, &bytes)?;
        self.settings = Settings { file: Some(path.into()), hello: None, ..self.settings.clone() };
        self.keep_settings()?;
        self.open = Some(Open { vault, key, seen: sha256(&[&bytes]) });
        Ok(())
    }

    /// From now on this file is the one, if the password opens it.
    pub fn take(&mut self, path: &Path, key: Composite) -> Result<()> {
        let bytes = patiently(|| std::fs::read(path))?;
        let vault = Vault::open(&bytes, &key)?;
        if self.settings.file.as_deref() != Some(path) {
            self.settings = Settings { file: Some(path.into()), hello: None, ..self.settings.clone() };
            self.keep_settings()?;
        }
        self.open = Some(Open { vault, key, seen: sha256(&[&bytes]) });
        Ok(())
    }

    pub fn unlock(&mut self, key: Composite) -> Result<()> {
        self.take(&self.path()?, key)
    }

    pub fn lock(&mut self) {
        self.open = None;
    }

    /// Changes something and writes it down. When it cannot be written it is as if nothing had happened.
    pub fn change<T>(&mut self, work: impl FnOnce(&mut Vault) -> T) -> Result<T> {
        let path = self.path()?;
        let mut open = self.open.take().ok_or(Trouble::Locked)?;
        let before = open.vault.clone();
        let result = work(&mut open.vault);
        let kept = self.keep(&path, &mut open);
        if kept.is_err() {
            open.vault = before;
        }
        self.open = Some(open);
        kept.map(|()| result)
    }

    /// Whether somebody else has changed the file since then. What is new in it comes in.
    pub fn look(&mut self) -> Result<bool> {
        let path = self.path()?;
        let Some(mut open) = self.open.take() else { return Ok(false) };
        let result = self.take_in(&path, &mut open);
        // Whatever only we have goes back into it.
        let result = result.and_then(|(is_new, is_more)| if is_more { self.keep(&path, &mut open).map(|()| is_new) } else { Ok(is_new) });
        self.open = Some(open);
        result
    }

    /// Gives back whether something came in, and whether we have more than what lies there.
    fn take_in(&self, path: &Path, open: &mut Open) -> Result<(bool, bool)> {
        let bytes = match patiently(|| std::fs::read(path)) {
            Ok(bytes) => bytes,
            // Somebody has taken it away. What we have still goes back there with the next change.
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok((false, false)),
            Err(error) => return Err(error.into()),
        };
        let seen = sha256(&[&bytes]);
        if seen == open.seen {
            return Ok((false, false));
        }
        let theirs = Vault::open(&bytes, &open.key).map_err(|wrong| if wrong == Wrong::Key { Trouble::OtherPassword } else { wrong.into() })?;
        let (ours, known) = (open.vault.items(), theirs.items());
        let mut there = theirs.clone();
        merge(&mut there.file, &open.vault.file);
        merge(&mut open.vault.file, &theirs.file);
        open.seen = seen;
        Ok((open.vault.items() != ours, there.items() != known))
    }

    fn keep(&self, path: &Path, open: &mut Open) -> Result<()> {
        self.take_in(path, open)?;
        open.vault.tidy();
        let bytes = open.vault.file.write(&open.key)?;
        self.lay_aside(path)?;
        put(path, &bytes)?;
        open.seen = sha256(&[&bytes]);
        Ok(())
    }

    pub fn copies(&self) -> Vec<(i64, PathBuf)> {
        let mut all: Vec<_> = std::fs::read_dir(self.home.join(COPIES))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| Some((entry.path().file_stem()?.to_str()?.parse().ok()?, entry.path())))
            .collect();
        all.sort();
        all
    }

    /// The file as it is now goes to the older ones, before a new one takes its place.
    fn lay_aside(&self, path: &Path) -> Result<()> {
        if !path.exists() {
            return Ok(());
        }
        let folder = self.home.join(COPIES);
        std::fs::create_dir_all(&folder)?;
        let mut when = time::now();
        while folder.join(format!("{when}.kdbx")).exists() {
            when += 1;
        }
        patiently(|| std::fs::copy(path, folder.join(format!("{when}.kdbx"))))?;
        let all = self.copies();
        let first = when / DAY - DAYS;
        for (at, (time, copy)) in all.iter().enumerate() {
            let is_last_of_day = all.get(at + 1).is_none_or(|(next, _)| next / DAY != time / DAY);
            if at + LAST < all.len() && !(is_last_of_day && time / DAY > first) {
                std::fs::remove_file(copy)?;
            }
        }
        Ok(())
    }

    /// Another password. The old one has to be right, although the file is open: somebody else could be sitting there.
    pub fn change_password(&mut self, old: &str, new: &str) -> Result<()> {
        let path = self.path()?;
        let mut open = self.open.take().ok_or(Trouble::Locked)?;
        let result = if open.key.is(&Composite::from_password(old)) {
            self.take_in(&path, &mut open).and_then(|_| {
                let before = std::mem::replace(&mut open.key, Composite::from_password(new));
                open.vault.file.tree.child_mut("Meta").set("MasterKeyChanged", &time::to_file(time::now()));
                // The one that lies there still has the old password, and nothing in it is new.
                open.vault.tidy();
                let kept = open.vault.file.write(&open.key).map_err(Trouble::from).and_then(|bytes| {
                    self.lay_aside(&path)?;
                    put(&path, &bytes)?;
                    Ok(sha256(&[&bytes]))
                });
                match kept {
                    Ok(seen) => open.seen = seen,
                    Err(_) => open.key = before,
                }
                kept.map(drop)
            })
        } else {
            Err(Trouble::Password)
        };
        self.open = Some(open);
        if result.is_ok() {
            self.settings.hello = None;
            self.keep_settings()?;
        }
        result
    }
}
