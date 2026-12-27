//! Holds the file while it is open, locks it again, and writes it so that it is never half there. Whatever goes wrong on the way, the file as
//! it was a moment before still lies in its place, and older ones lie beside it.

use crate::kdbx::{most, sha256, Composite, Kdf, Wrong};
use crate::merge::{merge, Held};
use crate::ssh::things::Shown;
use crate::time;
use crate::vault::Vault;
use serde::{Deserialize, Serialize};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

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
    /// Larger than any real one, or more work than anybody wants to wait for.
    TooLarge,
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
            Wrong::TooMuch => Trouble::TooLarge,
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
    /// Whether Ctrl Shift Space opens the window for other programs, and whether this program begins with Windows.
    pub has_keys: bool,
    pub begins: bool,
    /// Whether a suggestion comes beside the field of a program that somebody has used with these keys before (windows/beside.rs).
    pub has_beside: bool,
    /// Whether ssh and Git get keys from here, and the part of these that anybody may see: they ask for that also while the file is locked.
    pub has_ssh: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ssh: Vec<Shown>,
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
        Settings { file: None, lock_after: 15, has_keys: true, begins: true, has_beside: true, has_ssh: true, ssh: vec![], language: "en".into(), name: String::new(), profile: None, hello: None }
    }
}

#[derive(Clone)]
struct Open {
    vault: Vault,
    key: Composite,
    /// The sum of the file of which everything is in `vault`.
    seen: [u8; 32],
    /// Something here does not lie in that file yet, because it could not be written.
    is_ahead: bool,
}

/// What another state of the file has brought.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Looked {
    pub is_new: bool,
    /// Whether we have something that does not lie there.
    pub is_more: bool,
}

/// What somebody else has written comes into ours, and nothing that is here goes.
fn bring_in(ours: &mut Vault, theirs: &Vault) -> Looked {
    let (before, known) = (Held::of(&ours.file), Held::of(&theirs.file));
    merge(&mut ours.file, &theirs.file);
    let now = Held::of(&ours.file);
    Looked { is_new: now != before, is_more: now.is_more_than(&known) }
}

pub struct Keeper {
    home: PathBuf,
    pub settings: Settings,
    open: Option<Open>,
    session: u64,
    /// When somebody has last shown who they are, with the main password or with Windows Hello.
    proved: Option<Instant>,
}

/// For so long that counts for a site that wants to know it. Afterwards somebody else can sit there.
const PROOF: Duration = Duration::from_secs(5 * 60);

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

/// First beside it, and then with one step into its place, if `may` still says so then. Gives back whether it did.
fn put_if(path: &Path, bytes: &[u8], mut may: impl FnMut() -> Result<bool>) -> Result<bool> {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".new");
    let beside = path.with_file_name(name);
    let write = || {
        let mut file = std::fs::File::create(&beside)?;
        file.write_all(bytes)?;
        // The step after this one must not come first when the light goes out.
        file.sync_all()
    };
    let mut work = || {
        patiently(write)?;
        let may = may()?;
        if may {
            patiently(|| std::fs::rename(&beside, path))?;
        }
        Ok(may)
    };
    let done = work();
    if done != Ok(true) {
        let _ = std::fs::remove_file(&beside);
    }
    done
}

fn put(path: &Path, bytes: &[u8]) -> Result<()> {
    put_if(path, bytes, || Ok(true)).map(drop)
}

/// The whole file, unless it is larger than any that holds passwords.
pub fn read_file(path: &Path) -> Result<Vec<u8>> {
    if std::fs::metadata(path)?.len() > most::FILE {
        return Err(Trouble::TooLarge);
    }
    Ok(patiently(|| std::fs::read(path))?)
}

/// Its sum, or nothing when nobody has put one there.
fn sum_at(path: &Path) -> Result<Option<[u8; 32]>> {
    match read_file(path) {
        Ok(bytes) => Ok(Some(sha256(&[&bytes]))),
        Err(Trouble::NoFile) => Ok(None),
        Err(trouble) => Err(trouble),
    }
}

