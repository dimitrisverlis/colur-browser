//! Holds the file while it is open, locks it again, and writes it so that it is never half there. Whatever goes wrong on the way, the file as
//! it was a moment before still lies in its place, and older ones lie beside it.
//!
//! The file can lie in a folder of a cloud, where others write it too, and where somebody else could put one of their own. So what we had last
//! stays beside the settings, locked in the same way (`rest`). By that we know at each opening whether the file is still ours, bring back what it
//! lacks, and mend it when it is damaged.

use crate::kdbx::{is_quick, most, sha256, Composite, Kdf, Wrong};
use crate::merge::{merge, only_new, Held};
use crate::retired;
use crate::ssh::things::Shown;
use crate::time;
use crate::vault::Vault;
use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};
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
    /// The password opens it, but it is neither the file that was here nor one that has come out of that. Somebody has to say whose it is.
    Stranger,
    Damaged(String),
    /// Something in it has not been taught to us, maybe because a newer program has written it.
    Newer(String),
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
            Wrong::Unknown(_) => Trouble::Newer(wrong.to_string()),
            Wrong::NotOne | Wrong::Damaged(_) => Trouble::Damaged(wrong.to_string()),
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

/// Whose main password counts from now on, when a file has another one and neither of the two has ever heard of the other (retired.rs).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Whose {
    /// The one that we have here. What lies there may only add something.
    Ours,
    /// The other one: somebody has chosen it themselves, in another program or on another device.
    Theirs,
}

/// What somebody else has written comes into ours, and nothing that is here goes. `typed` opens it when it has another main password than ours. Gives
/// back that one, too, if it counts from now on.
fn bring_in(open: &mut Open, bytes: &[u8], typed: Option<&Composite>, whose: Option<Whose>) -> Result<(Looked, Option<Composite>)> {
    // With ours, or with the one from just before that: then somebody has written it who has not heard of ours yet.
    let last = retired::all(&open.vault).into_iter().next().map(|(key, _)| key);
    let found = std::iter::once(&open.key).chain(last.as_ref()).chain(typed).find_map(|key| match Vault::open(bytes, key) {
        Ok(vault) => Some(Ok((vault, key.clone()))),
        Err(Wrong::Key) => None,
        Err(wrong) => Some(Err(wrong)),
    });
    let (mut theirs, key) = found.ok_or(if typed.is_some() { Trouble::Password } else { Trouble::OtherPassword })??;
    let is_other = !key.is(&open.key);
    let is_later = match retired::is_theirs_later(&open.vault, &open.key, &theirs, &key) {
        _ if !is_other => false,
        Some(is_later) => is_later,
        None => whose.ok_or(Trouble::Stranger)? == Whose::Theirs,
    };
    let before = Held::of(&open.vault.file);
    let is_own = !is_other || is_later;
    if is_own {
        retired::join(&mut open.vault, &theirs);
    } else {
        // People choose another main password also because somebody knows the old one. So what is locked with that, or with one that nobody here
        // has ever had, may only add something.
        only_new(&open.vault.file, &mut theirs.file);
    }
    let known = Held::of(&theirs.file);
    merge(&mut open.vault.file, &theirs.file);
    if is_other {
        let gone = if is_later { &open.key } else { &key };
        if retired::all(&open.vault).iter().all(|(one, _)| !one.is(gone)) {
            retired::retire(&mut open.vault, gone);
        }
    }
    let now = Held::of(&open.vault.file);
    Ok((Looked { is_new: now != before, is_more: !is_own || now.is_more_than(&known) }, is_later.then_some(key)))
}

pub struct Keeper {
    home: PathBuf,
    pub settings: Settings,
    open: Option<Open>,
    session: u64,
    /// Another word after each time that it was opened, for whoever remembers something that counts only for that time.
    opening: String,
    /// When somebody has last shown who they are, with the main password or with Windows Hello.
    proved: Option<Instant>,
    /// Which damaged file lies in the place of ours, and since when.
    damaged: Option<([u8; 32], i64)>,
    /// Whether that has happened since the file was opened, and was mended.
    is_mended: bool,
}

