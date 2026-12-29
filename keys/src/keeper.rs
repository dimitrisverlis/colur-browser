//! Holds the file while it is open, locks it again, and writes it so that it is never half there. Whatever goes wrong on the way, the file as
//! it was a moment before still lies in its place, and older ones lie beside it.
//!
//! The file can lie in a folder of a cloud, where others write it too, and where somebody else could put one of their own. So what we had last
//! stays beside the settings, locked in the same way (`rest`). By that we know at each opening whether the file is still ours, bring back what it
//! lacks, and mend it when it is damaged. Nobody is locked out because something else lies in its place, or nothing at all: then they go on with
//! what we had last, hear what is wrong, and whatever is new waits beside the settings until it can go to its place again.

use crate::kdbx::{is_as_quick, is_quick, most, sha256, Composite, Kdf, Wrong};
use crate::merge::{count, gather, merge, only_new, By, Held};
use crate::past::is_same_root;
use crate::retired;
use crate::ssh::things::Shown;
use crate::time;
use crate::vault::Vault;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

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
    /// The password opens it, but it is neither the file that was here nor one that has come out of that, or it brings more than anybody would have
    /// written with an earlier password. Somebody has to say whose it is.
    Stranger,
    /// Something else is wrong with the place of our own file (`trouble`), so nothing goes there now.
    Place,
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

/// Keys that are pressed together, by the numbers that Windows has for them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Keys {
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
    pub win: bool,
    pub code: u32,
}

impl Keys {
    /// Those with which everybody begins: Ctrl Shift Space.
    pub const USUAL: Keys = Keys { ctrl: true, shift: true, alt: false, win: false, code: 0x20 };

    /// Whoever takes a single key, or one together with Shift, or something like Ctrl C, would take it away from every program.
    pub fn is_fine(&self) -> bool {
        const F1: u32 = 0x70;
        const F4: u32 = 0x73;
        const F24: u32 = 0x87;
        let together = usize::from(self.ctrl) + usize::from(self.alt) + usize::from(self.win);
        let is_sign = matches!(self.code, 0x30..=0x39 | 0x41..=0x5A | 0xBA..=0xC0 | 0xDB..=0xDF | 0xE2);
        let is_key = is_sign || matches!(self.code, 0x20..=0x2F | 0x60..=0x6F | F1..=F24);
        // Ctrl and Alt together are what AltGr is, with which many keyboards write € and @. With Alt and the numbers at the side people write other signs, Alt F4
        // closes a window, and Alt Space opens its menu.
        let is_needed = !self.win && self.alt && if self.ctrl { is_sign } else { matches!(self.code, 0x20 | 0x60..=0x69 | F4) };
        is_key && !is_needed && together > 0 && (together + usize::from(self.shift) > 1 || (F1..=F24).contains(&self.code))
    }
}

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
    /// Others than these keys, for whoever wants that.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub which_keys: Option<Keys>,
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
    /// When somebody has chosen another main password the last time without knowing the old one. It stands in the file, too, but that is locked, and whoever
    /// opens it shall hear of it before.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub renewed: Option<Renewed>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Renewed {
    pub when: i64,
    /// The same as it stands in the file. The clock of that computer can have gone wrong.
    pub mark: i64,
    /// The name of the older copy from right before that, when it happened here.
    pub copy: Option<i64>,
    /// All of which this computer knows already.
    pub marks: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Hello {
    pub question: String,
    pub locked: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { file: None, lock_after: 15, has_keys: true, which_keys: None, begins: true, has_beside: true, has_ssh: true, ssh: vec![], language: "en".into(), name: String::new(), profile: None, hello: None, renewed: None }
    }
}

type Sum = [u8; 32];

#[derive(Clone)]
struct Open {
    vault: Vault,
    key: Composite,
    /// The sum of the file of which everything is in `vault`. Without one nothing may lie in its place, because ours is just going there.
    seen: Option<Sum>,
    /// Something here does not lie in that file yet, because it could not be written.
    is_ahead: bool,
}

/// What is in the way in the place of our file: something else that lies there, or that nothing can be read or written there.
struct Strange {
    /// Its sum, if anybody can read it.
    sum: Option<Sum>,
    trouble: Trouble,
    since: i64,
    /// When somebody has last looked at it.
    seen: i64,
    /// Whether it has lasted long enough to say something about it.
    counts: bool,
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
    let last = retired::last(&open.vault);
    let found = std::iter::once(&open.key).chain(last.as_ref()).chain(typed).find_map(|key| match Vault::open(bytes, key) {
        Ok(vault) => Some(Ok((vault, key.clone()))),
        Err(Wrong::Key) => None,
        Err(wrong) => Some(Err(wrong)),
    });
    let (theirs, key) = found.ok_or(if typed.is_some() { Trouble::Password } else { Trouble::OtherPassword })??;
    join(open, theirs, key, whose)
}

