//! The file on the disk: opened, changed, locked, changed by somebody else meanwhile, and what happens when it cannot be written.

use base64::prelude::*;
use keys::kdbx::{Composite, Element, Kdf};
use keys::keeper::{Keeper, Keys, Trouble, Whose};
use keys::time;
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
    assert!(!keeper.has_file() && keeper.unlock(Composite::from_password("a"), None, None) == Err(Trouble::NoFile));
    keeper.create(&folder.file(), "one", "Passwords").unwrap();
    quicken(&folder.file(), "one");
    keeper.unlock(Composite::from_password("one"), None, None).unwrap();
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
    assert_eq!(next.unlock(Composite::from_password("two"), None, None), Err(Trouble::Password));
    next.unlock(Composite::from_password("one"), None, None).unwrap();
    assert_eq!(next.vault().unwrap().items()[0].id, id);
}

/// The lines of the settings and of what we had last, and nothing else, lie beside it.
fn rest_path(folder: &Folder) -> PathBuf {
    let mut all = std::fs::read_dir(folder.home()).unwrap().flatten().map(|one| one.path()).filter(|one| one.file_name().unwrap().to_string_lossy().starts_with("rest-"));
    let one = all.next().unwrap();
    assert!(all.next().is_none());
    one
}

#[test]
fn what_cannot_be_written_waits_here_and_what_cannot_be_kept_at_all_has_not_happened() {
    let folder = Folder::new("disk");
    let mut keeper = begin(&folder);
    time::stop_at(Some(1_800_000_000));
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    let before = std::fs::read(folder.file()).unwrap();
    // A folder lies where the new file has to be written first.
    let beside = folder.file().with_file_name("passwords.kdbx.new");
    std::fs::create_dir(&beside).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert_eq!(std::fs::read(folder.file()).unwrap(), before);
    assert!(keeper.is_ahead() && keeper.is_waiting() && keeper.trouble().is_none(), "a moment later it can be right again");
    // What we had last cannot be written either.
    let rest_beside = PathBuf::from(format!("{}.new", rest_path(&folder).display()));
    std::fs::create_dir(&rest_beside).unwrap();
    assert!(matches!(keeper.change(|vault| vault.add(&word(TITLE, "Lost"))), Err(Trouble::Disk(_))));
    assert_eq!(keeper.vault().unwrap().items().len(), 2);
    std::fs::remove_dir(&rest_beside).unwrap();
    // It goes on like that, and somebody has to hear of it, but not again and again.
    time::stop_at(Some(1_800_000_013));
    assert_eq!((keeper.look(None), keeper.look(None)), (Ok(true), Ok(false)));
    assert!(matches!(keeper.trouble(), Some(Trouble::Disk(_))) && !keeper.is_waiting());
    time::stop_at(Some(1_800_000_050));
    assert!(keeper.is_waiting());
    assert_eq!(copies_like(&keeper, &before), 1, "once is enough");
    std::fs::remove_dir(&beside).unwrap();
    // The light went out while it was written: half a file lies beside the good one.
    std::fs::write(&beside, &before[..100]).unwrap();
    assert_eq!(keeper.look(None), Ok(true));
    assert!(keeper.trouble().is_none() && !keeper.is_ahead());
    assert_eq!((there(&folder.file(), "one"), beside.exists()), (vec!["Bank".to_string(), "Shop".into()], false));
    time::stop_at(None);
}

#[test]
fn what_somebody_else_has_changed_comes_in_and_nothing_goes() {
    let folder = Folder::new("else");
    let mut keeper = begin(&folder);
    let shop = keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    assert!(!keeper.look(None).unwrap(), "our own change is nothing new");
    let key = Composite::from_password("one");
    let elsewhere = |work: &dyn Fn(&mut Vault)| {
        let mut other = Vault::open(&std::fs::read(folder.file()).unwrap(), &key).unwrap();
        work(&mut other);
        std::fs::write(folder.file(), other.file.write(&key).unwrap()).unwrap();
    };
    elsewhere(&|other| {
        other.add(&word(TITLE, "From the phone"));
    });
    assert!(keeper.look(None).unwrap());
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
    keeper.look(None).unwrap();
    assert_eq!(there(&folder.file(), "one"), ["Bank", "From the phone", "Shop"]);
}

/// It has gone from its place. Somebody can have deleted it, or have put it elsewhere on another computer, and then the program of a cloud takes it away
/// here, too. Nobody can tell which of the two, so ours does not come back there by itself.
#[test]
fn somebody_is_asked_when_the_file_has_gone() {
    let folder = Folder::new("gone");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    let whole = std::fs::read(folder.file()).unwrap();
    time::stop_at(Some(1_800_000_000));
    std::fs::remove_file(folder.file()).unwrap();
    assert_eq!(keeper.look(None), Ok(false), "somebody can be just putting another one there");
    keeper.change(|vault| vault.add(&word(TITLE, "Later"))).unwrap();
    assert!(!folder.file().exists() && keeper.trouble().is_none());
    // It is there again.
    std::fs::write(folder.file(), &whole).unwrap();
    keeper.look(None).unwrap();
    assert!(keeper.trouble().is_none());
    assert_eq!(there(&folder.file(), "one"), ["Later", "Shop"]);
    std::fs::remove_file(folder.file()).unwrap();
    keeper.look(None).unwrap();
    time::stop_at(Some(1_800_000_013));
    assert_eq!(keeper.look(None), Ok(true));
    assert_eq!(keeper.trouble(), Some(&Trouble::NoFile));
    // Nobody is locked out by that, and whatever they save is kept.
    keeper.lock();
    assert_eq!(keeper.unlock(key("two"), None, None), Err(Trouble::Password));
    keeper.unlock(key("one"), None, None).unwrap();
    assert_eq!(keeper.trouble(), Some(&Trouble::NoFile));
    keeper.change(|vault| vault.add(&word(TITLE, "Offline"))).unwrap();
    assert!(!folder.file().exists());
    keeper.lock();
    keeper.unlock(key("one"), None, None).unwrap();
    assert_eq!(keeper.move_to(&folder.0.join("moved.kdbx")), Err(Trouble::NoFile));

    // They say that it shall be there again, also when the whole folder has gone.
    let _ = std::fs::remove_dir_all(folder.file().parent().unwrap());
    keeper.restore(None, None).unwrap();
    assert!(keeper.trouble().is_none() && !keeper.is_ahead());
    assert_eq!(there(&folder.file(), "one"), ["Later", "Offline", "Shop"]);

    // Or that it lies somewhere else now, where the other computer has written since.
    let elsewhere_ = folder.0.join("elsewhere.kdbx");
    std::fs::rename(folder.file(), &elsewhere_).unwrap();
    elsewhere(&elsewhere_, |other| drop(other.add(&word(TITLE, "From there"))));
    keeper.change(|vault| vault.add(&word(TITLE, "From here"))).unwrap();
    assert_eq!(keeper.follow_to(&folder.0.join("nothing.kdbx"), None), Err(Trouble::NoFile));
    std::fs::write(folder.0.join("another.kdbx"), stranger("Another", "two")).unwrap();
    assert_eq!(keeper.follow_to(&folder.0.join("another.kdbx"), None), Err(Trouble::OtherPassword));
    assert_eq!(keeper.follow_to(&folder.0.join("another.kdbx"), Some(&key("two"))), Err(Trouble::Stranger));
    assert_eq!(keeper.settings.file.as_deref(), Some(folder.file().as_path()));
    keeper.follow_to(&elsewhere_, None).unwrap();
    assert_eq!(there(&elsewhere_, "one"), ["From here", "From there", "Later", "Offline", "Shop"]);
    assert!(keeper.trouble().is_none() && !folder.file().exists());
    assert_eq!(std::fs::read(rest_path(&folder)).unwrap(), std::fs::read(&elsewhere_).unwrap());
    let mut next = Keeper::new(&folder.home());
    next.unlock(key("one"), None, None).unwrap();
    assert_eq!(next.vault().unwrap().items().len(), 5);
    time::stop_at(None);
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
    assert_eq!((keeper.look(None), keeper.trouble()), (Ok(true), Some(&Trouble::OtherPassword)));
    // Whatever somebody saves here meanwhile stays here, and goes there when they have typed the new one.
    keeper.change(|vault| vault.add(&word(TITLE, "Saved here"))).unwrap();
    assert_eq!((keeper.look(None), keeper.is_waiting()), (Ok(false), false));
    assert_eq!(there(&folder.file(), "three").len(), 2);
    assert_eq!(keeper.change_password("two", "four"), Err(Trouble::OtherPassword));
    keeper.lock();
    assert_eq!(keeper.unlock(key("two"), None, None), Err(Trouble::OtherPassword));
    keeper.unlock(key("three"), None, None).unwrap();
    keeper.look(None).unwrap();
    assert_eq!(there(&folder.file(), "three"), ["Bank", "Saved here", "Shop"]);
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
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    std::fs::remove_dir(&beside).unwrap();
    keeper.look(None).unwrap();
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
    keeper.look(None).unwrap();
    assert!(keeper.is_ahead());
    keeper.lock();
    assert_eq!(there(&folder.file(), "one"), Vec::<String>::new());
    // Also after everything was closed.
    let mut next = Keeper::new(&folder.home());
    next.unlock(Composite::from_password("one"), None, None).unwrap();
    assert_eq!(next.vault().unwrap().items().len(), 1);
    next.look(None).unwrap();
    assert!(next.is_ahead(), "it is still held");
    std::fs::remove_dir(&beside).unwrap();
    next.look(None).unwrap();
    assert!(!next.is_ahead());
    assert_eq!(there(&folder.file(), "one"), ["Shop"]);
    assert_eq!(rest_of(&folder), std::fs::read(folder.file()).unwrap(), "what we had last is what lies there");
    // What a phone has written is what we have, too, although nothing had to be written for that.
    elsewhere(&folder.file(), |other| drop(other.add(&word(TITLE, "From the phone"))));
    assert_eq!(next.look(None), Ok(true));
    assert_eq!(rest_of(&folder), std::fs::read(folder.file()).unwrap());
}