/// How often somebody else may write the file while ours is being locked.
const TRIES: usize = 6;

impl Keeper {
    /// `home` is the folder for the settings and the older files.
    pub fn new(home: &Path) -> Keeper {
        let settings = std::fs::read(home.join(SETTINGS)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        Keeper { home: home.into(), settings, open: None, session: 0, proved: None }
    }

    pub fn keep_settings(&self) -> Result<()> {
        std::fs::create_dir_all(&self.home)?;
        Ok(put(&self.home.join(SETTINGS), &serde_json::to_vec_pretty(&self.settings).expect("it is only words"))?)
    }

    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    /// Whether something still has to be written.
    pub fn is_ahead(&self) -> bool {
        self.open.as_ref().is_some_and(|open| open.is_ahead)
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
        // Nobody else may have put one there meanwhile.
        if !put_if(path, &bytes, || Ok(!path.exists()))? {
            return Err(Trouble::Exists);
        }
        self.settings = Settings { file: Some(path.into()), hello: None, ..self.settings.clone() };
        self.keep_settings()?;
        self.open = Some(Open { vault, key, seen: sha256(&[&bytes]), is_ahead: false });
        self.prove(true);
        Ok(())
    }

    pub fn is_proved(&self) -> bool {
        self.is_open() && self.proved.is_some_and(|when| when.elapsed() < PROOF)
    }

    /// Somebody has just shown who they are, or that does not count any more.
    pub fn prove(&mut self, is_proved: bool) {
        self.proved = is_proved.then(Instant::now);
    }

    /// The same file lies somewhere else from now on, for example in a folder of a cloud. The old one goes only when the new one is there.
    pub fn move_to(&mut self, path: &Path) -> Result<()> {
        let old = self.path()?;
        // Whatever still has to be written goes into it first.
        self.look()?;
        if self.is_ahead() || !self.is_open() {
            return Err(Trouble::Locked);
        }
        let bytes = read_file(&old)?;
        if !put_if(path, &bytes, || Ok(!path.exists()))? {
            return Err(Trouble::Exists);
        }
        let before = std::mem::replace(&mut self.settings.file, Some(path.into()));
        if let Err(trouble) = self.keep_settings() {
            self.settings.file = before;
            let _ = std::fs::remove_file(path);
            return Err(trouble);
        }
        // One that somebody else holds at this moment stays there, as locked as before.
        let _ = patiently(|| std::fs::remove_file(&old));
        Ok(())
    }

    /// From now on this file is the one, if the password opens it.
    pub fn take(&mut self, path: &Path, key: Composite) -> Result<()> {
        let bytes = read_file(path)?;
        let vault = Vault::open(&bytes, &key)?;
        if self.settings.file.as_deref() != Some(path) {
            self.settings = Settings { file: Some(path.into()), hello: None, ..self.settings.clone() };
            self.keep_settings()?;
        }
        let mut open = Open { vault, key, seen: sha256(&[&bytes]), is_ahead: false };
        self.take_rest(path, &mut open);
        self.open = Some(open);
        self.prove(true);
        Ok(())
    }

    /* ---- What could not be written, for example because a stick was pulled out or a cloud held the file. It lies here, locked in the same way,
     * until the file can be written again. */

    fn rest(&self, path: &Path) -> PathBuf {
        let sum = sha256(&[path.to_string_lossy().to_lowercase().as_bytes()]);
        self.home.join(format!("rest-{}.kdbx", sum[..8].iter().map(|byte| format!("{byte:02x}")).collect::<String>()))
    }

    fn lay_down_rest(&self, path: &Path, open: &Open) {
        let written = open.vault.file.write(&open.key).map_err(Trouble::from).and_then(|bytes| {
            std::fs::create_dir_all(&self.home)?;
            put(&self.rest(path), &bytes)
        });
        if let Err(trouble) = written {
            eprintln!("What could not be written could not be laid aside either: {trouble:?}");
        }
    }

    fn take_rest(&self, path: &Path, open: &mut Open) {
        let place = self.rest(path);
        let Ok(bytes) = read_file(&place) else { return };
        // With another password since then it stays where it is, and nobody loses it.
        let Ok(rest) = Vault::open(&bytes, &open.key) else { return };
        let before = Held::of(&open.vault.file);
        merge(&mut open.vault.file, &rest.file);
        open.is_ahead = Held::of(&open.vault.file) != before;
        if !open.is_ahead {
            let _ = std::fs::remove_file(&place);
        }
    }

    pub fn unlock(&mut self, key: Composite) -> Result<()> {
        self.take(&self.path()?, key)
    }

    pub fn lock(&mut self) {
        self.open = None;
        self.prove(false);
        self.session += 1;
    }

    /// Another number after each time that it was locked.
    pub fn session(&self) -> u64 {
        self.session
    }

    /// Makes sure that a phone can open it, too. Gives back whether it could not before.
    pub fn lighten(&mut self) -> Result<bool> {
        let is_heavy = self.vault()?.file.kdf.is_heavy();
        if is_heavy {
            self.change(|vault| vault.file.kdf = Kdf::usual())?;
        }
        Ok(is_heavy)
    }

    /// Changes something and writes it down. When it cannot be written it is as if nothing had happened.
    pub fn change<T>(&mut self, work: impl FnOnce(&mut Vault) -> T) -> Result<T> {
        let path = self.path()?;
        let mut open = self.open.take().ok_or(Trouble::Locked)?;
        let before = open.clone();
        let result = work(&mut open.vault);
        let kept = self.keep(&path, &mut open);
        // Also what is known of the file goes back: otherwise a change that came in with this would count as here, and it is not.
        self.open = Some(if kept.is_err() { before } else { open });
        kept.map(|()| result)
    }

    /// Whether somebody else has changed the file since then. What is new in it comes in.
    pub fn look(&mut self) -> Result<bool> {
        let path = self.path()?;
        let Some(mut open) = self.open.take() else { return Ok(false) };
        let result = self.take_in(&path, &mut open).and_then(|Looked { is_new, .. }| {
            // Whatever only we have goes back into it, and if that does not work now it is tried again with the next look.
            if open.is_ahead {
                self.keep(&path, &mut open).inspect_err(|_| self.lay_down_rest(&path, &open))?;
            }
            Ok(is_new)
        });
        self.open = Some(open);
        result
    }

    /// Brings in whatever somebody else has written there.
    fn take_in(&self, path: &Path, open: &mut Open) -> Result<Looked> {
        let nothing = Looked { is_new: false, is_more: false };
        let bytes = match read_file(path) {
            Ok(bytes) => bytes,
            // Somebody has taken it away. What we have still goes back there with the next change.
            Err(Trouble::NoFile) => return Ok(nothing),
            Err(trouble) => return Err(trouble),
        };
        let seen = sha256(&[&bytes]);
        if seen == open.seen {
            return Ok(nothing);
        }
        let theirs = Vault::open(&bytes, &open.key).map_err(|wrong| if wrong == Wrong::Key { Trouble::OtherPassword } else { wrong.into() })?;
        let looked = bring_in(&mut open.vault, &theirs);
        open.seen = seen;
        open.is_ahead |= looked.is_more;
        Ok(looked)
    }

    /// The same passwords as they lie somewhere else, for example at Google (cloud.sys.mjs in the browser): what is new there comes in, and is
    /// written down here. `key` opens it when it has another password than ours. Of the two the one that was chosen last counts from then on, here
    /// too, and whoever has the other one hears of it.
    pub fn meet(&mut self, bytes: &[u8], key: Option<Composite>) -> Result<Looked> {
        let path = self.path()?;
        let mut open = self.open.take().ok_or(Trouble::Locked)?;
        let before = open.clone();
        let result = self.meet_in(&path, &mut open, bytes, key);
        let has_other = result.is_ok() && !open.key.is(&before.key);
        self.open = Some(if result.is_err() { before } else { open });
        if has_other {
            self.settings.hello = None;
            self.keep_settings()?;
        }
        result
    }

    fn meet_in(&self, path: &Path, open: &mut Open, bytes: &[u8], key: Option<Composite>) -> Result<Looked> {
        let (theirs, other) = match (Vault::open(bytes, &open.key), key) {
            (Ok(theirs), _) => (theirs, None),
            (Err(Wrong::Key), Some(key)) => (Vault::open(bytes, &key)?, Some(key)),
            (Err(Wrong::Key), None) => return Err(Trouble::OtherPassword),
            (Err(wrong), _) => return Err(wrong.into()),
        };
        let chosen = |vault: &Vault| vault.file.tree.child("Meta").and_then(|meta| time::from_file(&meta.words("MasterKeyChanged"))).unwrap_or(0);
        let (ours, theirs_since) = (chosen(&open.vault), chosen(&theirs));
        let mut looked = bring_in(&mut open.vault, &theirs);
        match other {
            Some(key) if theirs_since > ours => self.keep_with(path, open, key, theirs_since)?,
            // It lies there with the older password.
            Some(_) => {
                looked.is_more = true;
                self.keep(path, open)?
            }
            None if looked.is_new => self.keep(path, open)?,
            None => {}
        }
        Ok(looked)
    }

    /// Writes everything down. To lock it takes a moment, and somebody else can write the file meanwhile: then that comes in first, and it begins
    /// anew.
    fn keep(&self, path: &Path, open: &mut Open) -> Result<()> {
        for _ in 0..TRIES {
            self.take_in(path, open)?;
            open.vault.tidy();
            let bytes = open.vault.file.write(&open.key)?;
            self.lay_aside(path)?;
            let seen = open.seen;
            if put_if(path, &bytes, || Ok(sum_at(path)?.is_none_or(|now| now == seen)))? {
                open.seen = sha256(&[&bytes]);
                open.is_ahead = false;
                let _ = std::fs::remove_file(self.rest(path));
                return Ok(());
            }
        }
        Err(Trouble::Disk("somebody else writes it again and again".into()))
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

    /// The same with another password from now on, chosen at `since`. The one that lies there still has the old one.
    fn keep_with(&self, path: &Path, open: &mut Open, key: Composite, since: i64) -> Result<()> {
        for _ in 0..TRIES {
            self.take_in(path, open)?;
            open.vault.file.tree.child_mut("Meta").set("MasterKeyChanged", &time::to_file(since));
            open.vault.tidy();
            let bytes = open.vault.file.write(&key)?;
            self.lay_aside(path)?;
            let seen = open.seen;
            if put_if(path, &bytes, || Ok(sum_at(path)?.is_none_or(|now| now == seen)))? {
                *open = Open { vault: open.vault.clone(), key, seen: sha256(&[&bytes]), is_ahead: false };
                let _ = std::fs::remove_file(self.rest(path));
                return Ok(());
            }
        }
        Err(Trouble::Disk("somebody else writes it again and again".into()))
    }

    /// Another password. The old one has to be right, although the file is open: somebody else could be sitting there.
    pub fn change_password(&mut self, old: &str, new: &str) -> Result<()> {
        let path = self.path()?;
        let mut open = self.open.take().ok_or(Trouble::Locked)?;
        let result = if open.key.is(&Composite::from_password(old)) {
            let before = open.clone();
            let result = self.keep_with(&path, &mut open, Composite::from_password(new), time::now());
            if result.is_err() {
                open = before;
            }
            result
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
