//! The file on the disk: opened, changed, locked, changed by somebody else meanwhile, and what happens when it cannot be written.

use keys::kdbx::{Composite, Kdf};
use keys::keeper::{Keeper, Trouble, Whose};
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
    assert!(!keeper.has_file() && keeper.unlock(Composite::from_password("a"), None) == Err(Trouble::NoFile));
    keeper.create(&folder.file(), "one", "Passwords").unwrap();
    quicken(&folder.file(), "one");
    keeper.unlock(Composite::from_password("one"), None).unwrap();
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
    assert_eq!(next.unlock(Composite::from_password("two"), None), Err(Trouble::Password));
    next.unlock(Composite::from_password("one"), None).unwrap();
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
    next.unlock(Composite::from_password("one"), None).unwrap();
    assert_eq!(next.vault().unwrap().items().len(), 1);
    assert!(next.look().is_err(), "it is still held");
    std::fs::remove_dir(&beside).unwrap();
    next.look().unwrap();
    assert!(!next.is_ahead());
    assert_eq!(there(&folder.file(), "one"), ["Shop"]);
    assert_eq!(rest_of(&folder), std::fs::read(folder.file()).unwrap(), "what we had last is what lies there");
}

/// What lies beside the settings for a time when the file is not what it was.
fn rest_of(folder: &Folder) -> Vec<u8> {
    let mut all = std::fs::read_dir(folder.home()).unwrap().flatten().filter(|one| one.file_name().to_string_lossy().starts_with("rest-"));
    let one = all.next().unwrap();
    assert!(all.next().is_none());
    std::fs::read(one.path()).unwrap()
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
    keeper.unlock(Composite::from_password("one"), None).unwrap();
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
    again.unlock(Composite::from_password("one"), None).unwrap();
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
    laptop.unlock(key("one"), None).unwrap();
    assert!(laptop.is_ahead());
    laptop.look().unwrap();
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
    assert_eq!(keeper.unlock(key("something else"), None), Err(Trouble::Password));
    assert_eq!(keeper.unlock(key("one"), None), Err(Trouble::OtherPassword), "it was right until now");
    assert_eq!(keeper.unlock(key("maria1985"), None), Err(Trouble::Stranger));
    assert!(!keeper.is_open());
    // Somebody says that this is none of theirs, and gets back what they had.
    assert_eq!(keeper.restore(key("maria1985")), Err(Trouble::Password));
    keeper.restore(key("one")).unwrap();
    assert!(keeper.is_open());
    assert_eq!(there(&folder.file(), "one"), ["Bank"]);
    assert_eq!(copies_like(&keeper, &theirs), 1, "it is not thrown away either");

    // Or they have changed it themselves, with another program.
    keeper.lock();
    let before = std::fs::read(folder.file()).unwrap();
    std::fs::write(folder.file(), &theirs).unwrap();
    keeper.unlock(key("maria1985"), Some(Whose::Theirs)).unwrap();
    assert_eq!(keeper.vault().unwrap().items().len(), 1);
    assert!(copies_like(&keeper, &before) > 0);
    keeper.lock();
    keeper.unlock(key("maria1985"), None).unwrap();
    // Nobody is asked about a file that somebody has just chosen.
    let mine = folder.0.join("another.kdbx");
    std::fs::write(&mine, stranger("Another", "two")).unwrap();
    keeper.take(&mine, key("two")).unwrap();
    std::fs::remove_file(folder.file()).unwrap();
    keeper.create(&folder.file(), "three", "Passwords").unwrap();
    keeper.lock();
    keeper.unlock(key("three"), None).unwrap();
}

#[test]
fn a_main_password_from_our_other_computer_needs_no_question() {
    let folder = Folder::new("successor");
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
    there_.change_password("two", "three").unwrap();
    std::fs::copy(&elsewhere, folder.file()).unwrap();
    assert_eq!(here.unlock(key("one"), None), Err(Trouble::OtherPassword));
    here.unlock(key("three"), None).unwrap();
    here.look().unwrap();
    assert_eq!(there(&folder.file(), "three"), ["Only here", "Shop"]);
}

#[test]
fn a_damaged_file_is_mended() {
    let folder = Folder::new("damaged");
    let mut keeper = begin(&folder);
    keeper.change(|vault| vault.add(&word(TITLE, "Shop"))).unwrap();
    let whole = std::fs::read(folder.file()).unwrap();
    for (name, damaged) in [("nothing", vec![]), ("half", whole[..whole.len() / 2].to_vec()), ("something else", vec![7; 5000])] {
        keeper.lock();
        std::fs::write(folder.file(), &damaged).unwrap();
        assert!(keeper.unlock(key("two"), None).is_err(), "{name}");
        keeper.unlock(key("one"), None).unwrap();
        assert!(keeper.is_mended() && !keeper.is_ahead());
        assert_eq!(there(&folder.file(), "one"), ["Shop"], "{name}");
        assert_eq!(copies_like(&keeper, &damaged), 1);
        // One moment later nobody hears of it any more.
        keeper.lock();
        keeper.unlock(key("one"), None).unwrap();
        assert!(!keeper.is_mended());

        // And while it is open. Somebody can be just writing it, so it has to stay like that for a while.
        time::stop_at(Some(1_800_000_000));
        std::fs::write(folder.file(), &damaged).unwrap();
        for wait in [0, 5, 10] {
            time::stop_at(Some(1_800_000_000 + wait));
            assert!(matches!(keeper.look(), Err(Trouble::Damaged(_))), "{name}");
        }
        assert_eq!(std::fs::read(folder.file()).unwrap(), damaged);
        time::stop_at(Some(1_800_000_013));
        assert_eq!(keeper.look(), Ok(true), "{name}");
        assert!(keeper.is_mended());
        assert_eq!(there(&folder.file(), "one"), ["Shop"], "{name}");
        time::stop_at(None);
    }
    // Something that a newer program has written is not damaged, only strange to us.
    let mut newer = std::fs::read(folder.file()).unwrap();
    newer[10] = 9;
    std::fs::write(folder.file(), &newer).unwrap();
    time::stop_at(Some(1_800_000_100));
    assert!(matches!(keeper.look(), Err(Trouble::Newer(_))));
    time::stop_at(Some(1_800_000_200));
    assert!(matches!(keeper.look(), Err(Trouble::Newer(_))));
    keeper.lock();
    assert!(matches!(keeper.unlock(key("one"), None), Err(Trouble::Newer(_))));
    assert_eq!(std::fs::read(folder.file()).unwrap(), newer);
    time::stop_at(None);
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
    keeper.unlock(key("one"), None).unwrap();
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
        keeper.look().unwrap();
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
    keeper.unlock(key("one"), None).unwrap();
    assert_eq!(keeper.vault().unwrap().file.tree.child("Meta").unwrap().words("DatabaseName"), "Family");
}