/// What lies beside the settings for a time when the file is not what it was.
fn rest_of(folder: &Folder) -> Vec<u8> {
    std::fs::read(rest_path(folder)).unwrap()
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
        keeper.look(None).unwrap();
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
    assert_eq!(keeper.look(None), Ok(true));
    keeper.lock();
    keeper.unlock(Composite::from_password("one"), None, None).unwrap();
    let vault = keeper.vault().unwrap();
    assert_eq!(vault.fields(&id).unwrap()[PASSWORD].value, "from the phone");
    let earlier: Vec<_> = vault.earlier(&id).iter().map(|(_, fields)| fields[PASSWORD].value.clone()).collect();
    assert_eq!(earlier, ["from here", "at first"]);
    assert!(vault.items().iter().all(|item| item.id != other), "what was deleted for good stays away");
    // And then there is nothing left to say.
    let written = std::fs::read(folder.file()).unwrap();
    assert_eq!(keeper.look(None), Ok(false));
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
    again.unlock(Composite::from_password("one"), None, None).unwrap();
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

fn key(words: &str) -> Composite {
    Composite::from_password(words)
}

fn quick() -> Kdf {
    Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] }
}

/// A file that somebody else has made, with one thing in it.
fn stranger(title: &str, password: &str) -> Vec<u8> {
    let mut vault = Vault::new("Passwords");
    vault.file.kdf = quick();
    vault.add(&word(TITLE, title));
    vault.file.write(&key(password)).unwrap()
}

/// How many of the older copies are exactly this.
fn copies_like(keeper: &Keeper, bytes: &[u8]) -> usize {
    keeper.copies().iter().filter(|(_, path)| std::fs::read(path).unwrap() == bytes).count()
}

/// The file lies in a folder that Dropbox or OneDrive keep up to date. A laptop saves something without the internet and is closed. Then the program
/// of the cloud puts the state of the other computer in its place, and that of the laptop beside it under a name of which nobody here knows.
#[test]
fn what_was_saved_without_the_internet_comes_back_into_the_file() {
    let folder = Folder::new("conflict");
    let mut laptop = begin(&folder);
    let there_ = folder.0.join("desktop.kdbx");
    std::fs::copy(folder.file(), &there_).unwrap();
    let mut desktop = Keeper::new(&folder.0.join("home of the desktop"));
    desktop.take(&there_, key("one")).unwrap();
    laptop.change(|vault| vault.add(&word(TITLE, "On the train"))).unwrap();
    laptop.lock();
    desktop.change(|vault| vault.add(&word(TITLE, "At home"))).unwrap();
    std::fs::copy(&there_, folder.file()).unwrap();
    // Also when the program was closed meanwhile.
    let mut laptop = Keeper::new(&folder.home());
    laptop.unlock(key("one"), None, None).unwrap();
    assert!(laptop.is_ahead());
    laptop.look(None).unwrap();
    assert_eq!(there(&folder.file(), "one"), ["At home", "On the train"]);
    assert_eq!(rest_of(&folder), std::fs::read(folder.file()).unwrap());
}

/// Whoever can write into that folder, or into the cloud, but does not know the main password, could put a file of their own there, locked with a
/// password that they know and that this person has used elsewhere. Then everything that is saved later would be theirs, too.
#[test]
fn nobody_can_put_their_own_file_in_the_place_of_ours() {
    let folder = Folder::new("stranger");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    keeper.lock();
    let theirs = stranger("Theirs", "maria1985");
    std::fs::write(folder.file(), &theirs).unwrap();
    assert_eq!(keeper.unlock(key("something else"), None, None), Err(Trouble::Password));
    assert_eq!(keeper.unlock(key("one"), None, None), Err(Trouble::OtherPassword), "it was right until now");
    assert_eq!(keeper.unlock(key("maria1985"), None, None), Err(Trouble::Stranger));
    assert!(!keeper.is_open());
    // Somebody says that this is none of theirs, and gets back what they had.
    assert_eq!(keeper.restore(Some(key("maria1985")), None), Err(Trouble::Password));
    keeper.restore(Some(key("one")), None).unwrap();
    assert!(keeper.is_open());
    assert_eq!(there(&folder.file(), "one"), ["Bank"]);
    let kept = |keeper: &Keeper| keeper.others().iter().filter(|(_, path)| std::fs::read(path).unwrap() == theirs).count();
    assert_eq!((kept(&keeper), copies_like(&keeper, &theirs)), (1, 0), "it is not thrown away either");

    // Or they have changed it themselves, with another program.
    keeper.lock();
    let before = std::fs::read(folder.file()).unwrap();
    std::fs::write(folder.file(), &theirs).unwrap();
    keeper.unlock(key("maria1985"), Some(Whose::Theirs), None).unwrap();
    assert_eq!(keeper.vault().unwrap().items().len(), 1);
    assert!(copies_like(&keeper, &before) > 0);
    keeper.lock();
    keeper.unlock(key("maria1985"), None, None).unwrap();
    // Nobody is asked about a file that somebody has just chosen.
    let mine = folder.0.join("another.kdbx");
    std::fs::write(&mine, stranger("Another", "two")).unwrap();
    keeper.take(&mine, key("two")).unwrap();
    std::fs::remove_file(folder.file()).unwrap();
    keeper.create(&folder.file(), "three", "Passwords").unwrap();
    keeper.lock();
    keeper.unlock(key("three"), None, None).unwrap();
}