/// For so long that counts for a site that wants to know it. Afterwards somebody else can sit there.
const PROOF: Duration = Duration::from_secs(5 * 60);

/// After so many seconds a damaged file is no longer one that somebody is just writing.
const PATIENCE: i64 = 12;

/// So many of the earlier main keys are tried on what we had last. Each takes a moment.
const EARLIER: usize = 5;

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

/// Opens it, and waits a little when it looks damaged: somebody else can be in the middle of writing it.
fn open_patiently(path: &Path, key: &Composite) -> Result<(Vec<u8>, crate::kdbx::Result<Vault>)> {
    for wait in [300, 500, 800] {
        let bytes = read_file(path)?;
        match Vault::open(&bytes, key) {
            Err(Wrong::NotOne | Wrong::Damaged(_)) => std::thread::sleep(Duration::from_millis(wait)),
            found => return Ok((bytes, found)),
        }
    }
    let bytes = read_file(path)?;
    let found = Vault::open(&bytes, key);
    Ok((bytes, found))
}

/// Deletes the file if it is still the one with this sum. While that is looked at nobody else can write it. Gives back what lies there instead.
fn delete_if(path: &Path, sum: &[u8; 32]) -> io::Result<Option<Vec<u8>>> {
    use std::os::windows::fs::OpenOptionsExt;
    const MAY_READ: u32 = 1;
    const MAY_DELETE: u32 = 4;
    let mut file = match std::fs::OpenOptions::new().read(true).share_mode(MAY_READ | MAY_DELETE).open(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        file => file?,
    };
    let mut bytes = vec![];
    io::Read::take(&mut file, most::FILE).read_to_end(&mut bytes)?;
    if sha256(&[&bytes]) != *sum {
        return Ok(Some(bytes));
    }
    std::fs::remove_file(path).map(|()| None)
}

/// How often somebody else may write the file while ours is being locked.
const TRIES: usize = 6;

