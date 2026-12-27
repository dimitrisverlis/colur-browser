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

/// Somebody else opens the file, does something and writes it.
fn elsewhere(path: &Path, work: impl FnOnce(&mut Vault)) {
    let key = Composite::from_password("one");
    let mut other = Vault::open(&std::fs::read(path).unwrap(), &key).unwrap();
    work(&mut other);
    std::fs::write(path, other.file.write(&key).unwrap()).unwrap();
}

#[test]
fn a_change_from_elsewhere_survives_a_writing_that_failed() {
    let folder = Folder::new("failed");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    elsewhere(&folder.file(), |other| drop(other.add(&word(TITLE, "From the phone"))));
    let beside = folder.file().with_file_name("passwords.kdbx.new");
    std::fs::create_dir(&beside).unwrap();
    assert!(keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).is_err());
    std::fs::remove_dir(&beside).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert_eq!(there(&folder.file(), "one"), ["Bank", "From the phone", "Shop"]);
}

#[test]
fn what_only_we_have_is_kept_until_it_can_be_written() {
    let folder = Folder::new("rest");
    let mut keeper = begin(&folder);
    let before = std::fs::read(folder.file()).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    // A program that knows nothing of it puts an older file there, and holds the place meanwhile.
    std::fs::write(folder.file(), &before).unwrap();
    let beside = folder.file().with_file_name("passwords.kdbx.new");
    std::fs::create_dir(&beside).unwrap();
    assert!(keeper.look().is_err());
    assert!(keeper.is_ahead());
    keeper.lock();
    assert_eq!(there(&folder.file(), "one"), Vec::<String>::new());
    // Also after everything was closed.
    let mut next = Keeper::new(&folder.home());
    next.unlock(Composite::from_password("one")).unwrap();
    assert_eq!(next.vault().unwrap().items().len(), 1);
    assert!(next.look().is_err(), "it is still held");
    std::fs::remove_dir(&beside).unwrap();
    next.look().unwrap();
    assert!(!next.is_ahead());
    assert_eq!(there(&folder.file(), "one"), ["Shop"]);
    assert!(!std::fs::read_dir(folder.home()).unwrap().flatten().any(|one| one.file_name().to_string_lossy().starts_with("rest-")));
}

#[test]
fn somebody_who_writes_while_ours_is_being_locked_loses_nothing() {
    let folder = Folder::new("while");
    let mut keeper = Keeper::new(&folder.home());
    // With the usual work, which takes a moment.
    keeper.create(&folder.file(), "one", "Passwords").unwrap();
    let path = folder.file();
    for round in 0..4 {
        let (tell, hear) = std::sync::mpsc::channel();
        let there = path.clone();
        let other = std::thread::spawn(move || {
            hear.recv().unwrap();
            std::thread::sleep(std::time::Duration::from_millis(20 + 25 * round));
            elsewhere(&there, |other| drop(other.add(&word(TITLE, &format!("There {round}")))));
        });
        keeper
            .change(|vault| {
                tell.send(()).unwrap();
                vault.add(&word(TITLE, &format!("Here {round}")))
            })
            .unwrap();
        other.join().unwrap();
        keeper.look().unwrap();
    }
    let all = there(&path, "one");
    for round in 0..4 {
        assert!(all.contains(&format!("Here {round}")) && all.contains(&format!("There {round}")), "{all:?}");
    }
}

#[test]
fn a_file_that_is_too_large_is_not_even_read() {
    let folder = Folder::new("large");
    let keeper = begin(&folder);
    let file = std::fs::File::create(folder.0.join("large.kdbx")).unwrap();
    file.set_len(200 << 20).unwrap();
    assert_eq!(keys::keeper::read_file(&folder.0.join("large.kdbx")), Err(Trouble::TooLarge));
    drop(keeper);
}

/// A phone that knows only the state from which it began, and writes over whatever lies there.
fn on_the_phone(from: &[u8], path: &Path, work: impl FnOnce(&mut Vault)) {
    let key = Composite::from_password("one");
    let mut vault = Vault::open(from, &key).unwrap();
    work(&mut vault);
    std::fs::write(path, vault.file.write(&key).unwrap()).unwrap();
}