#[test]
fn a_main_password_from_our_other_computer_needs_no_question() {
    for changes in [1, 2] {
        let folder = Folder::new(&format!("successor-{changes}"));
        let mut here = begin(&folder);
        here.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
        // The other computer has not heard of this one yet.
        let first = std::fs::read(folder.file()).unwrap();
        here.change(|vault| vault.add(&word(TITLE, "Only here"))).unwrap();
        here.lock();
        let elsewhere = folder.0.join("there.kdbx");
        std::fs::write(&elsewhere, &first).unwrap();
        let mut there_ = Keeper::new(&folder.0.join("home of the other one"));
        there_.take(&elsewhere, key("one")).unwrap();
        there_.change_password("one", "two").unwrap();
        if changes == 2 {
            there_.change_password("two", "three").unwrap();
        }
        std::fs::copy(&elsewhere, folder.file()).unwrap();
        assert_eq!(here.unlock(key("one"), None, None), Err(Trouble::OtherPassword));
        let now = ["two", "three"][changes - 1];
        // Of all main passwords before the last one the file does not say enough to open anything with them.
        if changes == 2 {
            assert_eq!(here.unlock(key(now), None, None), Err(Trouble::Stranger));
            assert_eq!(here.unlock(key(now), Some(Whose::Theirs), Some(&key("two"))), Err(Trouble::Password));
        }
        here.unlock(key(now), Some(Whose::Theirs).filter(|_| changes == 2), Some(&key("one")).filter(|_| changes == 2)).unwrap();
        here.look(None).unwrap();
        assert_eq!(there(&folder.file(), now), ["Only here", "Shop"]);
    }
}

/// They have changed it with KeePass, which does not write down which one it was before, and this computer had something that did not lie in the file.
#[test]
fn what_only_we_had_comes_along_with_the_password_from_before() {
    for knows in [true, false] {
        let folder = Folder::new(&format!("before-{knows}"));
        let mut keeper = begin(&folder);
        keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
        let other = Vault::open(&std::fs::read(folder.file()).unwrap(), &key("one")).unwrap();
        keeper.change(|vault| vault.add(&word(TITLE, "On the train"))).unwrap();
        keeper.lock();
        std::fs::write(folder.file(), other.file.write(&key("two")).unwrap()).unwrap();
        assert_eq!(keeper.unlock(key("two"), None, None), Err(Trouble::Stranger));
        let before = std::fs::read(rest_path(&folder)).unwrap();
        keeper.unlock(key("two"), Some(Whose::Theirs), Some(&key("one")).filter(|_| knows)).unwrap();
        keeper.look(None).unwrap();
        assert_eq!(there(&folder.file(), "two"), if knows { vec!["On the train", "Shop"] } else { vec!["Shop"] });
        assert_eq!(copies_like(&keeper, &before), usize::from(!knows), "it is not thrown away");
        // Another computer that has only the old one hears that this one counts.
        if knows {
            let mut there_ = Keeper::new(&folder.0.join("home of the other one"));
            let elsewhere = folder.0.join("there.kdbx");
            std::fs::write(&elsewhere, &before).unwrap();
            there_.take(&elsewhere, key("one")).unwrap();
            there_.meet(&std::fs::read(folder.file()).unwrap(), Some(&key("two")), None).unwrap();
            assert!(there_.key().unwrap().is(&key("two")));
        }
    }
}

#[test]
fn a_damaged_file_is_mended() {
    let folder = Folder::new("damaged");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    let good = keeper.copies().len();
    let whole = std::fs::read(folder.file()).unwrap();
    for (at, (name, damaged)) in [("nothing", vec![]), ("half", whole[..whole.len() / 2].to_vec()), ("something else", vec![7; 5000])].into_iter().enumerate() {
        for is_locked in [true, false] {
            let begin = 1_800_000_000 + 1000 * at as i64 + if is_locked { 0 } else { 500 };
            time::stop_at(Some(begin));
            keeper.lock();
            if is_locked {
                std::fs::write(folder.file(), &damaged).unwrap();
                assert!(keeper.unlock(key("two"), None, None).is_err(), "{name}");
            }
            keeper.unlock(key("one"), None, None).unwrap();
            assert_eq!(keeper.vault().unwrap().items().len(), 1);
            if !is_locked {
                std::fs::write(folder.file(), &damaged).unwrap();
            }
            // Somebody can be just writing it, so it has to stay like that for a while.
            for wait in [0, 5, 10] {
                time::stop_at(Some(begin + wait));
                assert_eq!((keeper.look(None), keeper.trouble(), keeper.is_mended(), keeper.is_waiting()), (Ok(false), None, false, true), "{name}");
            }
            assert_eq!(std::fs::read(folder.file()).unwrap(), damaged);
            time::stop_at(Some(begin + 13));
            assert_eq!(keeper.look(None), Ok(true), "{name}");
            assert!(keeper.is_mended() && !keeper.is_waiting());
            assert_eq!(there(&folder.file(), "one"), ["Shop"], "{name}");
        }
        assert_eq!(keeper.others().iter().filter(|(_, path)| std::fs::read(path).unwrap() == damaged).count(), 2);
        // Next time nobody hears of it any more.
        keeper.lock();
        keeper.unlock(key("one"), None, None).unwrap();
        assert!(!keeper.is_mended());
    }
    assert_eq!(keeper.others().len(), 5, "only the last ones");
    assert!(keeper.copies().len() >= good && keeper.copies().iter().all(|(_, path)| there(path, "one").len() < 2), "the good copies are not pushed out by these");
    time::stop_at(None);
}

/// A phone writes its state into the folder, slowly, while somebody opens their passwords here.
#[test]
fn what_somebody_is_just_writing_is_waited_for() {
    let folder = Folder::new("slowly");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    let mut phone = Vault::open(&std::fs::read(folder.file()).unwrap(), &key("one")).unwrap();
    phone.add(&word(TITLE, "From the phone"));
    let bytes = phone.file.write(&key("one")).unwrap();
    keeper.lock();
    std::fs::write(folder.file(), &bytes[..bytes.len() / 2]).unwrap();
    keeper.unlock(key("one"), None, None).unwrap();
    assert_eq!(keeper.vault().unwrap().items().len(), 1, "with what was here last");
    // Something new can come in here meanwhile.
    keeper.change(|vault| vault.add(&word(TITLE, "New here"))).unwrap();
    std::fs::write(folder.file(), &bytes).unwrap();
    assert_eq!(keeper.look(None), Ok(true));
    assert!(!keeper.is_mended());
    assert_eq!(there(&folder.file(), "one"), ["From the phone", "New here", "Shop"]);
}