/// The same with one that is open already.
fn join(open: &mut Open, mut theirs: Vault, key: Composite, whose: Option<Whose>) -> Result<(Looked, Option<Composite>)> {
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
        // has ever had, may only add something, and not without end.
        only_new(&open.vault.file, &mut theirs.file, By::Before);
        if whose.is_none() && count(&theirs.file) > MANY {
            return Err(Trouble::Stranger);
        }
    }
    let known = Held::of(&theirs.file);
    merge(&mut open.vault.file, &theirs.file);
    if is_other {
        let gone = if is_later { &open.key } else { &key };
        if !retired::has(&open.vault, gone) {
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
    strange: Option<Strange>,
    /// Whether the file was damaged since it was opened, and ours has taken its place.
    is_mended: bool,
    /// The file that did not open with what Windows Hello keeps.
    shut: Option<Sum>,
    /// What we had last could not be written, so the one that lies there is an older one.
    is_rest_old: bool,
    second: Second,
}

/// The files with nearly the same name in the same folder.
#[derive(Default)]
struct Second {
    /// Beside which one of ours they lie.
    of: PathBuf,
    /// Those at which somebody has looked already: how large each was then, when it was written, and its sum when it was opened.
    seen: HashMap<PathBuf, (u64, Option<SystemTime>, Option<Sum>)>,
    /// The one at which somebody has looked last. The next time it goes on behind it, so that none keeps the others from their turn.
    last: PathBuf,
    /// Those out of which something has come.
    twins: Vec<PathBuf>,
    /// Of how many things a later state was in them, while they had been changed here too. It lies in their history now.
    left: usize,
}

/// For so long that counts for a site that wants to know it. Afterwards somebody else can sit there.
const PROOF: Duration = Duration::from_secs(5 * 60);

/// After so many seconds a damaged file is no longer one that somebody is just writing, and one that is away is not just being replaced.
const PATIENCE: i64 = 12;
const PAUSE: i64 = 30;

/// Nobody writes so many new things on a device that has not heard of the new main password yet.
const MANY: usize = 100;

const SETTINGS: &str = "settings.json";
const COPIES: &str = "copies";
/// What was damaged, or was none of ours. It has a folder of its own, or it would push the good ones out.
const OTHERS: &str = "others";
/// Second files whose things are all here (`end_twins`). They must not push out what somebody else has put in the place of ours.
const SECONDS: &str = "seconds";
const FEW: usize = 5;
/// At so many names somebody looks each time. A folder can hold thousands.
const NAMES: usize = 200;
/// So much larger than ours a second file may be.
const ROOM: u64 = 64 << 20;
/// So many of the last ones stay, and one for each of so many days.
const LAST: usize = 10;
const DAYS: i64 = 30;
const DAY: i64 = 86_400;
/// So many days everybody who opens their passwords hears that the main one was changed without the old one, and the copy from before stays.
const RENEWED: i64 = 30;

/// How long to wait for a program that holds the file, step by step. One for a cloud does that only for a moment. When it goes on nobody waits for it
/// each time.
type Waits = &'static [u64];
const LONG: Waits = &[20, 80, 200, 500, 1000, 1500];
const SHORT: Waits = &[20, 80];

fn patiently<T>(waits: Waits, mut work: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    for &wait in waits {
        match work() {
            Err(error) if matches!(error.kind(), io::ErrorKind::PermissionDenied | io::ErrorKind::ResourceBusy) || error.raw_os_error() == Some(32) => {
                std::thread::sleep(Duration::from_millis(wait))
            }
            other => return other,
        }
    }
    work()
}

/// The file itself, where somebody has only put a link to it. Otherwise one step into its place would put a file where the link was, and whoever looks at
/// the other end of it, such as the program of a cloud, would hear of nothing any more.
#[cfg(unix)]
fn itself(path: &Path) -> PathBuf {
    let mut path = path.to_path_buf();
    // One can lead to the next. At the end there can be nothing for the moment, for example while a disk is not there, and that is the place all the same.
    for _ in 0..40 {
        let Ok(to) = std::fs::read_link(&path) else { break };
        path = path.parent().unwrap_or(Path::new("/")).join(to);
    }
    path
}

/// On Windows hardly anybody has such links, and nobody without the rights for it can make one.
#[cfg(windows)]
fn itself(path: &Path) -> PathBuf {
    path.into()
}

/// What was written is on the disk and not only on its way there. Some places, such as a folder of another computer, know no such order, and a Mac refuses the
/// strongest one there. That is no reason for not writing at all: then the usual one has to do, or none.
fn settle(file: &std::fs::File) -> io::Result<()> {
    let done = file.sync_all();
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let knows_no_such = |error: &io::Error| error.raw_os_error().is_some_and(|code| [libc::ENOTSUP, libc::EOPNOTSUPP, libc::EINVAL, libc::ENOTTY].contains(&code));
        if done.as_ref().is_err_and(knows_no_such) {
            return match unsafe { libc::fsync(file.as_raw_fd()) } {
                0 => Ok(()),
                _ => Err(io::Error::last_os_error()).or_else(|error| if knows_no_such(&error) { Ok(()) } else { Err(error) }),
            };
        }
    }
    done
}

/// A step from one name to another is only written down for good together with the folder. Windows does that by itself.
fn keep_step(_path: &Path) {
    #[cfg(unix)]
    let _ = _path.parent().and_then(|folder| std::fs::File::open(folder).ok()).map(|folder| folder.sync_all());
}

/// First beside it, and then with one step into its place, if `may` still says so then. Gives back whether it did.
fn put_if(path: &Path, bytes: &[u8], waits: Waits, mut may: impl FnMut() -> Result<bool>) -> Result<bool> {
    let path = &itself(path);
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".new");
    let beside = path.with_file_name(name);
    let write = || {
        let mut file = std::fs::File::create(&beside)?;
        file.write_all(bytes)?;
        // The step after this one must not come first when the light goes out.
        settle(&file)
    };
    let mut work = || {
        patiently(waits, write)?;
        let may = may()?;
        if may {
            patiently(waits, || std::fs::rename(&beside, path))?;
            keep_step(path);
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
    put_if(path, bytes, LONG, || Ok(true)).map(drop)
}

/// The whole file, unless it is larger than any that holds passwords.
pub fn read_file(path: &Path) -> Result<Vec<u8>> {
    read(path, LONG)
}

fn read(path: &Path, waits: Waits) -> Result<Vec<u8>> {
    let length = std::fs::metadata(path)?.len();
    // Some things of a system have no length and no end.
    let whole = || {
        let mut bytes = Vec::with_capacity(length.min(most::FILE) as usize + 1);
        std::fs::File::open(path)?.take(most::FILE + 1).read_to_end(&mut bytes).map(|_| bytes)
    };
    if length > most::FILE {
        return Err(Trouble::TooLarge);
    }
    Ok(patiently(waits, whole)?).and_then(|bytes| if bytes.len() as u64 > most::FILE { Err(Trouble::TooLarge) } else { Ok(bytes) })
}

/// Takes away what was still on its way when a program like this was cut off. Only for whoever is alone here.
pub fn sweep(home: &Path) {
    for folder in [home.to_path_buf(), home.join(COPIES), home.join(OTHERS)] {
        let all = std::fs::read_dir(folder).into_iter().flatten().flatten().map(|one| one.path());
        all.filter(|one| one.extension().is_some_and(|end| end == "new")).for_each(|one| drop(std::fs::remove_file(one)));
    }
}

/// Its sum, or nothing when nobody has put one there.
fn sum_at(path: &Path, waits: Waits) -> Result<Option<Sum>> {
    match read(path, waits) {
        Ok(bytes) => Ok(Some(sha256(&[&bytes]))),
        Err(Trouble::NoFile) => Ok(None),
        Err(trouble) => Err(trouble),
    }
}

/// Opens it, and waits a little when it is away or looks damaged: somebody else can be in the middle of writing it.
fn open_patiently(path: &Path, key: &Composite) -> Result<(Vec<u8>, crate::kdbx::Result<Vault>)> {
    let open = || {
        let bytes = read_file(path)?;
        let found = Vault::open(&bytes, key);
        Ok((bytes, found))
    };
    for wait in [300, 500, 800] {
        match open() {
            Err(Trouble::NoFile) | Ok((_, Err(Wrong::NotOne | Wrong::Damaged(_)))) => std::thread::sleep(Duration::from_millis(wait)),
            found => return found,
        }
    }
    open()
}

/// Deletes the file if it is still the one with this sum. It is the very one that was looked at which goes, and not whatever has this name by then.
/// Gives back what lies there instead.
#[cfg(unix)]
fn delete_if(path: &Path, sum: &Sum) -> io::Result<Option<Vec<u8>>> {
    let path = &itself(path);
    // Here only names can be deleted. So first it gets one that nobody else knows, and whatever comes to its place from then on is another file.
    let mut number = [0; 8];
    getrandom::fill(&mut number).map_err(|_| io::Error::other("the system gives no number at random"))?;
    let aside = named_beside(path, &format!("aside-{:016x}", u64::from_ne_bytes(number)));
    match std::fs::rename(path, &aside) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        done => done?,
    }
    let mut bytes = vec![];
    let seen = std::fs::File::open(&aside).and_then(|file| io::Read::take(file, most::FILE).read_to_end(&mut bytes));
    if seen.is_ok() && sha256(&[&bytes]) == *sum {
        std::fs::remove_file(&aside)?;
    } else {
        put_back(&aside, path)?;
    }
    keep_step(path);
    seen?;
    // Somebody can have put another one there at the same moment.
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(_) => Ok(None),
    }
}

/// The same place, with a few more words in the name.
#[cfg(unix)]
fn named_beside(path: &Path, more: &str) -> PathBuf {
    let ending = path.extension().map_or(String::new(), |ending| format!(".{}", ending.to_string_lossy()));
    path.with_file_name(format!("{} ({more}){ending}", path.file_stem().unwrap_or_default().to_string_lossy()))
}

