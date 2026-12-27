//! The same passwords on several computers and on a phone, with one file at Google, Microsoft or Dropbox between them. What the browser does there
//! step by step (vault-cloud.sys.mjs) is told here as thousands of stories in which others write between any two of its steps. In the end everybody
//! has everything. A phone that only writes over the file with what it knew takes nothing away either.

use keys::kdbx::{Composite, Kdf};
use keys::keeper::{Keeper, Trouble, Whose};
use keys::vault::{Change, Field, Vault, PASSWORD, TITLE};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

struct Dice(u64);

impl Dice {
    fn next(&mut self, most: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % most as u64) as usize
    }
}

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let folder = std::env::temp_dir().join(format!("cloud-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        Folder(folder)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn secret(value: &str) -> Change {
    Change {
        fields: [(TITLE, false), (PASSWORD, true)].map(|(name, is_secret)| (name.to_string(), Field { value: value.into(), is_secret })).into(),
        ..Change::default()
    }
}

fn sum_of(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes).iter().map(|byte| format!("{byte:02x}")).collect()
}

fn quick() -> Kdf {
    Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] }
}

fn new_file(password: &str) -> Vec<u8> {
    let mut vault = Vault::new("Passwords");
    vault.file.kdf = quick();
    // Or it could not be told what was lost.
    vault.file.tree.child_mut("Meta").set("HistoryMaxItems", "-1");
    vault.file.write(&Composite::from_password(password)).unwrap()
}

fn all_in(vault: &Vault) -> BTreeSet<String> {
    let now = vault.items().into_iter().flat_map(|item| {
        let earlier = vault.earlier(&item.id).into_iter().map(|(_, fields)| fields);
        std::iter::once(vault.fields(&item.id).unwrap()).chain(earlier).filter_map(|fields| fields.get(PASSWORD).map(|field| field.value.clone())).collect::<Vec<_>>()
    });
    now.collect()
}

/// Which things there are, with what is in them now, and which ones lie in the bin.
fn seen(vault: &Vault) -> BTreeMap<String, (String, bool)> {
    let words = |id: &str| vault.fields(id).unwrap().get(PASSWORD).map(|field| field.value.clone()).unwrap_or_default();
    vault.items().into_iter().map(|item| (item.id.clone(), (words(&item.id), item.is_gone))).collect()
}

/// Every state of the file there, each with its number.
#[derive(Default)]
struct Place {
    all: Vec<Vec<u8>>,
    /// Whether it refuses a new state when somebody else has written since. Google does not.
    refuses: bool,
}

enum Step {
    Rest,
    /// This state of ours, with its sum, is on its way, for those who knew the place up to there.
    Sending(Vec<u8>, String, Option<usize>),
}

struct Computer {
    keeper: Keeper,
    file: PathBuf,
    /// Up to which state of the place everything is here, and the sum of our own file when nothing in it was missing there. After the file was
    /// opened anew the last one of these is looked at once more: it can be another file. Whoever has just signed in knows none.
    seen: Option<usize>,
    same: String,
    opening: String,
    step: Step,
    /// What the person knows by heart, and what they say when nobody else can tell which password counts.
    passwords: Vec<String>,
    whose: Option<Whose>,
}

impl Computer {
    fn new(folder: &Folder, name: &str, bytes: &[u8]) -> Computer {
        let file = folder.0.join(format!("{name}.kdbx"));
        std::fs::write(&file, bytes).unwrap();
        let mut keeper = Keeper::new(&folder.0.join(format!("home of {name}")));
        keeper.take(&file, Composite::from_password("one")).unwrap();
        Computer { keeper, file, seen: None, same: String::new(), opening: String::new(), step: Step::Rest, passwords: vec!["one".into()], whose: None }
    }

