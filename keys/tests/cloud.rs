//! The same passwords on several computers and on a phone, with one file at Google, Microsoft or Dropbox between them. What the browser does there
//! step by step (vault-cloud.sys.mjs) is told here as thousands of stories in which others write between any two of its steps. In the end everybody
//! has everything. A phone that only writes over the file with what it knew takes nothing away either.

use keys::kdbx::{Composite, Kdf};
use keys::keeper::{Keeper, Trouble};
use keys::vault::{Change, Field, Vault, PASSWORD, TITLE};
use sha2::{Digest, Sha256};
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

fn sum_of(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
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
    /// A new state was locked and is on its way, for those who knew the place up to there.
    Sending(Vec<u8>, usize),
}

struct Computer {
    keeper: Keeper,
    file: PathBuf,
    /// Up to which state of the place everything is here, and the sum of our own file when nothing in it was missing there.
    seen: usize,
    same: [u8; 32],
    step: Step,
}

impl Computer {
    fn sum(&self) -> [u8; 32] {
        sum_of(&std::fs::read(&self.file).unwrap())
    }

    /// Whether the last of these lacks something that is here.
    fn take(&mut self, some: &[Vec<u8>]) -> bool {
        some.iter().map(|bytes| self.keeper.meet(bytes, None).unwrap().is_more).last().unwrap_or(false)
    }

    /// One step. Anything can happen before the next one.
    fn go(&mut self, place: &mut Place) {
        match std::mem::replace(&mut self.step, Step::Rest) {
            Step::Rest if place.all.len() > self.seen => {
                let is_more = self.take(&place.all[self.seen..]);
                self.seen = place.all.len();
                // Only the last state counts: what lies under it nobody sees any more.
                self.same = if is_more { [0; 32] } else { self.sum() };
            }
            Step::Rest if self.sum() != self.same => self.step = Step::Sending(std::fs::read(&self.file).unwrap(), self.seen),
            Step::Rest => {}
            Step::Sending(bytes, seen) => {
                if place.refuses && place.all.len() != seen {
                    return;
                }
                self.same = sum_of(&bytes);
                // Whatever came in between lies under ours now. It comes in here, and then ours is another one than that which was sent.
                self.take(&place.all[seen..]);
                place.all.push(bytes);
                self.seen = place.all.len();
            }
        }
    }

    fn is_done(&self, place: &Place) -> bool {
        matches!(self.step, Step::Rest) && self.seen == place.all.len() && self.sum() == self.same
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
    let mut computers: Vec<Computer> = (0..2)
        .map(|number| {
            let file = folder.0.join(format!("{number}.kdbx"));
            let is_other = has_own && number == 1;
            std::fs::write(&file, if is_other { new_file("one") } else { first.clone() }).unwrap();
            let mut keeper = Keeper::new(&folder.0.join(format!("home {number}")));
            keeper.take(&file, Composite::from_password("one")).unwrap();
            let (seen, same) = if is_other { (0, [0; 32]) } else { (1, sum_of(&first)) };
            Computer { keeper, file, seen, same, step: Step::Rest }
        })
        .collect();
    // The phone knows only one state, and writes over whatever lies there.
    let mut phone = Vault::open(&first, &Composite::from_password("one")).unwrap();
    let (mut written, mut erased) = (BTreeMap::new(), BTreeSet::new());
    for step in 0..34 {
        now += dice.next(3) as i64;
        keys::time::stop_at(Some(now));
        let words = format!("{seed}-{step}");
        match dice.next(12) {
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
            6 => phone = Vault::open(place.all.last().unwrap(), &Composite::from_password("one")).unwrap(),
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
    assert_eq!(here.meet(&theirs, None).unwrap_err(), Trouble::OtherPassword);
    assert_eq!(here.meet(&theirs, Some(Composite::from_password("three"))).unwrap_err(), Trouble::Password);
    assert_eq!(all_in(here.vault().unwrap()).len(), 1, "nothing has happened yet");
    let looked = here.meet(&theirs, Some(Composite::from_password("two"))).unwrap();
    assert!(looked.is_new && looked.is_more);
    here.lock();
    assert_eq!(here.unlock(Composite::from_password("one")), Err(Trouble::Password));
    here.unlock(Composite::from_password("two")).unwrap();
    assert_eq!(all_in(here.vault().unwrap()), ["from here", "from there"].map(String::from).into());

    // The other way round ours is the newer one, and theirs hears of it.
    keys::time::stop_at(Some(1_800_000_100));
    here.change_password("two", "four").unwrap();
    let looked = here.meet(&theirs, Some(Composite::from_password("two"))).unwrap();
    assert!(!looked.is_new && looked.is_more);
    assert!(here.key().unwrap().is(&Composite::from_password("four")));
    assert!(matches!(here.meet(b"nothing of the kind", None).unwrap_err(), Trouble::Damaged(_)));
    here.lock();
    assert_eq!(here.meet(&theirs, None).unwrap_err(), Trouble::Locked);
    keys::time::stop_at(None);
}
