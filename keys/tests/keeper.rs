//! The file on the disk: opened, changed, locked, changed by somebody else meanwhile, and what happens when it cannot be written.

use keys::kdbx::{Composite, Kdf};
use keys::keeper::{Keeper, Trouble};
use keys::vault::{Change, Field, Vault, PASSWORD, TITLE};
use std::path::{Path, PathBuf};

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let folder = std::env::temp_dir().join(format!("keeper-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        Folder(folder)
    }
    fn home(&self) -> PathBuf {
        self.0.join("home")
    }
    fn file(&self) -> PathBuf {
        self.0.join("Κωδικοί").join("passwords.kdbx")
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn word(name: &str, value: &str) -> Change {
    Change { fields: [(name.to_string(), Field { value: value.into(), is_secret: name == PASSWORD })].into(), ..Change::default() }
}

/// With as little work as there can be, so that a test does not wait.
fn begin(folder: &Folder) -> Keeper {
    let mut keeper = Keeper::new(&folder.home());
    assert!(!keeper.has_file() && keeper.unlock(Composite::from_password("a")) == Err(Trouble::NoFile));
    keeper.create(&folder.file(), "one", "Passwords").unwrap();
    quicken(&folder.file(), "one");
    keeper.unlock(Composite::from_password("one")).unwrap();
    keeper
}

fn quicken(path: &Path, password: &str) {
    let key = Composite::from_password(password);
    let mut vault = Vault::open(&std::fs::read(path).unwrap(), &key).unwrap();
    vault.file.kdf = Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] };
    std::fs::write(path, vault.file.write(&key).unwrap()).unwrap();
}

fn there(path: &Path, password: &str) -> Vec<String> {
    let mut all: Vec<_> =
        Vault::open(&std::fs::read(path).unwrap(), &Composite::from_password(password)).unwrap().items().into_iter().map(|item| item.title).collect();
    all.sort();
    all
}

#[test]
fn it_opens_locks_and_remembers_where_the_file_is() {
    let folder = Folder::new("opens");
    let mut keeper = begin(&folder);
    assert_eq!(keeper.create(&folder.file(), "two", "Passwords"), Err(Trouble::Exists));
    let id = keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    keeper.lock();
    assert!(!keeper.is_open() && keeper.has_file());
    assert_eq!(keeper.vault().err(), Some(Trouble::Locked));
    assert_eq!(keeper.change(|_| ()), Err(Trouble::Locked));
    let mut next = Keeper::new(&folder.home());
    assert_eq!(next.unlock(Composite::from_password("two")), Err(Trouble::Password));
    next.unlock(Composite::from_password("one")).unwrap();
    assert_eq!(next.vault().unwrap().items()[0].id, id);
}

#[test]
fn what_cannot_be_written_has_not_happened() {
    let folder = Folder::new("disk");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    let before = std::fs::read(folder.file()).unwrap();
    // A folder lies where the new file has to be written first.
    let beside = folder.file().with_file_name("passwords.kdbx.new");
    std::fs::create_dir(&beside).unwrap();
    assert!(matches!(keeper.change(|vault| vault.add(&word(TITLE, "Bank"))), Err(Trouble::Disk(_))));
    assert_eq!(keeper.vault().unwrap().items().len(), 1);
    assert_eq!(std::fs::read(folder.file()).unwrap(), before);
    std::fs::remove_dir(&beside).unwrap();
    // The light went out while it was written: half a file lies beside the good one.
    std::fs::write(&beside, &before[..100]).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert_eq!((there(&folder.file(), "one"), beside.exists()), (vec!["Bank".to_string(), "Shop".into()], false));
}

#[test]
fn what_somebody_else_has_changed_comes_in_and_nothing_goes() {
    let folder = Folder::new("else");
    let mut keeper = begin(&folder);
    let shop = keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    assert!(!keeper.look().unwrap(), "our own change is nothing new");
    let key = Composite::from_password("one");
    let elsewhere = |work: &dyn Fn(&mut Vault)| {
        let mut other = Vault::open(&std::fs::read(folder.file()).unwrap(), &key).unwrap();
        work(&mut other);
        std::fs::write(folder.file(), other.file.write(&key).unwrap()).unwrap();
    };
    elsewhere(&|other| {
        other.add(&word(TITLE, "From the phone"));
    });
    assert!(keeper.look().unwrap());
    // Without having looked: both changes are there afterwards.
    elsewhere(&|other| {
        other.change(&shop, &word(PASSWORD, "changed there"));
    });
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert_eq!(there(&folder.file(), "one"), ["Bank", "From the phone", "Shop"]);
    assert_eq!(keeper.vault().unwrap().fields(&shop).unwrap()[PASSWORD].value, "changed there");
    // An older file put in the place of ours takes nothing away.
    let (_, old) = keeper.copies().remove(0);
    std::fs::copy(old, folder.file()).unwrap();
    keeper.look().unwrap();
    assert_eq!(there(&folder.file(), "one"), ["Bank", "From the phone", "Shop"]);
    // Somebody has deleted it. The next change brings it back.
    std::fs::remove_file(folder.file()).unwrap();
    assert!(!keeper.look().unwrap());
    keeper.change(|vault| vault.add(&word(TITLE, "Last"))).unwrap();
    assert_eq!(there(&folder.file(), "one").len(), 4);
}

#[test]
fn another_password_opens_it_from_then_on() {
    let folder = Folder::new("password");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    assert_eq!(keeper.change_password("wrong", "two"), Err(Trouble::Password));
    keeper.change_password("one", "two").unwrap();
    assert_eq!(there(&folder.file(), "two"), ["Shop"]);
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert_eq!(there(&folder.file(), "two").len(), 2);
    // Somebody has changed it on another computer. What lies there is not touched.
    let mut other = Keeper::new(&folder.0.join("other"));
    other.take(&folder.file(), Composite::from_password("two")).unwrap();
    other.change_password("two", "three").unwrap();
    assert_eq!(keeper.look(), Err(Trouble::OtherPassword));
    assert_eq!(keeper.change(|vault| vault.add(&word(TITLE, "Lost"))), Err(Trouble::OtherPassword));
    assert_eq!(there(&folder.file(), "three").len(), 2);
}

#[test]
fn the_last_ones_stay_and_not_all() {
    let folder = Folder::new("copies");
    let mut keeper = begin(&folder);
    let day = 86_400;
    let mut now = 1_700_000_000;
    for number in 0..60 {
        now += if number % 2 == 0 { day } else { 60 };
        keys::time::stop_at(Some(now));
        keeper.change(|vault| vault.add(&word(TITLE, &format!("{number}")))).unwrap();
    }
    keys::time::stop_at(None);
    let days: Vec<_> = keeper.copies().iter().map(|(when, _)| (now / day - when / day, when % day)).collect();
    assert!(days.len() < 40, "{}", days.len());
    assert_eq!(days.iter().filter(|(ago, _)| *ago < 5).count(), 10, "of the last days all of them");
    assert!(days.iter().all(|(ago, _)| *ago < 30));
    assert_eq!(days.iter().map(|(ago, _)| ago).collect::<std::collections::BTreeSet<_>>().len(), 30, "one of every day");
}