    /// Whether the last of these lacks something that is here. One that is damaged lacks everything.
    fn take(&mut self, some: &[Vec<u8>]) -> bool {
        let mut is_more = false;
        for bytes in some {
            is_more = match self.keeper.meet(bytes, None, None) {
                Err(Trouble::OtherPassword) => {
                    let typed = self.passwords.iter().rev().map(|words| Composite::from_password(words));
                    let tried = typed.map(|key| (self.keeper.meet(bytes, Some(&key), None), key)).find(|(looked, _)| *looked != Err(Trouble::Password));
                    let (looked, key) = tried.expect("the person knows it");
                    // Both have got another one at the same time. Then somebody has to say which one it shall be, and they say it only once.
                    let looked = if looked == Err(Trouble::Stranger) { self.keeper.meet(bytes, Some(&key), self.whose) } else { looked };
                    looked.unwrap().is_more
                }
                Err(Trouble::Damaged(_)) => true,
                looked => looked.unwrap().is_more,
            };
        }
        is_more
    }

    /// Somebody else does something to its own file: it goes, one that is none of ours or that is damaged takes its place, or an older state of ours.
    fn disturb(&mut self, dice: &mut Dice) {
        let copies = self.keeper.copies();
        match dice.next(4) {
            0 => drop(std::fs::remove_file(&self.file)),
            1 => std::fs::write(&self.file, new_file("strange")).unwrap(),
            2 => std::fs::write(&self.file, [7; 600]).unwrap(),
            _ => drop(copies.get(dice.next(copies.len().max(1))).map(|(_, copy)| std::fs::copy(copy, &self.file).unwrap())),
        }
    }

    /// As long as something else lies there the browser carries nothing. Then the person puts theirs back.
    fn settle(&mut self) {
        let is_ours = |computer: &Computer| std::fs::read(&computer.file).is_ok_and(|bytes| sum_of(&bytes) == computer.keeper.sum().unwrap());
        if !is_ours(self) {
            self.keeper.look(None).unwrap();
        }
        if !is_ours(self) {
            self.keeper.restore(None, None).unwrap();
        }
        assert!(is_ours(self) && self.keeper.trouble().is_none());
    }

    /// One step. Anything can happen before the next one.
    fn go(&mut self, place: &mut Place) {
        self.settle();
        if self.opening != self.keeper.opening() {
            (self.opening, self.seen, self.same) = (self.keeper.opening().into(), self.seen.map(|seen| seen - 1), String::new());
        }
        match std::mem::replace(&mut self.step, Step::Rest) {
            Step::Rest if self.seen.is_none_or(|seen| place.all.len() > seen) => {
                // Whoever knows none of the states there looks only at the last one.
                let is_more = self.take(&place.all[self.seen.unwrap_or(place.all.len() - 1)..]);
                self.seen = Some(place.all.len());
                // Only the last state counts: what lies under it nobody sees any more.
                self.same = if is_more { String::new() } else { self.keeper.sum().unwrap() };
            }
            Step::Rest if self.keeper.sum().unwrap() != self.same => self.step = Step::Sending(std::fs::read(&self.file).unwrap(), self.keeper.sum().unwrap(), self.seen),
            Step::Rest => {}
            Step::Sending(bytes, sum, seen) => {
                let seen = seen.expect("nobody sends anything before they have looked");
                if place.refuses && place.all.len() != seen {
                    return;
                }
                // Whatever came in between lies under ours now. It comes in here, and then ours is another one than that which was sent.
                self.take(&place.all[seen..]);
                place.all.push(bytes);
                (self.seen, self.same) = (Some(place.all.len()), sum);
            }
        }
    }

    fn is_done(&self, place: &Place) -> bool {
        matches!(self.step, Step::Rest) && self.seen == Some(place.all.len()) && self.keeper.sum().unwrap() == self.same
    }

    /// Locked, and opened again with what was right last. Whoever does not remember how far they were begins anew with the place.
    fn again(&mut self) {
        self.step = Step::Rest;
        self.keeper.lock();
        let is_open = self.passwords.iter().rev().map(|words| Composite::from_password(words)).any(|key| {
            let opened = self.keeper.unlock(key.clone(), None, None);
            // Another file lies there, and this was the right one for ours.
            opened.is_ok() || opened == Err(Trouble::OtherPassword) && self.keeper.restore(Some(key), None).is_ok()
        });
        assert!(is_open);
    }
}