/// Whoever can write into the folder does one of these while the passwords are locked or open. Nobody is locked out, nothing that they save gets lost, and
/// they hear of it.
#[test]
fn nobody_is_locked_out() {
    let from_the_future = [&0x9AA2_D903_u32.to_le_bytes()[..], &0xB54B_FB67_u32.to_le_bytes(), &[0, 0, 5, 0]].concat();
    let large = |path: &Path| std::fs::File::create(path).unwrap().set_len((128 << 20) + 1).unwrap();
    type Act<'a> = (&'a str, &'a dyn Fn(&Path), Trouble);
    let acts: [Act; 4] = [
        ("deleted", &|path| std::fs::remove_file(path).unwrap(), Trouble::NoFile),
        ("newer", &|path| std::fs::write(path, &from_the_future).unwrap(), Trouble::Newer(String::new())),
        ("large", &large, Trouble::TooLarge),
        ("a folder", &|path| (std::fs::remove_file(path).unwrap(), std::fs::create_dir(path).unwrap()).1, Trouble::Disk(String::new())),
    ];
    for (name, act, trouble) in acts {
        for is_locked in [true, false] {
            let folder = Folder::new(&format!("out-{name}-{is_locked}"));
            let mut keeper = begin(&folder);
            keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
            time::stop_at(Some(1_800_000_000));
            if is_locked {
                keeper.lock();
            }
            act(&folder.file());
            if is_locked {
                assert_eq!(keeper.unlock(key("two"), None, None), Err(Trouble::Password), "{name}");
                keeper.unlock(key("one"), None, None).unwrap();
            } else {
                keeper.look(None).unwrap();
                time::stop_at(Some(1_800_000_013));
                keeper.look(None).unwrap();
            }
            let kind = |trouble: &Trouble| std::mem::discriminant(trouble);
            assert_eq!(keeper.trouble().map(kind), Some(kind(&trouble)), "{name}, locked: {is_locked}");
            keeper.change(|vault| vault.add(&word(TITLE, "New"))).unwrap();
            keeper.lock();
            // It opens again as often as somebody wants, and they put theirs back.
            keeper.unlock(key("one"), None, None).unwrap();
            assert_eq!(keeper.vault().unwrap().items().len(), 2, "{name}");
            assert_eq!(keeper.trouble().map(kind), Some(kind(&trouble)), "{name}");
            keeper.restore(None, None).unwrap();
            assert_eq!((keeper.trouble(), there(&folder.file(), "one")), (None, vec!["New".to_string(), "Shop".into()]), "{name}");
            keeper.lock();
            keeper.unlock(key("one"), None, None).unwrap();
            assert!(keeper.trouble().is_none());
        }
    }
    time::stop_at(None);
}

/// The main password was changed because somebody knows the old one. They put an older file into the folder, and the person types the old one by habit.
#[test]
fn a_main_password_from_before_never_counts_again() {
    let folder = Folder::new("habit");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    let older = std::fs::read(folder.file()).unwrap();
    keeper.change_password("one", "two").unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Later"))).unwrap();
    keeper.lock();
    std::fs::write(folder.file(), &older).unwrap();
    assert_eq!(keeper.unlock(key("one"), None, None), Err(Trouble::Stranger));
    // «Yes, I have changed it», which is true, and then they type the one of today as the one that they had until now.
    assert_eq!(keeper.unlock(key("one"), Some(Whose::Theirs), Some(&key("two"))), Ok(false));
    assert!(keeper.key().unwrap().is(&key("two")));
    keeper.look(None).unwrap();
    assert_eq!(there(&folder.file(), "two"), ["Bank", "Later"]);
}

/// A phone has not heard of the new main password, and writes over the file while this computer is locked.
#[test]
fn an_older_device_is_heard_whatever_somebody_answers() {
    #[derive(Debug, Clone, Copy, PartialEq)]
    enum Says {
        /// The password of today, and nobody asks anything.
        Today,
        Yes,
        No,
    }
    for (changes, says) in [(1, Says::Today), (1, Says::Yes), (1, Says::No), (2, Says::Yes), (2, Says::No)] {
        let folder = Folder::new(&format!("older-{changes}-{says:?}"));
        let mut keeper = begin(&folder);
        keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
        let mut phone = keeper.vault().unwrap().clone();
        phone.add(&word(TITLE, "From the phone"));
        keeper.change_password("one", "two").unwrap();
        if changes == 2 {
            keeper.change_password("two", "three").unwrap();
        }
        let today = ["two", "three"][changes - 1];
        keeper.lock();
        std::fs::write(folder.file(), phone.file.write(&key("one")).unwrap()).unwrap();
        match says {
            Says::Today => assert_eq!(keeper.unlock(key(today), None, None), Ok(true)),
            _ => assert_eq!(keeper.unlock(key("one"), None, None), Err(Trouble::Stranger)),
        }
        match says {
            Says::Today => {}
            Says::Yes => assert_eq!(keeper.unlock(key("one"), Some(Whose::Theirs), Some(&key(today))), Ok(false)),
            Says::No => assert_eq!(keeper.restore(Some(key(today)), Some(&key("one"))), Ok(None)),
        }
        keeper.look(None).unwrap();
        assert_eq!((there(&folder.file(), today), keeper.others().len()), (vec!["Bank".to_string(), "From the phone".into()], 0), "{changes} {says:?}");
    }
}

/// It was away, and is back just before somebody says that ours shall go there.
#[test]
fn a_file_that_is_right_again_is_not_put_away() {
    let folder = Folder::new("right");
    let mut keeper = begin(&folder);
    time::stop_at(Some(1_800_000_000));
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    let mut phone = keeper.vault().unwrap().clone();
    std::fs::remove_file(folder.file()).unwrap();
    keeper.look(None).unwrap();
    time::stop_at(Some(1_800_000_020));
    keeper.look(None).unwrap();
    assert_eq!(keeper.trouble(), Some(&Trouble::NoFile));
    phone.add(&word(TITLE, "From the phone"));
    std::fs::write(folder.file(), phone.file.write(&key("one")).unwrap()).unwrap();
    assert_eq!(keeper.restore(None, None), Ok(None));
    assert!(keeper.trouble().is_none() && keeper.others().is_empty());
    assert_eq!(there(&folder.file(), "one"), ["Bank", "From the phone"]);
    time::stop_at(None);
}

/// The file is fine and the password is right. That what we had last has a bad place on the disk may be in nobody's way.
#[test]
fn a_damaged_one_of_ours_is_like_none() {
    let folder = Folder::new("bad place");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    let whole = std::fs::read(folder.file()).unwrap();
    for damaged in [vec![0; whole.len()], whole[..whole.len() - 90].to_vec(), vec![]] {
        keeper.lock();
        std::fs::write(rest_path(&folder), damaged).unwrap();
        assert_eq!(keeper.unlock(key("two"), None, None), Err(Trouble::Password));
        assert_eq!(keeper.unlock(key("one"), None, None), Ok(true));
        assert_eq!((keeper.vault().unwrap().items().len(), rest_of(&folder)), (1, whole.clone()));
    }
}

/// What we had last cannot be written for a while. On a Mac and on Linux no program can hold a file for itself alone, but something else can be in the way.
#[cfg(unix)]
#[test]
fn what_we_had_last_does_not_get_lost_or_stay_behind_when_it_cannot_be_written() {
    let folder = Folder::new("held");
    let mut keeper = begin(&folder);
    let older = std::fs::read(folder.file()).unwrap();
    // First it is written beside the old one.
    let rest = rest_path(&folder);
    let in_the_way = rest.with_file_name(format!("{}.new", rest.file_name().unwrap().to_string_lossy()));
    std::fs::create_dir(&in_the_way).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert!(keeper.is_waiting());
    std::fs::remove_dir(&in_the_way).unwrap();
    keeper.look(None).unwrap();
    assert!(!keeper.is_waiting());
    assert_eq!(there(&rest, "one"), ["Bank"]);
    keeper.lock();
    // The program of a cloud puts the state of the other computer there.
    std::fs::write(folder.file(), &older).unwrap();
    keeper.unlock(key("one"), None, None).unwrap();
    keeper.look(None).unwrap();
    assert_eq!(there(&folder.file(), "one"), ["Bank"]);
}