/// Gives a file its name back, unless there is another one of that name by now. Then both stay, because nobody knows which one somebody wants.
#[cfg(unix)]
fn put_back(aside: &Path, path: &Path) -> io::Result<()> {
    // A second name for it is refused when there is a file already. A step would just take its place.
    match std::fs::hard_link(aside, path) {
        Ok(()) => std::fs::remove_file(aside),
        // Some disks, such as sticks, know no second names.
        Err(error) if error.kind() != io::ErrorKind::AlreadyExists && !path.exists() => std::fs::rename(aside, path),
        Err(_) => std::fs::rename(aside, named_beside(path, &crate::time::now().to_string())),
    }
}

/// Deletes the file if it is still the one with this sum. It is the very one that was looked at which goes, and not whatever has this name by then.
/// Gives back what lies there instead.
#[cfg(windows)]
fn delete_if(path: &Path, sum: &Sum) -> io::Result<Option<Vec<u8>>> {
    use std::os::windows::fs::OpenOptionsExt;
    const MAY_READ: u32 = 1;
    const MAY_DELETE: u32 = 4;
    const READ_AND_DELETE: u32 = 0x8000_0000 | 0x0001_0000;
    let mut file = match std::fs::OpenOptions::new().access_mode(READ_AND_DELETE).share_mode(MAY_READ | MAY_DELETE).open(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        file => file?,
    };
    let mut bytes = vec![];
    io::Read::take(&mut file, most::FILE).read_to_end(&mut bytes)?;
    if sha256(&[&bytes]) != *sum {
        return Ok(Some(bytes));
    }
    delete(file)?;
    // Somebody can have put another one there at the same moment.
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(_) => Ok(None),
    }
}

#[cfg(windows)]
fn delete(file: std::fs::File) -> io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        FileDispositionInfo, FileDispositionInfoEx, SetFileInformationByHandle, FILE_DISPOSITION_FLAG_DELETE, FILE_DISPOSITION_FLAG_POSIX_SEMANTICS,
        FILE_DISPOSITION_INFO, FILE_DISPOSITION_INFO_EX, FILE_DISPOSITION_INFO_EX_FLAGS,
    };
    let at = HANDLE(file.as_raw_handle());
    let now = FILE_DISPOSITION_INFO_EX { Flags: FILE_DISPOSITION_INFO_EX_FLAGS(FILE_DISPOSITION_FLAG_DELETE.0 | FILE_DISPOSITION_FLAG_POSIX_SEMANTICS.0) };
    // Sticks do not know that one. There it goes when nobody has it open any more.
    let soon = FILE_DISPOSITION_INFO { DeleteFile: true };
    unsafe {
        SetFileInformationByHandle(at, FileDispositionInfoEx, (&raw const now).cast(), size_of_val(&now) as u32)
            .or_else(|_| SetFileInformationByHandle(at, FileDispositionInfo, (&raw const soon).cast(), size_of_val(&soon) as u32))
    }
    .map_err(io::Error::other)
}

/// How often somebody else may write the file while ours is being locked.
const TRIES: usize = 6;

/// How what we had last goes with the file that somebody has opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kin {
    Same,
    /// It is the same file, but its main password was another one.
    Renewed,
    /// The file is locked with a password that somebody has replaced since. That one never counts again.
    Earlier,
    Stranger,
}