fn story(seed: u64) {
    let folder = Folder::new(&format!("{seed}"));
    let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut now = 1_700_000_000;
    keys::time::stop_at(Some(now));
    let first = new_file("one");
    let mut place = Place { all: vec![first.clone()], refuses: seed % 2 == 0 };
    // Some have begun on the second computer too, before they signed in there.
    let has_own = seed % 3 == 0;
    let mut computers: Vec<Computer> =
        ["one", "other"].map(|name| Computer::new(&folder, name, &if has_own && name == "other" { new_file("one") } else { first.clone() })).into();
    computers.iter_mut().take(if has_own { 1 } else { 2 }).for_each(|computer| computer.seen = Some(1));
    // The phone knows only one state, and writes over whatever lies there.
    let mut phone = Vault::open(&first, &Composite::from_password("one")).unwrap();
    let (mut written, mut erased) = (BTreeMap::new(), BTreeSet::new());
    for step in 0..36 {
        now += dice.next(3) as i64;
        keys::time::stop_at(Some(now));
        let words = format!("{seed}-{step}");
        match dice.next(14) {
            what @ 0..=4 => {
                let computer = &mut computers[dice.next(2)];
                let ids: Vec<String> = computer.keeper.vault().unwrap().items().into_iter().map(|item| item.id).collect();
                let id = ids.get(dice.next(ids.len() + 1)).cloned();
                let id = computer.keeper.change(|vault| match (what, id) {
                    (3, Some(id)) => {
                        if dice.next(2) == 0 {
                            vault.remove(&id, "Bin");
                        } else {
                            vault.bring_back(&id);
                        }
                        None
                    }
                    (4, Some(id)) => {
                        vault.erase(&id);
                        erased.insert(id);
                        None
                    }
                    (_, Some(id)) => vault.change(&id, &secret(&words)).then_some(id),
                    _ => Some(vault.add(&secret(&words))),
                });
                written.extend(id.unwrap().map(|id| (words, id)));
            }
            5 => {
                let ids: Vec<String> = phone.items().into_iter().map(|item| item.id).collect();
                let id = match ids.get(dice.next(ids.len() + 1)) {
                    Some(id) => phone.change(id, &secret(&words)).then(|| id.clone()).unwrap(),
                    None => phone.add(&secret(&words)),
                };
                written.insert(words, id);
                place.all.push(phone.file.write(&Composite::from_password("one")).unwrap());
            }
            6 => phone = Vault::open(place.all.last().unwrap(), &Composite::from_password("one")).unwrap_or(phone),
            7 => computers[dice.next(2)].again(),
            9 if dice.next(3) == 0 => computers[dice.next(2)].disturb(&mut dice),
            // Somebody was cut off in the middle of it, and nothing or only a part of it has arrived.
            8 if dice.next(3) == 0 => {
                let last = place.all.last().unwrap();
                let part = last[..last.len() * dice.next(3) / 3].to_vec();
                place.all.push(part);
            }
            _ => computers[dice.next(2)].go(&mut place),
        }
    }
    for _ in 0..40 {
        computers.iter_mut().for_each(|computer| computer.go(&mut place));
    }
    assert!(computers.iter().all(|computer| computer.is_done(&place)), "story {seed}: it never ends");
    let last = Vault::open(place.all.last().unwrap(), &Composite::from_password("one")).unwrap();
    for (name, vault) in [("one", computers[0].keeper.vault().unwrap()), ("other", computers[1].keeper.vault().unwrap()), ("place", &last)] {
        let there = all_in(vault);
        let lost: Vec<_> = written.iter().filter(|(words, id)| !there.contains(*words) && !erased.contains(*id)).collect();
        assert!(lost.is_empty(), "story {seed}: {name} has lost {lost:?}");
        assert_eq!(seen(vault), seen(&last), "story {seed}: {name} is another one than the place");
    }
    // Nobody writes when there is nothing to say.
    let count = place.all.len();
    computers.iter_mut().for_each(|computer| (0..3).for_each(|_| computer.go(&mut place)));
    assert_eq!(place.all.len(), count, "story {seed}: they go on writing");
    keys::time::stop_at(None);
}