/// Somebody has put a link to their file there, because it lies in the folder of a cloud. The link stays, and the file at its other end is the one.
#[cfg(unix)]
#[test]
fn a_link_to_the_file_stays_a_link() {
    let folder = Folder::new("link");
    let mut keeper = begin(&folder);
    keeper.lock();
    let real = folder.file().with_file_name("real.kdbx");
    std::fs::rename(folder.file(), &real).unwrap();
    std::os::unix::fs::symlink(&real, folder.file()).unwrap();
    keeper.unlock(key("one"), None, None).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert!(std::fs::symlink_metadata(folder.file()).unwrap().is_symlink());
    assert_eq!(there(&real, "one"), ["Bank"]);
}

/// On Linux these are two files. What one of them had last never comes into the other one, although the same main password opens both.
#[cfg(target_os = "linux")]
#[test]
fn two_names_that_differ_only_in_capitals_are_two_files() {
    let folder = Folder::new("capitals");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    let other = folder.file().with_file_name("Passwords.kdbx");
    keeper.create(&other, "one", "Other").unwrap();
    quicken(&other, "one");
    for _ in 0..2 {
        keeper.lock();
        keeper.unlock(key("one"), None, None).unwrap();
    }
    assert!(there(&other, "one").is_empty());
    assert_eq!(there(&folder.file(), "one"), ["Bank"]);
}

/// The disk to which the link leads is not there for a moment, and somebody wants everything back in its place. A file where the link was would be another one from
/// then on, and nobody would notice.
#[cfg(unix)]
#[test]
fn a_link_that_leads_nowhere_for_a_moment_stays_a_link() {
    let folder = Folder::new("nowhere");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    keeper.lock();
    let [cloud, away] = ["cloud", "away"].map(|name| folder.0.join(name));
    let real = cloud.join("real.kdbx");
    std::fs::create_dir(&cloud).unwrap();
    std::fs::rename(folder.file(), &real).unwrap();
    std::os::unix::fs::symlink(&real, folder.file()).unwrap();
    std::fs::rename(&cloud, &away).unwrap();
    assert!(keeper.restore(Some(key("one")), None).is_err());
    assert!(std::fs::symlink_metadata(folder.file()).unwrap().is_symlink());
    std::fs::rename(&away, &cloud).unwrap();
    keeper.unlock(key("one"), None, None).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    assert_eq!(there(&real, "one"), ["Bank", "Shop"]);
}

/// Another program holds what we had last, for example one that makes copies of everything.
#[cfg(windows)]
#[test]
fn what_we_had_last_does_not_get_lost_or_stay_behind_when_somebody_holds_it() {
    use std::os::windows::fs::OpenOptionsExt;
    let folder = Folder::new("held");
    let mut keeper = begin(&folder);
    let older = std::fs::read(folder.file()).unwrap();
    // It can be read, but not written, while something is saved.
    let held = std::fs::OpenOptions::new().read(true).share_mode(1).open(rest_path(&folder)).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Bank"))).unwrap();
    assert!(keeper.is_waiting());
    drop(held);
    keeper.look(None).unwrap();
    assert!(!keeper.is_waiting());
    assert_eq!(there(&rest_path(&folder), "one"), ["Bank"]);
    let held = std::fs::OpenOptions::new().read(true).share_mode(1).open(rest_path(&folder)).unwrap();
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    drop(held);
    keeper.lock();
    // The program of a cloud puts the state of the other computer there, and then nobody can even read ours.
    std::fs::write(folder.file(), &older).unwrap();
    let held = std::fs::OpenOptions::new().read(true).share_mode(0).open(rest_path(&folder)).unwrap();
    assert!(matches!(keeper.unlock(key("one"), None, None), Err(Trouble::Disk(_))));
    drop(held);
    keeper.unlock(key("one"), None, None).unwrap();
    keeper.look(None).unwrap();
    assert_eq!(there(&folder.file(), "one"), ["Bank", "Shop"]);
}

/// A device has changed very many things before it has heard of the new main password.
#[test]
fn somebody_is_asked_only_once_about_many_things() {
    let folder = Folder::new("once");
    time::stop_at(Some(1_800_000_000));
    let mut keeper = begin(&folder);
    let ids = keeper.change(|vault| (0..120).map(|at| vault.add(&word(TITLE, &format!("{at}")))).collect::<Vec<_>>()).unwrap();
    let mut phone = keeper.vault().unwrap().clone();
    keeper.change_password("one", "two").unwrap();
    time::stop_at(Some(1_800_000_100));
    assert!(ids.iter().all(|id| phone.change(id, &word(PASSWORD, "new"))));
    for round in 0..3 {
        phone.add(&word(TITLE, &format!("Note {round}")));
        std::fs::write(folder.file(), phone.file.write(&key("one")).unwrap()).unwrap();
        keeper.look(None).unwrap();
        assert_eq!(keeper.trouble(), Some(&Trouble::Stranger).filter(|_| round == 0), "{round}");
        if round == 0 {
            keeper.look(Some(Whose::Ours)).unwrap();
        }
        assert_eq!(keeper.vault().unwrap().items().len(), 241 + round);
    }
    time::stop_at(None);
}

/// Another program has locked the file so that it takes long to open it, or somebody wants to keep this computer busy.
#[test]
fn a_file_that_takes_long_does_not_keep_us_busy() {
    let folder = Folder::new("busy");
    let mut keeper = begin(&folder);
    let mut heavy = Vault::open(&std::fs::read(folder.file()).unwrap(), &key("one")).unwrap();
    heavy.add(&word(TITLE, "Heavy"));
    let kdf = |turns| Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 4, memory: 64 << 20, turns, secret: vec![], note: vec![] };
    // Four times as much as is all right.
    let mut bytes = Vault { file: keys::kdbx::File { kdf: kdf(2), ..heavy.file.clone() } }.file.write(&key("one")).unwrap();
    let find = |bytes: &[u8], what: &[u8]| bytes.windows(what.len()).position(|part| part == what).unwrap();
    let turns = find(&bytes, b"I\x08\x00\x00\x00") + 5;
    bytes[turns..turns + 8].copy_from_slice(&250u64.to_le_bytes());
    std::fs::write(folder.file(), &bytes).unwrap();
    let begin = std::time::Instant::now();
    assert_eq!((keeper.look(None), keeper.trouble()), (Ok(true), Some(&Trouble::TooLarge)));
    assert!(begin.elapsed() < std::time::Duration::from_secs(1));
    keeper.restore(None, None).unwrap();
    // One that somebody has made a little heavier is all right.
    heavy.file.kdf = kdf(4);
    std::fs::write(folder.file(), heavy.file.write(&key("one")).unwrap()).unwrap();
    assert_eq!((keeper.look(None), keeper.trouble()), (Ok(true), None));
    assert_eq!(keeper.vault().unwrap().items().len(), 1);
}