#[test]
fn what_lost_against_a_later_change_is_still_there_after_locking() {
    let folder = Folder::new("later");
    let mut keeper = begin(&folder);
    keys::time::stop_at(Some(1_800_000_000));
    let (id, other) = keeper.change(|vault| (vault.add(&word(PASSWORD, "at first")), vault.add(&word(TITLE, "to be deleted")))).unwrap();
    let first = std::fs::read(folder.file()).unwrap();
    keys::time::stop_at(Some(1_800_000_010));
    keeper.change(|vault| (vault.change(&id, &word(PASSWORD, "from here")), vault.erase(&other))).unwrap();
    // The phone changes the same thing a little later, and has not heard of any of this.
    keys::time::stop_at(Some(1_800_000_020));
    on_the_phone(&first, &folder.file(), |vault| assert!(vault.change(&id, &word(PASSWORD, "from the phone"))));
    assert_eq!(keeper.look(), Ok(true));
    keeper.lock();
    keeper.unlock(Composite::from_password("one")).unwrap();
    let vault = keeper.vault().unwrap();
    assert_eq!(vault.fields(&id).unwrap()[PASSWORD].value, "from the phone");
    let earlier: Vec<_> = vault.earlier(&id).iter().map(|(_, fields)| fields[PASSWORD].value.clone()).collect();
    assert_eq!(earlier, ["from here", "at first"]);
    assert!(vault.items().iter().all(|item| item.id != other), "what was deleted for good stays away");
    // And then there is nothing left to say.
    let written = std::fs::read(folder.file()).unwrap();
    assert_eq!(keeper.look(), Ok(false));
    assert_eq!(std::fs::read(folder.file()).unwrap(), written);
    keys::time::stop_at(None);
}

#[test]
fn it_goes_to_another_folder_and_takes_everything_along() {
    let folder = Folder::new("moves");
    let mut keeper = begin(&folder);
    let there_ = folder.0.join("Drive").join("Κωδικοί.kdbx");
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    // The folder is not made for anybody who has only typed a wrong name.
    assert_eq!(keeper.move_to(&there_), Err(Trouble::NoFile));
    std::fs::create_dir_all(there_.parent().unwrap()).unwrap();
    std::fs::write(&there_, "somebody else's").unwrap();
    assert_eq!(keeper.move_to(&there_), Err(Trouble::Exists));
    assert_eq!(std::fs::read(&there_).unwrap(), b"somebody else's");
    std::fs::remove_file(&there_).unwrap();
    // A phone has written into the old one at the last moment.
    on_the_phone(&std::fs::read(folder.file()).unwrap(), &folder.file(), |vault| drop(vault.add(&word(TITLE, "From the phone"))));
    keeper.move_to(&there_).unwrap();
    assert!(!folder.file().exists());
    assert_eq!(there(&there_, "one"), ["From the phone", "Shop"]);
    keeper.change(|vault| vault.add(&word(TITLE, "Later"))).unwrap();
    assert_eq!(there(&there_, "one").len(), 3);
    keeper.lock();
    assert_eq!(keeper.move_to(&folder.file()), Err(Trouble::Locked));
    let mut again = Keeper::new(&folder.home());
    again.unlock(Composite::from_password("one")).unwrap();
    assert_eq!(again.settings.file.as_deref(), Some(there_.as_path()));
}

#[test]
fn a_file_that_is_too_heavy_for_a_phone_gets_lighter_once() {
    let folder = Folder::new("light");
    let mut keeper = begin(&folder);
    let id = keeper.change(|vault| {
        vault.file.kdf = Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 2, memory: 64 << 20, turns: 2, secret: vec![], note: vec![] };
        vault.add(&word(TITLE, "Shop"))
    });
    assert!(id.is_ok());
    assert_eq!((keeper.lighten(), keeper.lighten()), (Ok(true), Ok(false)));
    let kdf = Vault::open(&std::fs::read(folder.file()).unwrap(), &Composite::from_password("one")).unwrap().file.kdf;
    assert!(matches!(kdf, Kdf::Argon2 { memory, turns: 8, .. } if memory == 32 << 20));
    assert_eq!(there(&folder.file(), "one"), ["Shop"]);
}