#[test]
fn nothing_is_lost_on_the_way() {
    let stories: u64 = std::env::var("STORIES").ok().and_then(|words| words.parse().ok()).unwrap_or(120);
    std::thread::scope(|all| (0..4).for_each(|thread| drop(all.spawn(move || (1..=stories).filter(|number| number % 4 == thread).for_each(story)))));
}

/// The main password is changed here and there, also at the same time, also back to an earlier one, and on a computer whose clock is wrong. The person
/// types whatever they know.
fn story_of_passwords(seed: u64) {
    let folder = Folder::new(&format!("passwords-{seed}"));
    let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut now = 1_700_000_000;
    keys::time::stop_at(Some(now));
    let first = new_file("one");
    let mut place = Place { all: vec![first.clone()], refuses: seed % 2 == 0 };
    let mut computers = ["one", "other"].map(|name| Computer::new(&folder, name, &first));
    computers.iter_mut().for_each(|computer| computer.whose = [Some(Whose::Ours), Some(Whose::Theirs)][dice.next(2)]);
    // What each of them is locked with.
    let mut locked = ["one".to_string(), "one".to_string()];
    let mut written = BTreeSet::new();
    for step in 0..26 {
        now += dice.next(3) as i64;
        let which = dice.next(2);
        keys::time::stop_at(Some(if which == 1 && seed % 3 == 0 { now - 400 * 86_400 } else { now }));
        let words = format!("{seed}-{step}");
        let computer = &mut computers[which];
        match dice.next(9) {
            8 => {
                if dice.next(3) == 0 {
                    computer.disturb(&mut dice);
                }
            }
            0 | 1 => {
                computer.keeper.change(|vault| vault.add(&secret(&words))).unwrap();
                written.insert(words);
            }
            2 => {
                let now = ["one", "two", "three"].into_iter().find(|words| computer.keeper.key().unwrap().is(&Composite::from_password(words))).unwrap();
                let next = ["one", "two", "three"][dice.next(3)];
                computer.settle();
                computer.keeper.change_password(now, next).unwrap();
                locked[which] = next.into();
                computers.iter_mut().filter(|one| !one.passwords.contains(&locked[which])).for_each(|one| one.passwords.push(next.into()));
            }
            3 => computer.again(),
            _ => computer.go(&mut place),
        }
    }
    keys::time::stop_at(Some(now));
    for _ in 0..40 {
        computers.iter_mut().for_each(|computer| computer.go(&mut place));
    }
    assert!(computers.iter().all(|computer| computer.is_done(&place)), "story {seed}: it never ends");
    let [one, other] = &computers;
    assert!(one.keeper.key().unwrap().is(other.keeper.key().unwrap()), "story {seed}: they have different main passwords");
    for computer in &computers {
        let there = all_in(computer.keeper.vault().unwrap());
        assert_eq!(there, written, "story {seed}");
    }
    assert!(Vault::open(place.all.last().unwrap(), one.keeper.key().unwrap()).is_ok(), "story {seed}: the place has another one");
    keys::time::stop_at(None);
}

#[test]
fn all_end_with_the_same_main_password() {
    let stories: u64 = std::env::var("STORIES").ok().and_then(|words| words.parse().ok()).unwrap_or(120);
    std::thread::scope(|all| (0..4).for_each(|thread| drop(all.spawn(move || (1..=stories).filter(|number| number % 4 == thread).for_each(story_of_passwords)))));
}