/// One device has changed and deleted things, and has not heard of the new main password yet. It says the same again and again.
#[test]
fn an_older_device_neither_doubles_things_nor_brings_them_back() {
    let folder = Folder::new("doubles");
    time::stop_at(Some(1_800_000_000));
    let mut here = begin(&folder);
    let ids = here.change(|vault| ["Bank", "Mail", "Shop", "Closed"].map(|title| vault.add(&word(TITLE, title)))).unwrap();
    let mut phone = here.vault().unwrap().clone();
    time::stop_at(Some(1_800_000_100));
    here.change(|vault| vault.erase(&ids[3])).unwrap();
    here.change_password("one", "two").unwrap();
    for round in 1..=5 {
        time::stop_at(Some(1_800_000_200 + round));
        phone.change(&ids[0], &word(PASSWORD, &format!("new {round}")));
        phone.change(&ids[1], &word(PASSWORD, "once"));
        assert!(here.meet(&phone.file.write(&key("one")).unwrap(), None, None).unwrap().is_more);
    }
    let vault = here.vault().unwrap();
    let mut all: Vec<_> = vault.items().iter().map(|item| (item.title.clone(), vault.fields(&item.id).unwrap().get(PASSWORD).map(|field| field.value.clone()).unwrap_or_default())).collect();
    all.sort();
    let all: Vec<_> = all.iter().map(|(title, password)| format!("{title} {password}")).collect();
    assert_eq!(all, ["Bank ", "Bank new 5", "Mail ", "Mail once", "Shop "], "one beside each that it has changed, and what was deleted stays away");
    // It hears of the new one, and then theirs are the same again.
    let sibling = vault.items().into_iter().find(|item| item.title == "Bank" && item.id != ids[0]).unwrap().id;
    assert_eq!(vault.earlier(&sibling).len(), 5, "with all that it has been there");
    // Whoever has deleted the one beside it does not get it back either.
    time::stop_at(Some(1_800_000_300));
    here.change(|vault| vault.erase(&sibling)).unwrap();
    here.meet(&phone.file.write(&key("one")).unwrap(), None, None).unwrap();
    assert_eq!(here.vault().unwrap().items().len(), 4);
    time::stop_at(None);
}

/// Somebody knows the main password from before. That is why it was changed.
#[test]
fn nobody_fills_ours_up_with_the_password_from_before() {
    let folder = Folder::new("flood");
    let mut keeper = begin(&folder);
    keeper.change_password("one", "two").unwrap();
    let mut flood = Vault::new("Passwords");
    flood.file.kdf = quick();
    (0..150).for_each(|at| drop(flood.add(&word(TITLE, &format!("Thing {at}")))));
    let bytes = flood.file.write(&key("one")).unwrap();
    assert_eq!(keeper.meet(&bytes, None, None), Err(Trouble::Stranger));
    std::fs::write(folder.file(), &bytes).unwrap();
    assert_eq!((keeper.look(None), keeper.trouble()), (Ok(true), Some(&Trouble::Stranger)));
    assert_eq!((keeper.vault().unwrap().items().len(), keeper.look(None)), (0, Ok(false)));
    // But it may be their own phone, on which they have brought many things at once.
    assert_eq!((keeper.look(Some(Whose::Ours)), keeper.trouble()), (Ok(true), None));
    assert_eq!(there(&folder.file(), "two").len(), 150);
}

#[test]
fn whoever_says_which_file_is_sent_away_says_only_what_is_true() {
    let folder = Folder::new("sum");
    let mut keeper = begin(&folder);
    let sum = |path: &Path| {
        use sha2::{Digest, Sha256};
        Sha256::digest(std::fs::read(path).unwrap()).iter().map(|byte| format!("{byte:02x}")).collect::<String>()
    };
    assert_eq!(keeper.sum().unwrap(), sum(&folder.file()));
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    assert_eq!(keeper.sum().unwrap(), sum(&folder.file()));
    std::fs::write(folder.file(), [7; 500]).unwrap();
    assert_ne!(keeper.sum().unwrap(), sum(&folder.file()));
    let before = keeper.opening().to_string();
    keeper.lock();
    assert_eq!(keeper.sum(), Err(Trouble::Locked));
    keeper.unlock(key("one"), None, None).unwrap();
    assert_ne!(keeper.opening(), before);
}

/// Somebody else writes into the old place after the file was read there and before it is deleted.
#[test]
fn what_comes_into_the_old_place_while_it_moves_comes_along() {
    let folder = Folder::new("while moving");
    std::fs::create_dir_all(folder.0.join("Drive")).unwrap();
    for round in 0..8 {
        let old = folder.0.join(format!("old {round}.kdbx"));
        std::fs::write(&old, stranger("Shop", "one")).unwrap();
        let mut keeper = Keeper::new(&folder.0.join(format!("home {round}")));
        keeper.take(&old, key("one")).unwrap();
        let mut phone = Vault::open(&std::fs::read(&old).unwrap(), &key("one")).unwrap();
        phone.add(&word(TITLE, "From the phone"));
        let bytes = phone.file.write(&key("one")).unwrap();
        let new = folder.0.join("Drive").join(format!("new {round}.kdbx"));
        let writer = {
            let (old, new) = (old.clone(), new.clone());
            std::thread::spawn(move || {
                while !new.exists() {
                    std::hint::spin_loop();
                }
                // In its place, as programs do that do not make a second file first.
                old.exists() && std::fs::OpenOptions::new().write(true).truncate(true).open(&old).and_then(|mut file| std::io::Write::write_all(&mut file, &bytes)).is_ok()
            })
        };
        keeper.move_to(&new).unwrap();
        let has_written = writer.join().unwrap();
        keeper.look(None).unwrap();
        let is_here = there(&new, "one").contains(&"From the phone".to_string());
        assert!(is_here || !has_written || old.exists(), "round {round}");
    }
}

#[test]
fn what_counts_for_the_whole_file_is_written_down_too() {
    let folder = Folder::new("about");
    let mut keeper = begin(&folder);
    let mut phone = Vault::open(&std::fs::read(folder.file()).unwrap(), &key("one")).unwrap();
    let meta = phone.file.tree.child_mut("Meta");
    meta.set("DatabaseName", "Family");
    meta.set("DatabaseNameChanged", &time::to_file(time::now() + 5));
    let looked = keeper.meet(&phone.file.write(&key("one")).unwrap(), None, None).unwrap();
    assert!(looked.is_new && !looked.is_more);
    keeper.lock();
    keeper.unlock(key("one"), None, None).unwrap();
    assert_eq!(keeper.vault().unwrap().file.tree.child("Meta").unwrap().words("DatabaseName"), "Family");
}

/// Each time only one of them is opened, so that nobody waits long for this. Gives back how many have brought something.
fn look_beside(keeper: &mut Keeper) -> usize {
    (0..8).filter(|_| keeper.look_beside().unwrap()).count()
}