impl Keeper {
    /// `home` is the folder for the settings and the older files.
    pub fn new(home: &Path) -> Keeper {
        let settings = std::fs::read(home.join(SETTINGS)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        Keeper { home: home.into(), settings, open: None, session: 0, opening: String::new(), proved: None, strange: None, is_mended: false, shut: None, is_rest_old: false, second: Second::default() }
    }

    pub fn keep_settings(&self) -> Result<()> {
        std::fs::create_dir_all(&self.home)?;
        put(&self.home.join(SETTINGS), &serde_json::to_vec_pretty(&self.settings).expect("it is only words"))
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
        if !put_if(path, &bytes, LONG, || Ok(!path.exists()))? {
            return Err(Trouble::Exists);
        }
        self.settings = Settings { file: Some(path.into()), hello: None, renewed: None, ..self.settings.clone() };
        self.keep_settings()?;
        self.lay_rest_aside(path);
        self.set_rest(path, &bytes);
        self.begin(Open { vault, key, seen: Some(sha256(&[&bytes])), is_ahead: false });
        Ok(())
    }

    fn begin(&mut self, open: Open) {
        self.hear_of_renewals(&open.vault);
        self.open = Some(open);
        self.opening = crate::vault::fresh_id();
        (self.strange, self.is_mended) = (None, false);
        self.prove(true);
    }

    /// It can have happened on another device, or before somebody has taken this file anew. One that seems to lie in the future counts from today, and takes
    /// nobody the news of a later one.
    fn hear_of_renewals(&mut self, vault: &Vault) {
        let marks = retired::renewals(vault);
        let is_new = |mark: &&i64| self.settings.renewed.as_ref().is_none_or(|known| !known.marks.contains(mark));
        let Some((when, mark)) = marks.iter().filter(is_new).map(|mark| ((*mark).min(time::now()), *mark)).max() else { return };
        self.settings.renewed = Some(match self.settings.renewed.take() {
            Some(last) if last.when >= when => Renewed { marks, ..last },
            _ => Renewed { when, mark, copy: None, marks },
        });
        let _ = self.keep_settings();
    }

    /// When the main password was changed without the old one, as long as that has to be said. It can have been somebody who only knows the PIN.
    pub fn renewed(&self) -> Option<i64> {
        let when = self.settings.renewed.as_ref()?.when.min(time::now());
        ((time::now() - when) / DAY < RENEWED).then_some(when)
    }

    /// The older copy from right before that. It opens with the main password that somebody had until then.
    pub fn copy_before(&self) -> Option<PathBuf> {
        self.renewed()?;
        let Renewed { mark, copy, .. } = self.settings.renewed.as_ref()?;
        self.copies().into_iter().rev().find(|(name, _)| copy.map_or(name <= mark, |copy| *name == copy)).map(|(_, path)| path)
    }

    /// Another word after each opening.
    pub fn opening(&self) -> &str {
        &self.opening
    }

    /// What is wrong with the place of the file. Until somebody does something about it, or it is right again, whatever is new stays only here.
    /// Something damaged is mended in a moment, and nobody has to do anything.
    pub fn trouble(&self) -> Option<&Trouble> {
        self.strange.as_ref().filter(|one| one.counts && !matches!(one.trouble, Trouble::Damaged(_))).map(|one| &one.trouble)
    }

    /// Whether the place has to be looked at again now, also when nobody has written there: something of ours has to go there, or what is in the way can
    /// end by itself. When it has not done that for a while, once in a while is enough.
    pub fn is_waiting(&self) -> bool {
        self.is_rest_old || self.strange.as_ref().map_or(self.is_ahead(), |one| is_brief(&one.trouble) && (!one.counts || time::now() - one.seen >= PAUSE))
    }

    /// Keeps in mind what is in the way.
    fn note(&mut self, sum: Option<Sum>, trouble: &Trouble) {
        let is_same = |one: &Strange| one.sum == sum && std::mem::discriminant(&one.trouble) == std::mem::discriminant(trouble);
        let strange = match self.strange.take().filter(is_same) {
            Some(one) => one,
            None => Strange { sum, trouble: trouble.clone(), since: time::now(), seen: 0, counts: false },
        };
        let counts = strange.counts || !is_brief(trouble) || time::now() - strange.since >= PATIENCE;
        self.strange = Some(Strange { counts, seen: time::now(), ..strange });
    }

    /// Whether the file was damaged and has been mended since it was opened.
    pub fn is_mended(&self) -> bool {
        self.is_mended
    }

    /// The sum of the file, when everything of it is here and everything from here is in it. Before that it is empty: nobody may send it anywhere yet.
    pub fn sum(&self) -> Result<String> {
        let open = self.open.as_ref().ok_or(Trouble::Locked)?;
        Ok(open.seen.iter().filter(|_| !open.is_ahead).flatten().map(|byte| format!("{byte:02x}")).collect())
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
        self.look(None)?;
        if let Some(strange) = &self.strange {
            return Err(strange.trouble.clone());
        }
        let seen = self.open.as_ref().ok_or(Trouble::Locked)?.seen;
        let bytes = read_file(&old)?;
        if !put_if(path, &bytes, LONG, || Ok(!path.exists()))? {
            return Err(Trouble::Exists);
        }
        let before = std::mem::replace(&mut self.settings.file, Some(path.into()));
        if let Err(trouble) = self.keep_settings() {
            self.settings.file = before;
            let _ = std::fs::remove_file(path);
            return Err(trouble);
        }
        let sum = sha256(&[&bytes]);
        // Somebody can have written it a moment ago, and that comes in with the next look.
        if seen == Some(sum) || self.lay_down_open(path).is_err() {
            self.set_rest(path, &bytes);
        }
        self.leave(&old, sum);
        let _ = std::fs::remove_file(self.rest(&old));
        Ok(())
    }

    /// Takes the file away from where it was. Somebody can have written there a moment ago: then that comes in first. One that another program holds
    /// all the time stays there, as locked as before.
    fn leave(&mut self, old: &Path, mut sum: Sum) {
        for _ in 0..TRIES {
            match patiently(LONG, || delete_if(old, &sum)) {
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
            self.settings = Settings { file: Some(path.into()), hello: None, renewed: None, ..self.settings.clone() };
            self.keep_settings()?;
        }
        let mut open = Open { vault, key, seen: Some(sha256(&[&bytes])), is_ahead: false };
        let kin = self.take_rest(path, &mut open, &bytes, None)?;
        // Somebody has just said which file it shall be. What was there before under the same name goes to the older copies.
        if kin == Kin::Stranger {
            self.lay_rest_aside(path);
            self.set_rest(path, &bytes);
        }
        self.begin(open);
        self.settle(matches!(kin, Kin::Renewed | Kin::Stranger))
    }

    /// The same for a file that somebody has chosen. One of our own older copies goes to `free` first: here it would be thrown away one day, and together
    /// with a person who is deleted.
    pub fn take_out(&mut self, path: &Path, key: Composite, free: Option<&Path>) -> Result<()> {
        let real = |path: &Path| std::fs::canonicalize(path).ok();
        let is_ours = [COPIES, OTHERS, SECONDS].iter().filter_map(|folder| real(&self.home.join(folder))).any(|folder| real(path).is_some_and(|path| path.starts_with(folder)));
        if !is_ours {
            return self.take(path, key);
        }
        let free = free.ok_or(Trouble::Exists)?;
        let bytes = read_file(path)?;
        // With a wrong password nothing goes anywhere.
        Vault::open(&bytes, &key)?;
        if let Some(folder) = free.parent() {
            std::fs::create_dir_all(folder)?;
        }
        if !put_if(free, &bytes, LONG, || Ok(!free.exists()))? {
            return Err(Trouble::Exists);
        }
        self.take(free, key)
    }

    /// Nothing is here any more to look into, and the file stays where it is. What we had last goes to the older copies, or it would come into another
    /// file that gets the same name and the same password one day.
    pub fn forget(&mut self) -> Result<()> {
        self.lock();
        if let Some(path) = self.settings.file.take() {
            self.lay_rest_aside(&path);
        }
        (self.settings.hello, self.settings.renewed) = (None, None);
        self.keep_settings()
    }

    /// Somebody has put the same file somewhere else, for example on another computer. It goes on there, and what only we have comes along. `typed` opens
    /// it when it has got another main password on the way.
    pub fn follow_to(&mut self, path: &Path, typed: Option<&Composite>) -> Result<()> {
        let old = self.path()?;
        let bytes = read_file(path)?;
        self.with_open(|_, _, open| {
            let (looked, next) = bring_in(open, &bytes, typed, None)?;
            open.key = next.unwrap_or_else(|| open.key.clone());
            (open.seen, open.is_ahead) = (Some(sha256(&[&bytes])), looked.is_more);
            Ok(())
        })?;
        self.settings.file = Some(path.into());
        self.keep_settings()?;
        self.strange = None;
        self.lay_down_open(path)?;
        if old != path {
            let _ = std::fs::remove_file(self.rest(&old));
        }
        self.look(None).map(drop)
    }

    /* ---- What we had last. It lies here, locked in the same way, because the file itself can lie where others write too, on a stick that somebody
     * pulls out, or where at this moment nothing can be written at all. */

    fn rest(&self, path: &Path) -> PathBuf {
        // For Windows capitals make no difference in a name. Elsewhere there can be two files that differ only in these.
        #[cfg(windows)]
        let sum = sha256(&[path.to_string_lossy().to_lowercase().as_bytes()]);
        #[cfg(not(windows))]
        let sum = sha256(&[path.as_os_str().as_encoded_bytes()]);
        self.home.join(format!("rest-{}.kdbx", sum[..8].iter().map(|byte| format!("{byte:02x}")).collect::<String>()))
    }

    fn write_rest(&self, path: &Path, bytes: &[u8]) -> Result<()> {
        std::fs::create_dir_all(&self.home)?;
        put(&self.rest(path), bytes)
    }

    fn set_rest(&mut self, path: &Path, bytes: &[u8]) {
        let written = self.write_rest(path, bytes);
        // The next look tries it again.
        self.is_rest_old = written.is_err();
        if let Err(trouble) = written {
            eprintln!("What we had last could not be laid aside: {trouble:?}");
        }
    }

    /// What could not be written into its place, or not yet.
    fn lay_down(&mut self, path: &Path, open: &Open) -> Result<()> {
        let written = open.vault.file.write(&open.key).map_err(Trouble::from).and_then(|bytes| self.write_rest(path, &bytes));
        self.is_rest_old = written.is_err();
        written
    }

    fn lay_down_open(&mut self, path: &Path) -> Result<()> {
        let open = self.open.take().ok_or(Trouble::Locked)?;
        let written = self.lay_down(path, &open);
        self.open = Some(open);
        written
    }

    /// What we had last, if this key opens it.
    fn last(&self, path: &Path, key: Composite) -> Result<Open> {
        let bytes = read_file(&self.rest(path))?;
        let vault = Vault::open(&bytes, &key)?;
        Ok(Open { vault, key, seen: Some(sha256(&[&bytes])), is_ahead: false })
    }

    /// To the older copies, for one that does not belong to the file in its place.
    fn lay_rest_aside(&self, path: &Path) {
        let rest = self.rest(path);
        if rest.exists() && self.lay_aside(&rest).is_ok() {
            let _ = std::fs::remove_file(rest);
        }
    }

    /// Whatever the file lacks of what we had last comes back: a program of a cloud can have put the state of another computer in its place, or
    /// ours could not be written. For that one of the two has to have the main password of the other, now or just before that, or somebody has typed
    /// the one from `before`.
    fn take_rest(&mut self, path: &Path, open: &mut Open, bytes: &[u8], before: Option<&Composite>) -> Result<Kin> {
        let there = match read_file(&self.rest(path)) {
            Err(Trouble::NoFile) => vec![],
            // Another program holds it. Whatever is only there would be lost if somebody went on without it.
            there => there?,
        };
        if there == bytes {
            return Ok(Kin::Same);
        }
        let last = retired::last(&open.vault);
        for key in std::iter::once(&open.key).chain(last.as_ref()).chain(before) {
            let rest = match Vault::open(&there, key) {
                Ok(rest) => rest,
                Err(Wrong::Key) => continue,
                // There is none, or nobody can read it any more.
                Err(_) => {
                    self.set_rest(path, bytes);
                    return Ok(Kin::Same);
                }
            };
            // Somebody who knows a password from before can have put an older file there, so that this one counts again. What is new in it may come in.
            if !key.is(&open.key) && retired::is_theirs_later(&rest, key, &open.vault, &open.key) == Some(false) {
                let ours = Open { vault: rest, key: key.clone(), seen: Some(sha256(&[&there])), is_ahead: false };
                let theirs = std::mem::replace(open, ours);
                match join(open, theirs.vault, theirs.key, None) {
                    Ok((looked, _)) => (open.seen, open.is_ahead) = (theirs.seen, looked.is_more),
                    // The next look says what is wrong with it.
                    Err(_) => open.is_ahead = true,
                }
                return Ok(Kin::Earlier);
            }
            let kin = if key.is(&open.key) { Kin::Same } else { Kin::Renewed };
            let known = Held::of(&open.vault.file);
            retired::join(&mut open.vault, &rest);
            merge(&mut open.vault.file, &rest.file);
            // So that other devices hear of it, too: the program in which somebody has changed it has not written it down.
            if kin == Kin::Renewed && !retired::has(&open.vault, key) {
                retired::retire(&mut open.vault, key);
            }
            open.is_ahead = Held::of(&open.vault.file) != known;
            if !open.is_ahead {
                self.set_rest(path, bytes);
            }
            return Ok(kin);
        }
        Ok(Kin::Stranger)
    }

    /// Opens the file. When it has another main password than what we had last, and nobody can tell whether they belong together, somebody has to say
    /// that they have chosen it themselves (`whose`), and best also which one it was `before`: then nothing that was only here gets lost. Gives back
    /// whether `key` is the one that counts from now on. It can also be one that they had long ago.
    pub fn unlock(&mut self, key: Composite, whose: Option<Whose>, before: Option<&Composite>) -> Result<bool> {
        let path = self.path()?;
        let (bytes, found) = match open_patiently(&path, &key) {
            Ok(both) => both,
            Err(trouble) => return self.open_last(&path, key, None, trouble),
        };
        let sum = Some(sha256(&[&bytes]));
        let vault = match found {
            Ok(vault) => vault,
            Err(Wrong::Key) => return self.open_ours(&path, key, &bytes),
            Err(wrong) => return self.open_last(&path, key, sum, wrong.into()),
        };
        let mut open = Open { vault, key: key.clone(), seen: sum, is_ahead: false };
        let kin = self.take_rest(&path, &mut open, &bytes, before)?;
        if kin == Kin::Stranger {
            if whose != Some(Whose::Theirs) {
                return Err(Trouble::Stranger);
            }
            if before.is_some() {
                return Err(Trouble::Password);
            }
            self.lay_rest_aside(&path);
            self.set_rest(&path, &bytes);
        }
        let counts = open.key.is(&key);
        self.begin(open);
        let is_shut = self.shut.take().is_some_and(|shut| Some(shut) == sum);
        self.settle(matches!(kin, Kin::Renewed | Kin::Stranger) || is_shut && counts)?;
        Ok(counts)
    }

    /// This password does not open the file that lies there. When it is the one of what we had last, a device can have written the file that has not heard
    /// of it yet, and what is new there comes in as always. Otherwise somebody has chosen another one elsewhere, or has put another file there.
    fn open_ours(&mut self, path: &Path, key: Composite, bytes: &[u8]) -> Result<bool> {
        let mut open = self.last(path, key.clone()).map_err(|trouble| if matches!(trouble, Trouble::Disk(_)) { trouble } else { Trouble::Password })?;
        if !is_quick(bytes, &open.vault.file.kdf) {
            return Err(Trouble::OtherPassword);
        }
        let sum = Some(sha256(&[bytes]));
        let wrong = match bring_in(&mut open, bytes, None, None) {
            Err(Trouble::OtherPassword) => return Err(Trouble::OtherPassword),
            Ok((looked, next)) => {
                open.key = next.unwrap_or(open.key);
                (open.seen, open.is_ahead) = (sum, looked.is_more);
                None
            }
            Err(trouble) => Some(trouble),
        };
        let counts = open.key.is(&key);
        self.begin(open);
        wrong.iter().for_each(|trouble| self.note(sum, trouble));
        self.settle(!counts)?;
        Ok(counts)
    }

    /// The same with what Windows Hello has kept. When that does not open the file somebody has chosen another main password, or has put another file
    /// there. Only when they open it with the new one is that of no more use.
    pub fn unlock_with_hello(&mut self, key: Composite) -> Result<bool> {
        let result = self.unlock(key, None, None);
        if matches!(result, Err(Trouble::Password | Trouble::OtherPassword)) {
            self.shut = self.path().and_then(|path| sum_at(&path, SHORT)).ok().flatten();
        }
        result
    }

    /// Nothing lies there, or something that does not open here whatever the password is. With what we had last somebody still has their passwords, and
    /// hears what is wrong.
    fn open_last(&mut self, path: &Path, key: Composite, sum: Option<Sum>, trouble: Trouble) -> Result<bool> {
        let open = self.last(path, key).map_err(|wrong| if wrong == Trouble::Password { wrong } else { trouble.clone() })?;
        self.begin(open);
        self.note(sum, &trouble);
        // Somebody can still be writing what looks damaged. All others were like that before anybody has looked.
        if let Some(strange) = &mut self.strange {
            strange.counts = !matches!(trouble, Trouble::Damaged(_));
        }
        Ok(true)
    }

    /// Ours goes back into its place, and whatever lies there goes elsewhere. While the passwords are locked `key` opens what we had last. The file there can
    /// also be right again by now, or somebody has written it with an earlier main password of theirs, which they have maybe just `typed`. Then nothing
    /// has to go anywhere, and what is new in it comes in. Gives back where the other one lies from now on, if there was one.
    pub fn restore(&mut self, key: Option<Composite>, typed: Option<&Composite>) -> Result<Option<PathBuf>> {
        let path = self.path()?;
        if let Some(key) = key.filter(|_| !self.is_open()) {
            let open = self.last(&path, key)?;
            self.begin(open);
        }
        self.with_open(|keeper, path, open| {
            let mine = open.clone();
            // They have said that ours counts.
            let is_right = keeper.take_in(path, open, typed, None).is_ok() && open.key.is(&mine.key);
            let mut other = None;
            if !is_right {
                *open = mine;
                other = keeper.put_away(path, OTHERS)?;
                if let Some(folder) = path.parent() {
                    std::fs::create_dir_all(folder)?;
                }
                (open.seen, open.is_ahead) = (None, true);
            }
            if open.is_ahead {
                keeper.keep(path, open)?;
            }
            keeper.strange = None;
            Ok(other)
        })
    }

    pub fn lock(&mut self) {
        if let (true, Ok(path), Some(open)) = (self.is_rest_old, self.path(), &self.open) {
            let _ = open.vault.file.write(&open.key).map(|bytes| put_if(&self.rest(&path), &bytes, SHORT, || Ok(true)));
        }
        self.is_rest_old = false;
        self.open = None;
        (self.is_mended, self.strange) = (false, None);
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
    fn with_open<T>(&mut self, work: impl FnOnce(&mut Keeper, &Path, &mut Open) -> Result<T>) -> Result<T> {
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

    /// Changes something and writes it down. When something is wrong with its place it waits beside the settings, as locked as there. Only when it can be
    /// written nowhere it has not happened.
    pub fn change<T>(&mut self, work: impl FnOnce(&mut Vault) -> T) -> Result<T> {
        self.with_open(|keeper, path, open| {
            let result = work(&mut open.vault);
            open.is_ahead = true;
            if let Err(trouble) = keeper.keep(path, open) {
                keeper.lay_down(path, open).map_err(|_| trouble)?;
            }
            Ok(result)
        })
    }

    /// Whether anything is different now: somebody else has changed the file, something of ours has got there at last, or something else is wrong with its
    /// place than before (`trouble`). What is new in it comes in. `whose` is for one of which only somebody who sits here can say that it may.
    pub fn look(&mut self, whose: Option<Whose>) -> Result<bool> {
        let path = self.path()?;
        let Some(mut open) = self.open.take() else { return Ok(false) };
        let (key, before, was_ahead) = (open.key.clone(), self.trouble().cloned(), open.is_ahead);
        let mut looked = self.take_in(&path, &mut open, None, whose);
        let is_damaged = matches!(looked, Err(Trouble::Damaged(_))) && self.strange.as_ref().is_some_and(|one| one.counts);
        if is_damaged {
            looked = self.put_away(&path, OTHERS).map(|_| {
                (open.seen, open.is_ahead) = (None, true);
                Looked { is_new: true, is_more: true }
            });
        }
        if looked.is_ok() {
            // Whatever only we have goes back into it, and if that does not work now it is tried again with the next look.
            let is_there = !open.is_ahead || self.keep(&path, &mut open).inspect_err(|_| drop(self.lay_down(&path, &open))).is_ok();
            if is_there {
                self.strange = None;
                self.is_mended |= is_damaged;
            }
        }
        if self.is_rest_old {
            let _ = self.lay_down(&path, &open);
        }
        let (has_other, has_come) = (!open.key.is(&key), was_ahead && !open.is_ahead);
        self.open = Some(open);
        self.settle(has_other)?;
        Ok(looked.is_ok_and(|looked| looked.is_new) || has_come || self.trouble() != before.as_ref())
    }

    /// Brings in whatever somebody else has written there. `typed` and `whose` are for `bring_in`.
    fn take_in(&mut self, path: &Path, open: &mut Open, typed: Option<&Composite>, whose: Option<Whose>) -> Result<Looked> {
        let nothing = Looked { is_new: false, is_more: false };
        let bytes = match read(path, self.waits()) {
            Ok(bytes) => bytes,
            Err(Trouble::NoFile) if open.seen.is_none() => return Ok(nothing),
            Err(trouble) => {
                self.note(None, &trouble);
                return Err(trouble);
            }
        };
        let sum = Some(sha256(&[&bytes]));
        if sum == open.seen {
            return Ok(nothing);
        }
        // To try the same one each time would keep the computer busy.
        let known = self.strange.as_ref().filter(|one| one.sum == sum && whose.is_none() && typed.is_none()).map(|one| one.trouble.clone());
        let brought = match known {
            Some(trouble) => Err(trouble),
            None if !is_quick(&bytes, &open.vault.file.kdf) => Err(Trouble::TooLarge),
            None => bring_in(open, &bytes, typed, whose),
        };
        let (looked, next) = brought.inspect_err(|trouble| self.note(sum, trouble))?;
        open.key = next.unwrap_or_else(|| open.key.clone());
        open.seen = sum;
        open.is_ahead |= looked.is_more;
        // Then that one is what we have, and it stays here in case that something happens to it.
        if !open.is_ahead {
            self.set_rest(path, &bytes);
        }
        Ok(looked)
    }

    /// Nobody waits each time for something that has been in the way before.
    fn waits(&self) -> Waits {
        if self.strange.is_some() {
            SHORT
        } else {
            LONG
        }
    }

    /// The same passwords as they lie somewhere else, for example at Google (cloud.sys.mjs in the browser): what is new there comes in, and is
    /// written down here. When it has another main password than ours `typed` opens it. Of the two the one that was chosen later counts from then on,
    /// here too, and whoever has the other one hears of it. When nobody can tell which one that is, `whose` says it.
    pub fn meet(&mut self, bytes: &[u8], typed: Option<&Composite>, whose: Option<Whose>) -> Result<Looked> {
        // Whoever can write there could keep this program busy with a file that takes long to open. No program of ours makes one.
        if !is_quick(bytes, &self.vault()?.file.kdf) {
            return Err(Trouble::TooLarge);
        }
        self.with_open(|keeper, path, open| {
            let (looked, next) = bring_in(open, bytes, typed, whose)?;
            if looked.is_new || next.is_some() {
                // What is wrong then is wrong with our own place, and not with what came from there.
                keeper.keep_with(path, open, next).map_err(|_| Trouble::Place)?;
            }
            Ok(looked)
        })
    }

    /* ---- When two devices have written the file at the same moment, many programs for clouds keep both: the second one lies beside ours, under nearly
     * the same name. Whatever is new in it comes in as from anywhere else. */

    /// Files in the same folder whose names begin like ours and go on.
    fn all_beside(path: &Path) -> Vec<PathBuf> {
        let lower = |path: &Path| path.file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
        let (stem, kind) = (lower(path), path.extension().unwrap_or_default().to_ascii_lowercase());
        let all = path.parent().and_then(|folder| std::fs::read_dir(folder).ok()).into_iter().flatten().flatten().map(|entry| entry.path());
        let is_like = |other: &PathBuf| {
            let name = lower(other);
            other.extension().unwrap_or_default().to_ascii_lowercase() == kind && name.strip_prefix(stem.as_str()).is_some_and(|rest| rest.starts_with([' ', '-', '(', '.', '_', '~']))
        };
        // Reading a folder takes a while to fail, and a link can lead to something that never ends.
        let is_file = |other: &PathBuf| std::fs::metadata(other).is_ok_and(|about| about.is_file());
        let mut all: Vec<_> = all.filter(is_like).filter(is_file).collect();
        all.sort();
        all
    }

    /// Gives back whether something new has come in. Only one with the same main password counts, and only one that has come out of the very same file: a copy
    /// that somebody has made themselves has nothing new, and nobody hears anything of it. To open one takes a moment, in which nobody else is answered, and
    /// whoever may write into this folder can put many there. So it reads one each time, and opens none that is more work than ours.
    pub fn look_beside(&mut self) -> Result<bool> {
        let path = self.path()?;
        if self.second.of != path {
            self.second = Second { of: path.clone(), ..Second::default() };
        }
        if !self.is_open() || self.strange.is_some() {
            return Ok(false);
        }
        let mut all = Self::all_beside(&path);
        let next = all.partition_point(|one| *one <= self.second.last);
        all.rotate_left(next);
        for other in all.into_iter().take(NAMES) {
            self.second.last.clone_from(&other);
            if let Some(is_new) = self.look_at(&path, &other)? {
                return Ok(is_new);
            }
        }
        Ok(false)
    }

    /// Whether something new has come out of this one, or nothing when it is as it was and nobody had to read it.
    fn look_at(&mut self, path: &Path, other: &Path) -> Result<Option<bool>> {
        let size_of = |path: &Path| std::fs::metadata(path).map(|about| (about.len(), about.modified().ok()));
        let Ok((size, written)) = size_of(other) else { return Ok(None) };
        if self.second.seen.get(other).is_some_and(|(known, when, _)| (*known, *when) == (size, written)) {
            return Ok(None);
        }
        if size > size_of(path).map_or(0, |(size, _)| size).saturating_mul(2).saturating_add(ROOM) {
            self.second.seen.insert(other.into(), (size, written, None));
            return Ok(None);
        }
        // One that cannot be read has had its turn too.
        let Ok(bytes) = read(other, SHORT) else { return Ok(Some(false)) };
        let open = self.open.as_ref().ok_or(Trouble::Locked)?;
        let theirs = if is_as_quick(&bytes, &open.vault.file.kdf) { Vault::open(&bytes, &open.key).ok() } else { None };
        let Some(theirs) = theirs.filter(|theirs| is_same_root(&open.vault, theirs)) else {
            // Whatever it was before, somebody has made something else of it, and nobody takes that away.
            self.second.seen.insert(other.into(), (size, written, None));
            self.second.twins.retain(|known| known != other);
            return Ok(Some(false));
        };
        let (is_new, left) = self.gather(&theirs)?;
        // Only now: what could not be written down is tried again.
        self.second.seen.insert(other.into(), (size, written, Some(sha256(&[&bytes]))));
        if is_new {
            self.second.twins.retain(|known| known != other);
            self.second.twins.push(other.into());
            self.second.left += left;
        }
        Ok(Some(is_new))
    }

    fn gather(&mut self, theirs: &Vault) -> Result<(bool, usize)> {
        self.with_open(|keeper, path, open| {
            let before = Held::of(&open.vault.file);
            let left = gather(&mut open.vault.file, &theirs.file);
            let is_new = Held::of(&open.vault.file) != before;
            if is_new {
                keeper.keep_with(path, open, None)?;
            }
            Ok((is_new, left))
        })
    }

    /// Those out of which something has come, as long as they still lie there and nobody has said what shall become of them.
    pub fn twins(&self) -> Vec<PathBuf> {
        let is_ours = self.settings.file.as_ref() == Some(&self.second.of);
        self.second.twins.iter().filter(|path| is_ours && path.exists()).cloned().collect()
    }

    /// Of how many things the state in them lies only in the history, because they had been changed here too.
    pub fn left(&self) -> usize {
        if self.twins().is_empty() {
            0
        } else {
            self.second.left
        }
    }

    /// Everything in them is here now. They go to where a few of them are kept, or stay where they are, and nobody hears of them again. One that was written once
    /// more since, and could not come in, stays until next time. Gives back how many have gone.
    pub fn end_twins(&mut self, is_unwanted: bool) -> Result<usize> {
        if !is_unwanted {
            self.second.twins.clear();
            self.second.left = 0;
            return Ok(0);
        }
        let mut count = 0;
        let path = self.path()?;
        for twin in self.twins() {
            let is_known = |keeper: &Keeper| sum_at(&twin, SHORT).is_ok_and(|sum| sum.is_some() && sum == keeper.second.seen.get(&twin).and_then(|(.., sum)| *sum));
            if !is_known(self) && self.is_open() {
                self.look_at(&path, &twin)?;
            }
            if is_known(self) && self.put_away(&twin, SECONDS)?.is_some() {
                self.second.twins.retain(|known| *known != twin);
                count += 1;
            }
        }
        if self.second.twins.is_empty() {
            self.second.left = 0;
        }
        Ok(count)
    }

    /* ---- What leaves it, and what somebody wants to see of an older one */

    /// One of the older copies, by the time that is its name. It opens with the main password of now, with the one from just before that, or with the one that
    /// somebody has `typed`.
    pub fn copy_at(&self, when: i64, typed: Option<&Composite>) -> Result<Vault> {
        let open = self.open.as_ref().ok_or(Trouble::Locked)?;
        let (_, path) = self.copies().into_iter().find(|(name, _)| *name == when).ok_or(Trouble::NoFile)?;
        let bytes = read_file(&path)?;
        let last = retired::last(&open.vault);
        for key in std::iter::once(&open.key).chain(last.as_ref()).chain(typed) {
            match Vault::open(&bytes, key) {
                Err(Wrong::Key) => continue,
                found => return Ok(found?),
            }
        }
        Err(Trouble::Password)
    }

    /// The whole file once more, as locked as it is here, somewhere else. With `key` it is another vault, for another person.
    pub fn write_to(&self, path: &Path, other: Option<(&Vault, &Composite)>) -> Result<()> {
        let open = self.open.as_ref().ok_or(Trouble::Locked)?;
        self.is_free(path)?;
        let (vault, key) = other.unwrap_or((&open.vault, &open.key));
        put(path, &vault.file.write(key)?)
    }

    /// Something that is not locked, because another program shall read it.
    pub fn write_open(&self, path: &Path, words: &str) -> Result<()> {
        self.is_free(path)?;
        put(path, words.as_bytes())
    }

    /// Nobody writes over the locked file itself, whatever they have chosen, nor over what this program keeps beside its settings.
    fn is_free(&self, path: &Path) -> Result<()> {
        let real = |path: &Path| std::fs::canonicalize(path).ok();
        let folder = path.parent().and_then(real).ok_or(Trouble::NoFile)?;
        let is_ours = real(&self.home).is_some_and(|home| folder.starts_with(home)) || self.settings.file.as_deref().is_some_and(|own| real(own).is_some() && real(own) == real(path));
        if is_ours {
            Err(Trouble::Exists)
        } else {
            Ok(())
        }
    }

    fn keep(&mut self, path: &Path, open: &mut Open) -> Result<()> {
        self.keep_with(path, open, None)
    }

    /// Writes everything down, with another main key from then on if there is a `next` one. To lock it takes a moment, and somebody else can write the
    /// file meanwhile: then that comes in first, and it begins anew.
    fn keep_with(&mut self, path: &Path, open: &mut Open, next: Option<Composite>) -> Result<()> {
        for _ in 0..TRIES {
            self.take_in(path, open, None, None)?;
            if next.is_some() {
                open.vault.file.tree.child_mut("Meta").set("MasterKeyChanged", &time::to_file(time::now()));
            }
            open.vault.tidy();
            let key = next.as_ref().unwrap_or(&open.key).clone();
            let bytes = open.vault.file.write(&key)?;
            // Here first. The drive of the file can be slow, and whoever locks or closes does not wait for it for ever: what lies here comes back with the next
            // opening. With another main password it would not fit the file any more if that does not get there.
            if next.is_none() {
                self.set_rest(path, &bytes);
            }
            let (seen, waits) = (open.seen, self.waits());
            let put = self.lay_aside(path).and_then(|()| put_if(path, &bytes, waits, || Ok(sum_at(path, waits)? == seen)));
            if put.inspect_err(|trouble| self.note(None, trouble))? {
                (open.key, open.seen, open.is_ahead) = (key, Some(sha256(&[&bytes])), false);
                self.strange = None;
                if next.is_some() {
                    self.set_rest(path, &bytes);
                }
                return Ok(());
            }
        }
        let trouble = Trouble::Disk("somebody else writes it again and again".into());
        self.note(None, &trouble);
        Err(trouble)
    }

    pub fn copies(&self) -> Vec<(i64, PathBuf)> {
        self.all_in(COPIES)
    }

    /// Those that were damaged, or that somebody else has put there.
    pub fn others(&self) -> Vec<(i64, PathBuf)> {
        self.all_in(OTHERS)
    }

    fn all_in(&self, folder: &str) -> Vec<(i64, PathBuf)> {
        let mut all: Vec<_> = std::fs::read_dir(self.home.join(folder))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| Some((entry.path().file_stem()?.to_str()?.parse().ok()?, entry.path())))
            .collect();
        all.sort();
        all
    }

    /// The name of a new one there: when it came.
    fn new_in(&self, folder: &str) -> Result<(i64, PathBuf)> {
        let folder = self.home.join(folder);
        std::fs::create_dir_all(&folder)?;
        let mut when = time::now();
        while folder.join(format!("{when}.kdbx")).exists() {
            when += 1;
        }
        Ok((when, folder.join(format!("{when}.kdbx"))))
    }

    /// The file as it is now goes to the older ones, before a new one takes its place.
    fn lay_aside(&self, path: &Path) -> Result<()> {
        // Once is enough, also when the new one does not get there and tries again and again.
        let is_there = || self.copies().last().is_some_and(|(_, last)| sum_at(last, SHORT).is_ok_and(|last| Ok(last) == sum_at(path, self.waits())));
        if !path.exists() || is_there() {
            return Ok(());
        }
        let (when, copy) = self.new_in(COPIES)?;
        // On a full disk half of one would stay there, count as the newest, and send an older one away.
        put_if(&copy, &read(path, self.waits())?, self.waits(), || Ok(true))?;
        let all = self.copies();
        let first = when / DAY - DAYS;
        let before = self.copy_before();
        for (at, (time, copy)) in all.iter().enumerate() {
            let is_last_of_day = all.get(at + 1).is_none_or(|(next, _)| next / DAY != time / DAY);
            if at + LAST < all.len() && !(is_last_of_day && time / DAY > first) && before.as_ref() != Some(copy) {
                std::fs::remove_file(copy)?;
            }
        }
        Ok(())
    }

    /// Whatever lies in the place of ours goes elsewhere, and nothing is thrown away. It can be larger than anything that we would read. Gives back where it
    /// lies then.
    fn put_away(&self, path: &Path, folder: &str) -> Result<Option<PathBuf>> {
        let (when, mut place) = self.new_in(folder)?;
        match read(path, SHORT) {
            Err(Trouble::NoFile) => return Ok(None),
            Ok(bytes) => {
                put(&place, &bytes)?;
                if patiently(LONG, || delete_if(path, &sha256(&[&bytes])))?.is_some() {
                    return Err(Trouble::Disk("somebody else has just written it".into()));
                }
            }
            // On another disk it only gets another name.
            Err(_) => {
                let beside = path.with_file_name(format!("{} ({when}).kdbx", path.file_stem().unwrap_or_default().to_string_lossy()));
                if std::fs::rename(path, &place).is_err() {
                    std::fs::rename(path, &beside)?;
                    place = beside;
                }
            }
        }
        self.all_in(folder).iter().rev().skip(FEW).for_each(|(_, one)| drop(std::fs::remove_file(one)));
        Ok(Some(place))
    }

    /// Another password. The old one has to be right, although the file is open: somebody else could be sitting there.
    pub fn change_password(&mut self, old: &str, new: &str) -> Result<()> {
        self.change_key(&Composite::from_password(old), new, |_| {})
    }

    /// The same for whoever does not remember the old one: `old` is the key that Windows Hello has just given back. Everybody who opens the file in the next
    /// weeks hears of it, and can still get at what was there before.
    pub fn renew(&mut self, old: &Composite, new: &str) -> Result<()> {
        // The copy comes first, and the note is no earlier than its name. So whoever only has the note finds the right one, too.
        self.lay_aside(&self.path()?)?;
        let copy = self.copies().last().map(|(name, _)| *name);
        let mark = time::now().max(copy.unwrap_or(0));
        self.change_key(old, new, |vault| retired::note_renewal(vault, mark))?;
        let marks = self.open.as_ref().map(|open| retired::renewals(&open.vault)).unwrap_or_default();
        // The same as whoever takes this file anew reads out of it.
        self.settings.renewed = Some(Renewed { when: mark.min(time::now()), mark, copy, marks });
        self.keep_settings()
    }

    fn change_key(&mut self, old: &Composite, new: &str, note: impl FnOnce(&mut Vault)) -> Result<()> {
        self.with_open(|keeper, path, open| {
            if !open.key.is(old) {
                return Err(Trouble::Password);
            }
            let next = Composite::from_password(new);
            if !next.is(&open.key) {
                retired::retire(&mut open.vault, &open.key);
            }
            note(&mut open.vault);
            keeper.keep_with(path, open, Some(next))
        })?;
        // It opens with the new one only after somebody has asked for that again.
        self.settle(true)
    }
}

/// What can end by itself: somebody is just writing or replacing the file, or holds it.
fn is_brief(trouble: &Trouble) -> bool {
    matches!(trouble, Trouble::NoFile | Trouble::Disk(_) | Trouble::Damaged(_))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A program for a cloud puts a finished file into its place with one step, just when the old one is looked at and deleted.
    #[test]
    fn only_what_was_looked_at_is_deleted() {
        let folder = std::env::temp_dir().join(format!("delete-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let (path, beside) = (folder.join("old"), folder.join("beside"));
        let (old, new) = (vec![1u8; 200_000], vec![2u8; 200_000]);
        for round in 0..300u32 {
            std::fs::write(&path, &old).unwrap();
            std::fs::write(&beside, &new).unwrap();
            let said = std::thread::scope(|all| {
                let writer = all.spawn(|| {
                    (0..(round % 100) * 400).for_each(|_| std::hint::spin_loop());
                    path.exists() && std::fs::rename(&beside, &path).is_ok()
                });
                let said = delete_if(&path, &sha256(&[&old]));
                (said, writer.join().unwrap())
            });
            match said {
                (Ok(None), true) => assert_eq!(std::fs::read(&path).unwrap(), new, "nobody has said that it was there"),
                (Ok(Some(there)), true) => assert_eq!(there, new),
                (Ok(None), false) => assert!(!path.exists()),
                // Whoever holds it at that moment has to be asked again.
                (Err(_), _) => {}
                (said, has_stepped) => panic!("{} {has_stepped}", said.is_ok()),
            }
            let _ = std::fs::remove_file(&path);
            let _ = std::fs::remove_file(&beside);
        }
        let _ = std::fs::remove_dir_all(&folder);
    }
}