/// Whoever gets into the cloud of somebody, but does not know the main password, can put there what they want.
#[test]
fn a_file_from_a_stranger_changes_nothing_by_itself() {
    let folder = Folder::new("stranger");
    let mut mine = Computer::new(&folder, "mine", &new_file("one"));
    let bank = mine.keeper.change(|vault| vault.add(&secret("the bank"))).unwrap();
    let older = std::fs::read(&mine.file).unwrap();
    let is_mine = |computer: &Computer, words: &str| computer.keeper.key().unwrap().is(&Composite::from_password(words));

    // One of their own, locked with a password that this person has used elsewhere.
    let mut theirs = Vault::open(&new_file("maria1985"), &Composite::from_password("maria1985")).unwrap();
    theirs.add(&secret("theirs"));
    theirs.file.tree.child_mut("Meta").set("MasterKeyChanged", &keys::time::to_file(keys::time::now() + 100 * 365 * 86_400));
    let theirs = theirs.file.write(&Composite::from_password("maria1985")).unwrap();
    let typed = Composite::from_password("maria1985");
    let before = std::fs::read(&mine.file).unwrap();
    assert_eq!(mine.keeper.meet(&theirs, None, None), Err(Trouble::OtherPassword));
    assert_eq!(mine.keeper.meet(&theirs, Some(&typed), None), Err(Trouble::Stranger));
    assert_eq!(std::fs::read(&mine.file).unwrap(), before, "nothing has happened yet");
    let looked = mine.keeper.meet(&theirs, Some(&typed), Some(Whose::Ours)).unwrap();
    assert!(looked.is_new && looked.is_more && is_mine(&mine, "one"));
    assert_eq!(all_in(mine.keeper.vault().unwrap()), ["the bank", "theirs"].map(String::from).into());
    assert!(Vault::open(&std::fs::read(&mine.file).unwrap(), &typed).is_err());

    // The main password was changed because somebody knows the old one. They can still open an older state, and make a newer one out of it.
    let mut other = Vault::open(&older, &Composite::from_password("one")).unwrap();
    mine.keeper.change_password("one", "two").unwrap();
    keys::time::stop_at(Some(keys::time::now() + 1000));
    other.change(&bank, &secret("not the bank"));
    let lure = other.add(&secret("a lure"));
    let looked = mine.keeper.meet(&other.file.write(&Composite::from_password("one")).unwrap(), None, None).unwrap();
    assert!(looked.is_more && is_mine(&mine, "two"));
    let vault = mine.keeper.vault().unwrap();
    assert_eq!(vault.fields(&bank).unwrap()[PASSWORD].value, "the bank");
    assert!(vault.items().iter().any(|item| item.id == lure), "what is new there may come in");
    keys::time::stop_at(None);
}

/// Two computers have each begun with a main password of their own. Somebody says once which one it shall be, and the other computer knows it then.
#[test]
fn whoever_has_begun_twice_is_asked_once() {
    for whose in [Whose::Ours, Whose::Theirs] {
        let folder = Folder::new(&format!("twice-{whose:?}"));
        let mut first = Computer::new(&folder, "first", &new_file("one"));
        first.keeper.change(|vault| vault.add(&secret("from the first"))).unwrap();
        let mut second = Computer::new(&folder, "second", &new_file("one"));
        second.keeper.change_password("one", "two").unwrap();
        // As if it had never had another one.
        second.keeper.change(|vault| vault.file.tree.child_mut("Meta").child_mut("CustomData").parts.clear()).unwrap();
        second.keeper.change(|vault| vault.add(&secret("from the second"))).unwrap();
        let there = std::fs::read(&first.file).unwrap();
        let typed = Composite::from_password("one");
        assert_eq!(second.keeper.meet(&there, None, None), Err(Trouble::OtherPassword));
        assert_eq!(second.keeper.meet(&there, Some(&typed), None), Err(Trouble::Stranger));
        assert!(second.keeper.meet(&there, Some(&typed), Some(whose)).unwrap().is_more);
        let counts = Composite::from_password(if whose == Whose::Ours { "two" } else { "one" });
        assert!(second.keeper.key().unwrap().is(&counts));
        let there = std::fs::read(&second.file).unwrap();
        if whose == Whose::Ours {
            assert_eq!(first.keeper.meet(&there, None, None), Err(Trouble::OtherPassword));
        }
        first.keeper.meet(&there, Some(&counts), None).unwrap();
        assert!(first.keeper.key().unwrap().is(&counts), "{whose:?}");
        for computer in [&first, &second] {
            assert_eq!(all_in(computer.keeper.vault().unwrap()), ["from the first", "from the second"].map(String::from).into(), "{whose:?}");
        }
    }
}