/// A phone and this computer have written the file at the same moment, and the program of the cloud has kept both.
#[test]
fn a_second_file_that_a_cloud_has_kept_comes_in() {
    let folder = Folder::new("twins");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    let beside = |name: &str| folder.file().with_file_name(name);
    // Whatever somebody has put there themselves has nothing new, and nobody hears of it.
    std::fs::copy(folder.file(), beside("passwords - Copy.kdbx")).unwrap();
    assert_eq!(look_beside(&mut keeper), 0);
    assert!(keeper.twins().is_empty() && beside("passwords - Copy.kdbx").exists());

    let twin = beside("passwords (Maria's conflicted copy 2026-12-29).kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    elsewhere(&twin, |other| drop(other.add(&word(TITLE, "From the phone"))));
    // These are none of ours: another file with the same password, one with another password, one with another name, and something that is no such file at all.
    std::fs::write(beside("passwords (1).kdbx"), stranger("Theirs", "one")).unwrap();
    std::fs::write(beside("passwords-LAPTOP.kdbx"), stranger("Theirs", "another")).unwrap();
    std::fs::copy(&twin, beside("others.kdbx")).unwrap();
    std::fs::write(beside("passwords (2).kdbx"), b"nothing").unwrap();
    assert_eq!(look_beside(&mut keeper), 1);
    assert_eq!(there(&folder.file(), "one"), ["From the phone", "Shop"]);
    assert_eq!(keeper.twins(), [twin.clone()]);
    assert_eq!(look_beside(&mut keeper), 0, "each is looked at only once");
    // Also when it was locked meanwhile.
    keeper.lock();
    assert_eq!(keeper.look_beside(), Ok(false));
    keeper.unlock(key("one"), None, None).unwrap();
    assert_eq!((look_beside(&mut keeper), keeper.twins().len()), (0, 1));

    // It is written once more just before somebody says that it may go. That comes in first.
    elsewhere(&twin, |other| drop(other.add(&word(TITLE, "Later"))));
    assert_eq!(keeper.end_twins(true), Ok(1));
    assert!(!twin.exists() && keeper.twins().is_empty() && keeper.others().is_empty());
    assert_eq!(there(&folder.file(), "one"), ["From the phone", "Later", "Shop"]);
    for name in ["passwords - Copy.kdbx", "passwords (1).kdbx", "passwords-LAPTOP.kdbx", "others.kdbx", "passwords (2).kdbx"] {
        assert!(beside(name).exists(), "{name}");
    }
    // Many of them do not push out what somebody else has put in the place of ours.
    let foreign = folder.home().join("others").join("7.kdbx");
    std::fs::create_dir_all(foreign.parent().unwrap()).unwrap();
    std::fs::write(&foreign, b"something else").unwrap();
    for number in 0..7 {
        std::fs::copy(folder.file(), &twin).unwrap();
        elsewhere(&twin, |other| drop(other.add(&word(TITLE, &format!("More {number}")))));
        assert_eq!((look_beside(&mut keeper), keeper.end_twins(true)), (1, Ok(1)));
    }
    assert_eq!((keeper.others().len(), std::fs::read_dir(folder.home().join("seconds")).unwrap().count()), (1, 5));
}

/// Somebody can also have made such a copy to give a part of it away, and has deleted everything else in it.
#[test]
fn a_second_file_takes_nothing_away() {
    let folder = Folder::new("a poorer twin");
    let mut keeper = begin(&folder);
    let mut add = |title: &str| keeper.change(|vault| vault.add(&Change { fields: [word(TITLE, title), word(PASSWORD, "mine")].into_iter().flat_map(|one| one.fields).collect(), ..Default::default() })).unwrap();
    let (bank, shop, mail, card) = (add("Bank"), add("Shop"), add("Mail"), add("Card"));
    let twin = folder.file().with_file_name("passwords - Nikos.kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    // A later change is one from a later second.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    elsewhere(&twin, |other| {
        other.erase(&bank);
        other.remove(&shop, "Bin");
        other.change(&mail, &word(PASSWORD, ""));
        other.change(&card, &word(PASSWORD, "later"));
        let thrown_away = other.add(&word(TITLE, "Nobody wants this"));
        other.remove(&thrown_away, "Bin");
        other.add(&word(TITLE, "New"));
    });
    assert_eq!(look_beside(&mut keeper), 1);
    let vault = keeper.vault().unwrap();
    let mut all: Vec<_> = vault.items().into_iter().map(|item| (item.title, item.is_gone)).collect();
    all.sort();
    assert_eq!(all, ["Bank", "Card", "Mail", "New", "Shop"].map(|title| (title.to_string(), false)));
    let password = |id: &str| vault.fields(id).unwrap()[PASSWORD].value.clone();
    assert_eq!([&bank, &shop, &mail, &card].map(|id| password(id)), ["mine", "mine", "mine", "later"]);
    assert_eq!(vault.earlier(&card)[0].1[PASSWORD].value, "mine");
}

/// The copy is from January, and in April somebody has written a note into it. The password was changed here in March.
#[test]
fn a_later_note_in_an_old_copy_does_not_bring_back_the_old_password() {
    let folder = Folder::new("an older twin");
    let mut keeper = begin(&folder);
    let month = || std::thread::sleep(std::time::Duration::from_millis(1100));
    let id = keeper.change(|vault| vault.add(&word(PASSWORD, "january"))).unwrap();
    let twin = folder.file().with_file_name("passwords 2.kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    month();
    keeper.change(|vault| vault.change(&id, &word(PASSWORD, "march"))).unwrap();
    month();
    elsewhere(&twin, |other| assert!(other.change(&id, &word("Notes", "april"))));
    assert_eq!(look_beside(&mut keeper), 1);
    let now = |keeper: &Keeper| {
        let fields = keeper.vault().unwrap().fields(&id).unwrap();
        [PASSWORD, "Notes"].map(|name| fields.get(name).map_or(String::new(), |field| field.value.clone()))
    };
    assert_eq!((now(&keeper), keeper.left()), (["march".to_string(), String::new()], 1), "and somebody hears that there was a later one");
    let before: Vec<_> = keeper.vault().unwrap().earlier(&id).into_iter().map(|(_, fields)| fields.get("Notes").map_or(String::new(), |field| field.value.clone())).collect();
    assert!(before.contains(&"april".to_string()), "and nothing is lost: {before:?}");

    // What was written after that counts.
    std::fs::copy(folder.file(), &twin).unwrap();
    month();
    elsewhere(&twin, |other| assert!(other.change(&id, &word("Notes", "may"))));
    assert_eq!((look_beside(&mut keeper), now(&keeper)), (1, ["march".to_string(), "may".into()]));
    keeper.end_twins(true).unwrap();
    assert_eq!(keeper.left(), 0);

    // One that stood here so long ago that nobody keeps it any more is no news.
    std::fs::copy(folder.file(), &twin).unwrap();
    for number in 0..12 {
        keeper.change(|vault| vault.change(&id, &word("Notes", &number.to_string()))).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(if number < 2 { 1100 } else { 0 }));
    }
    assert_eq!((look_beside(&mut keeper), now(&keeper)), (0, ["march".to_string(), "11".into()]));
}

/// As KeePassXC and its relatives write a thing once more: in an order of their own, with all that is empty, and with what is usual said aloud.
fn in_their_form(vault: &mut Vault) {
    vault.file.tree.walk(&mut |one| {
        if one.name != "Entry" {
            return;
        }
        one.parts.reverse();
        for name in ["ForegroundColor", "BackgroundColor", "OverrideURL", "Tags"] {
            if one.child(name).is_none() {
                one.push(Element::new(name));
            }
        }
        let mut typing = Element::new("AutoType");
        for (name, words) in [("Enabled", "True"), ("DataTransferObfuscation", "0"), ("DefaultSequence", "")] {
            typing.push(Element::with(name, words));
        }
        one.push(typing);
    });
}