impl Keeper {
    /// `home` is the folder for the settings and the older files.
    pub fn new(home: &Path) -> Keeper {
        let settings = std::fs::read(home.join(SETTINGS)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        Keeper { home: home.into(), settings, open: None, session: 0, opening: String::new(), proved: None, damaged: None, is_mended: false }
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
        self.lay_rest_aside(path);
        self.set_rest(path, &bytes);
        self.begin(Open { vault, key, seen: sha256(&[&bytes]), is_ahead: false });
        Ok(())
    }

    fn begin(&mut self, open: Open) {
        self.open = Some(open);
        self.opening = crate::vault::fresh_id();
        self.prove(true);
    }

    /// Another word after each opening.
    pub fn opening(&self) -> &str {
        &self.opening
    }

    /// Whether something damaged lies in the place of ours, and has to be looked at again.
    pub fn is_damaged(&self) -> bool {
        self.damaged.is_some()
    }

    /// Whether the file was damaged and has been mended since it was opened.
    pub fn is_mended(&self) -> bool {
        self.is_mended
    }

    /// The sum of that state of the file of which everything is here.
    pub fn sum(&self) -> Result<String> {
        self.open.as_ref().map(|open| open.seen.iter().map(|byte| format!("{byte:02x}")).collect()).ok_or(Trouble::Locked)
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
        self.set_rest(path, &bytes);
        self.leave(&old, sha256(&[&bytes]));
        let _ = std::fs::remove_file(self.rest(&old));
        Ok(())
    }

    /// Takes the file away from where it was. Somebody can have written there a moment ago: then that comes in first. One that another program holds
    /// all the time stays there, as locked as before.
    fn leave(&mut self, old: &Path, mut sum: [u8; 32]) {
        for _ in 0..TRIES {
            match patiently(|| delete_if(old, &sum)) {
                Ok(Some(bytes)) => {
                    if let Err(trouble) = self.meet(&bytes, None, None) {
                        eprintln!("The file in the old place stays there: {trouble:?}");
                        return;
                    }
                    sum = sha256(&[&bytes]);
                }
                Ok(None) => return,
                Err(error) => return eprintln!("The file in the old place stays there: {error}"),
            }
        }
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
        // Somebody has just said which file it shall be. What was there before under the same name goes to the older copies.
        if !self.take_rest(path, &mut open, &bytes) {
            self.lay_rest_aside(path);
            self.set_rest(path, &bytes);
        }
        self.begin(open);
        Ok(())
    }

    /* ---- What we had last. It lies here, locked in the same way, because the file itself can lie where others write too, on a stick that somebody
     * pulls out, or where at this moment nothing can be written at all. */

    fn rest(&self, path: &Path) -> PathBuf {
        let sum = sha256(&[path.to_string_lossy().to_lowercase().as_bytes()]);
        self.home.join(format!("rest-{}.kdbx", sum[..8].iter().map(|byte| format!("{byte:02x}")).collect::<String>()))
    }

    fn set_rest(&self, path: &Path, bytes: &[u8]) {
        let written = std::fs::create_dir_all(&self.home).map_err(Trouble::from).and_then(|()| put(&self.rest(path), bytes));
        if let Err(trouble) = written {
            eprintln!("What we had last could not be laid aside: {trouble:?}");
        }
    }

    /// What could not be written into its place, or not yet.
    fn lay_down_rest(&self, path: &Path, open: &Open) {
        match open.vault.file.write(&open.key) {
            Ok(bytes) => self.set_rest(path, &bytes),
            Err(wrong) => eprintln!("What could not be written could not be laid aside either: {wrong}"),
        }
    }

    /// To the older copies, for one that does not belong to the file in its place.
    fn lay_rest_aside(&self, path: &Path) {
        let rest = self.rest(path);
        if rest.exists() && self.lay_aside(&rest).is_ok() {
            let _ = std::fs::remove_file(rest);
        }
    }

    /// Whatever the file lacks of what we had last comes back: a program of a cloud can have put the state of another computer in its place, or
    /// ours could not be written. Gives back whether the two belong together. For that one has to have the main password of the other, now or
    /// earlier.
    fn take_rest(&self, path: &Path, open: &mut Open, bytes: &[u8]) -> bool {
        let Ok(there) = read_file(&self.rest(path)) else {
            self.set_rest(path, bytes);
            return true;
        };
        if there == bytes {
            return true;
        }
        let earlier = retired::all(&open.vault);
        for key in std::iter::once(&open.key).chain(earlier.iter().take(EARLIER).map(|(key, _)| key)) {
            let rest = match Vault::open(&there, key) {
                Ok(rest) => rest,
                Err(Wrong::Key) => continue,
                // Nobody can read this one any more.
                Err(_) => break,
            };
            let before = Held::of(&open.vault.file);
            retired::join(&mut open.vault, &rest);
            merge(&mut open.vault.file, &rest.file);
            open.is_ahead = Held::of(&open.vault.file) != before;
            if !open.is_ahead {
                self.set_rest(path, bytes);
            }
            return true;
        }
        false
    }

    /// What we had last, if this key opens it.
    fn last(&self, path: &Path, key: &Composite) -> Option<Vault> {
        read_file(&self.rest(path)).ok().and_then(|bytes| Vault::open(&bytes, key).ok())
    }

    pub fn unlock(&mut self, key: Composite, whose: Option<Whose>) -> Result<()> {
        let path = self.path()?;
        let (bytes, found) = open_patiently(&path, &key)?;
        let seen = sha256(&[&bytes]);
        let vault = match found {
            Ok(vault) => vault,
            // Until now this was the right one. Somebody has chosen another one elsewhere, or has put another file there.
            Err(Wrong::Key) if read_file(&self.rest(&path)).is_ok_and(|rest| rest != bytes) && self.last(&path, &key).is_some() => return Err(Trouble::OtherPassword),
            Err(wrong @ (Wrong::NotOne | Wrong::Damaged(_))) => {
                let vault = self.last(&path, &key).ok_or(wrong)?;
                return self.mend(&path, Open { vault, key, seen, is_ahead: true });
            }
            Err(wrong) => return Err(wrong.into()),
        };
        let mut open = Open { vault, key, seen, is_ahead: false };
        if !self.take_rest(&path, &mut open, &bytes) {
            if whose != Some(Whose::Theirs) {
                return Err(Trouble::Stranger);
            }
            self.lay_rest_aside(&path);
            self.set_rest(&path, &bytes);
        }
        self.begin(open);
        Ok(())
    }

    /// Ours goes into the place of a damaged one, which goes to the older copies.
    fn mend(&mut self, path: &Path, mut open: Open) -> Result<()> {
        // When it cannot be written now the next look tries again.
        if let Err(trouble) = self.keep(path, &mut open) {
            eprintln!("The damaged file is still there: {trouble:?}");
        }
        self.begin(open);
        self.is_mended = true;
        Ok(())
    }

    /// Somebody has put another file in the place of ours. What we had last goes back there, and that one to the older copies.
    pub fn restore(&mut self, key: Composite) -> Result<()> {
        let path = self.path()?;
        let vault = Vault::open(&read_file(&self.rest(&path))?, &key)?;
        let mut open = Open { vault, key, seen: sum_at(&path)?.unwrap_or_default(), is_ahead: true };
        self.keep(&path, &mut open)?;
        self.begin(open);
        Ok(())
    }

    pub fn lock(&mut self) {
        self.open = None;
        (self.is_mended, self.damaged) = (false, None);
        self.prove(false);
        self.session += 1;
    }

    /// Another number after each time that it was locked.
    pub fn session(&self) -> u64 {
        self.session
    }

    /// Whether most phones cannot open it, because that takes more memory than they give.
    pub fn is_heavy(&self) -> bool {
        self.vault().is_ok_and(|vault| vault.file.kdf.is_heavy())
    }

    /// Makes it as heavy as our own are. Gives back whether it was heavier.
    pub fn lighten(&mut self) -> Result<bool> {
        let is_heavy = self.vault()?.file.kdf.is_heavy();
        if is_heavy {
            self.change(|vault| vault.file.kdf = Kdf::usual())?;
        }
        Ok(is_heavy)
    }

    /// Does something with the open file. When that does not work it is as if nothing had happened.
    fn with_open<T>(&mut self, work: impl FnOnce(&Keeper, &Path, &mut Open) -> Result<T>) -> Result<T> {
        let path = self.path()?;
        let before = self.open.take().ok_or(Trouble::Locked)?;
        let mut open = before.clone();
        let result = work(self, &path, &mut open);
        let has_other = result.is_ok() && !open.key.is(&before.key);
        // Also what is known of the file goes back: otherwise a change that came in with this would count as here, and it is not.
        self.open = Some(if result.is_ok() { open } else { before });
        self.settle(has_other)?;
        result
    }

    /// What Windows Hello keeps is of no use with another main password.
    fn settle(&mut self, has_other: bool) -> Result<()> {
        if has_other && self.settings.hello.take().is_some() {
            self.keep_settings()?;
        }
        Ok(())
    }

    /// Changes something and writes it down.
    pub fn change<T>(&mut self, work: impl FnOnce(&mut Vault) -> T) -> Result<T> {
        self.with_open(|keeper, path, open| {
            let result = work(&mut open.vault);
            keeper.keep(path, open).map(|()| result)
        })
    }

    /// Whether somebody else has changed the file since then. What is new in it comes in.
    pub fn look(&mut self) -> Result<bool> {
        let path = self.path()?;
        let Some(mut open) = self.open.take() else { return Ok(false) };
        let key = open.key.clone();
        let mut looked = self.take_in(&path, &mut open);
        if matches!(looked, Err(Trouble::Damaged(_))) {
            if self.is_damaged_for_long(&path, &mut open.seen) {
                (open.is_ahead, self.is_mended) = (true, true);
                looked = Ok(Looked { is_new: true, is_more: true });
            }
        } else {
            self.damaged = None;
        }
        let result = looked.and_then(|Looked { is_new, .. }| {
            // Whatever only we have goes back into it, and if that does not work now it is tried again with the next look.
            if open.is_ahead {
                self.keep(&path, &mut open).inspect_err(|_| self.lay_down_rest(&path, &open))?;
            }
            Ok(is_new)
        });
        let has_other = !open.key.is(&key);
        self.open = Some(open);
        self.settle(has_other)?;
        result
    }

    /// Whether the same damaged file has been there for a while. Then `seen` becomes its sum, and ours may take its place.
    fn is_damaged_for_long(&mut self, path: &Path, seen: &mut [u8; 32]) -> bool {
        let Ok(Some(sum)) = sum_at(path) else { return false };
        match self.damaged {
            Some((known, since)) if known == sum => {
                let is_long = time::now() - since >= PATIENCE;
                if is_long {
                    *seen = sum;
                }
                is_long
            }
            _ => {
                self.damaged = Some((sum, time::now()));
                false
            }
        }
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
        let (looked, next) = bring_in(open, &bytes, None, None)?;
        open.key = next.unwrap_or_else(|| open.key.clone());
        open.seen = seen;
        open.is_ahead |= looked.is_more;
        Ok(looked)
    }

    /// The same passwords as they lie somewhere else, for example at Google (cloud.sys.mjs in the browser): what is new there comes in, and is
    /// written down here. When it has another main password than ours `typed` opens it. Of the two the one that was chosen later counts from then on,
    /// here too, and whoever has the other one hears of it. When nobody can tell which one that is, `whose` says it.
    pub fn meet(&mut self, bytes: &[u8], typed: Option<&Composite>, whose: Option<Whose>) -> Result<Looked> {
        // Whoever can write there could keep this program busy with a file that takes long to open. No program of ours makes one.
        if !is_quick(bytes) {
            return Err(Trouble::TooLarge);
        }
        self.with_open(|keeper, path, open| {
            let (looked, next) = bring_in(open, bytes, typed, whose)?;
            if looked.is_new || next.is_some() {
                keeper.keep_with(path, open, next)?;
            }
            Ok(looked)
        })
    }

    fn keep(&self, path: &Path, open: &mut Open) -> Result<()> {
        self.keep_with(path, open, None)
    }

    /// Writes everything down, with another main key from then on if there is a `next` one. To lock it takes a moment, and somebody else can write the
    /// file meanwhile: then that comes in first, and it begins anew.
    fn keep_with(&self, path: &Path, open: &mut Open, next: Option<Composite>) -> Result<()> {
        for _ in 0..TRIES {
            self.take_in(path, open)?;
            if next.is_some() {
                open.vault.file.tree.child_mut("Meta").set("MasterKeyChanged", &time::to_file(time::now()));
            }
            open.vault.tidy();
            let key = next.as_ref().unwrap_or(&open.key).clone();
            let bytes = open.vault.file.write(&key)?;
            self.lay_aside(path)?;
            let seen = open.seen;
            if put_if(path, &bytes, || Ok(sum_at(path)?.is_none_or(|now| now == seen)))? {
                (open.key, open.seen, open.is_ahead) = (key, sha256(&[&bytes]), false);
                self.set_rest(path, &bytes);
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

    /// Another password. The old one has to be right, although the file is open: somebody else could be sitting there.
    pub fn change_password(&mut self, old: &str, new: &str) -> Result<()> {
        self.with_open(|keeper, path, open| {
            if !open.key.is(&Composite::from_password(old)) {
                return Err(Trouble::Password);
            }
            let next = Composite::from_password(new);
            if !next.is(&open.key) {
                retired::retire(&mut open.vault, &open.key);
            }
            keeper.keep_with(path, open, Some(next))
        })?;
        // It opens with the new one only after somebody has asked for that again.
        self.settle(true)
    }
}