/// Its beginning says how much work it is to open it, and whoever writes it can choose that.
#[test]
fn a_file_that_would_keep_us_busy_is_not_even_tried() {
    let folder = Folder::new("busy");
    let mut mine = Computer::new(&folder, "mine", &new_file("one"));
    let mut heavy = new_file("one");
    let find = |bytes: &[u8], what: &[u8]| bytes.windows(what.len()).position(|part| part == what).unwrap();
    let memory = find(&heavy, &(8u64 << 10).to_le_bytes());
    heavy[memory..memory + 8].copy_from_slice(&(1u64 << 30).to_le_bytes());
    let turns = find(&heavy, b"I\x08\x00\x00\x00") + 5;
    heavy[turns..turns + 8].copy_from_slice(&60u64.to_le_bytes());
    let begin = std::time::Instant::now();
    assert_eq!(mine.keeper.meet(&heavy, None, None), Err(Trouble::TooLarge));
    assert!(begin.elapsed() < std::time::Duration::from_secs(1));
}

#[test]
fn another_password_counts_everywhere() {
    let folder = Folder::new("password");
    let first = new_file("one");
    keys::time::stop_at(Some(1_800_000_000));
    let open = |name: &str| {
        let file = folder.0.join(name);
        std::fs::write(&file, &first).unwrap();
        let mut keeper = Keeper::new(&folder.0.join(format!("home of {name}")));
        keeper.take(&file, Composite::from_password("one")).unwrap();
        (keeper, file)
    };
    let ((mut here, _), (mut there, file)) = (open("here"), open("there"));
    there.change(|vault| vault.add(&secret("from there"))).unwrap();
    there.change_password("one", "two").unwrap();
    here.change(|vault| vault.add(&secret("from here"))).unwrap();
    let theirs = std::fs::read(&file).unwrap();

    // Nobody can guess that it is the same file, so somebody has to say its password once.
    assert_eq!(here.meet(&theirs, None, None).unwrap_err(), Trouble::OtherPassword);
    assert_eq!(here.meet(&theirs, Some(&Composite::from_password("three")), None).unwrap_err(), Trouble::Password);
    assert_eq!(all_in(here.vault().unwrap()).len(), 1, "nothing has happened yet");
    let looked = here.meet(&theirs, Some(&Composite::from_password("two")), None).unwrap();
    assert!(looked.is_new && looked.is_more);
    here.lock();
    assert_eq!(here.unlock(Composite::from_password("one"), None, None), Err(Trouble::Password));
    here.unlock(Composite::from_password("two"), None, None).unwrap();
    assert_eq!(all_in(here.vault().unwrap()), ["from here", "from there"].map(String::from).into());

    // The other way round ours is the newer one, and theirs hears of it.
    keys::time::stop_at(Some(1_800_000_100));
    here.change_password("two", "four").unwrap();
    let looked = here.meet(&theirs, Some(&Composite::from_password("two")), None).unwrap();
    assert!(!looked.is_new && looked.is_more);
    assert!(here.key().unwrap().is(&Composite::from_password("four")));
    assert!(matches!(here.meet(b"nothing of the kind", None, None).unwrap_err(), Trouble::Damaged(_)));
    here.lock();
    assert_eq!(here.meet(&theirs, None, None).unwrap_err(), Trouble::Locked);
    keys::time::stop_at(None);
}