#[test]
fn a_second_file_from_another_program_counts_like_ours() {
    let folder = Folder::new("a twin of theirs");
    let mut keeper = begin(&folder);
    let id = keeper.change(|vault| vault.add(&word(PASSWORD, "old"))).unwrap();
    let twin = folder.file().with_file_name("passwords (conflicted copy).kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    elsewhere(&twin, in_their_form);
    assert_eq!(look_beside(&mut keeper), 0, "nothing is new in it");
    std::thread::sleep(std::time::Duration::from_millis(1100));
    elsewhere(&twin, |other| assert!(other.change(&id, &word(PASSWORD, "from the phone"))));
    elsewhere(&twin, in_their_form);
    // At the same moment something else is written here.
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    assert_eq!((look_beside(&mut keeper), keeper.left()), (1, 0));
    assert_eq!(keeper.vault().unwrap().fields(&id).unwrap()[PASSWORD].value, "from the phone");
    // Written once more with another main password it is none of ours any more, and stays.
    let mut other = Vault::open(&std::fs::read(&twin).unwrap(), &key("one")).unwrap();
    other.add(&word(TITLE, "Theirs alone"));
    std::fs::write(&twin, other.file.write(&key("two")).unwrap()).unwrap();
    assert_eq!((keeper.end_twins(true), keeper.twins().len(), twin.exists()), (Ok(0), 0, true));
}

/// Folders with such names take no time, and neither does what lies behind them.
#[test]
fn folders_with_such_a_name_are_no_second_files() {
    let folder = Folder::new("folders like twins");
    let mut keeper = begin(&folder);
    for number in 0..300 {
        std::fs::create_dir_all(folder.file().with_file_name(format!("passwords ({number:03}).kdbx"))).unwrap();
    }
    let twin = folder.file().with_file_name("passwords (999).kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    elsewhere(&twin, |other| drop(other.add(&word(TITLE, "New"))));
    let begin = std::time::Instant::now();
    assert_eq!(keeper.look_beside(), Ok(true));
    assert!(begin.elapsed() < std::time::Duration::from_secs(3), "{:?}", begin.elapsed());
}

/// The folder "Work" lies in the bin here, and in the other file somebody has put something new into it.
#[test]
fn something_new_does_not_begin_in_the_bin() {
    let folder = Folder::new("a twin and a bin");
    let mut keeper = begin(&folder);
    let work = || {
        let mut group = Element::new("Group");
        group.push(Element::with("UUID", &BASE64_STANDARD.encode([7; 16])));
        group.push(Element::with("Name", "Work"));
        group
    };
    fn root(vault: &mut Vault) -> &mut Element {
        vault.file.tree.child_mut("Root").child_mut("Group")
    }
    let old = keeper.change(|vault| (root(vault).push(work()), vault.add(&word(TITLE, "Old"))).1).unwrap();
    let twin = folder.file().with_file_name("passwords (1).kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    keeper
        .change(|vault| {
            vault.remove(&old, "Bin");
            let lost = root(vault).take(|one| one.name == "Group" && one.words("Name") == "Work");
            let bin = root(vault).elements_mut().find(|one| one.name == "Group" && one.words("Name") == "Bin").unwrap();
            lost.into_iter().for_each(|one| bin.push(one));
        })
        .unwrap();
    elsewhere(&twin, |other| {
        let new = other.add(&word(TITLE, "New"));
        let entry = root(other).take(|one| one.name == "Entry" && one.words("UUID") == BASE64_STANDARD.encode((0..16).map(|at| u8::from_str_radix(&new[at * 2..at * 2 + 2], 16).unwrap()).collect::<Vec<_>>()));
        let group = root(other).elements_mut().find(|one| one.name == "Group" && one.words("Name") == "Work").unwrap();
        entry.into_iter().for_each(|one| group.push(one));
    });
    assert_eq!(look_beside(&mut keeper), 1);
    let mut all: Vec<_> = keeper.vault().unwrap().items().into_iter().map(|item| (item.title, item.is_gone)).collect();
    all.sort();
    assert_eq!(all, [("New".to_string(), false), ("Old".into(), true)]);
}

/// Somebody writes one of them again and again. The others still have their turn.
#[test]
fn no_second_file_keeps_the_others_from_their_turn() {
    let folder = Folder::new("many twins");
    let mut keeper = begin(&folder);
    let twin = folder.file().with_file_name("passwords (9).kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    elsewhere(&twin, |other| drop(other.add(&word(TITLE, "New"))));
    let mut rounds = 0;
    while keeper.vault().unwrap().items().is_empty() {
        for number in 0..3 {
            std::fs::write(folder.file().with_file_name(format!("passwords (0{number}).kdbx")), format!("{number} {rounds}")).unwrap();
        }
        keeper.look_beside().unwrap();
        rounds += 1;
        assert!(rounds < 8, "it never has its turn");
    }
}

/// Whoever may write into that folder could keep this program busy with files that take long to open.
#[test]
fn a_second_file_is_no_more_work_than_ours() {
    let folder = Folder::new("a slow twin");
    let mut keeper = begin(&folder);
    let twin = folder.file().with_file_name("passwords (1).kdbx");
    std::fs::copy(folder.file(), &twin).unwrap();
    elsewhere(&twin, |other| {
        other.add(&word(TITLE, "New"));
        let Kdf::Argon2 { memory, .. } = &mut other.file.kdf else { panic!("it is another kind") };
        *memory *= 2;
    });
    assert_eq!((look_beside(&mut keeper), keeper.vault().unwrap().items().len()), (0, 0));
    assert!(twin.exists());
}

#[test]
fn keys_that_people_need_for_writing_are_none_for_the_small_window() {
    let keys = |ctrl, shift, alt, win, code| Keys { ctrl, shift, alt, win, code };
    let [space, k, f4, f9, one_at_the_side] = [0x20, 0x4B, 0x73, 0x78, 0x61];
    for fine in [Keys::USUAL, keys(true, true, false, false, k), keys(true, false, true, false, space), keys(true, false, true, true, k), keys(false, false, true, false, f9), keys(false, false, false, true, f9)] {
        assert!(fine.is_fine(), "{fine:?}");
    }
    let not_fine = [
        keys(false, false, false, false, k),
        keys(false, true, false, false, k),
        keys(true, false, false, false, k),
        // As AltGr, with which people write €.
        keys(true, false, true, false, k),
        keys(true, true, true, false, k),
        keys(false, false, true, false, f4),
        keys(false, true, true, false, one_at_the_side),
        keys(false, true, true, false, space),
        keys(true, true, false, false, 0),
    ];
    for wrong in not_fine {
        assert!(!wrong.is_fine(), "{wrong:?}");
    }
}

#[test]
fn an_older_copy_opens_with_the_password_that_it_had() {
    let folder = Folder::new("older copies");
    let mut keeper = begin(&folder);
    let id = keeper.change(|vault| vault.add(&word(TITLE, "First"))).unwrap();
    keeper.change(|vault| vault.change(&id, &word(TITLE, "Second"))).unwrap();
    let (first, _) = *keeper.copies().iter().find(|(_, path)| there(path, "one") == ["First"]).unwrap();
    let title = |vault: &Vault| vault.items()[0].title.clone();
    assert_eq!(title(&keeper.copy_at(first, None).unwrap()), "First");
    keeper.change_password("one", "two").unwrap();
    assert_eq!(title(&keeper.copy_at(first, None).unwrap()), "First", "the one from just before still stands in the file");
    keeper.change_password("two", "three").unwrap();
    assert_eq!(keeper.copy_at(first, None).err(), Some(Trouble::Password));
    assert_eq!(keeper.copy_at(first, Some(&key("wrong"))).err(), Some(Trouble::Password));
    assert_eq!(title(&keeper.copy_at(first, Some(&key("one"))).unwrap()), "First");
    assert_eq!(keeper.copy_at(12, None).err(), Some(Trouble::NoFile));
    keeper.lock();
    assert_eq!(keeper.copy_at(first, Some(&key("one"))).err(), Some(Trouble::Locked));
}
