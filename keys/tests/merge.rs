//! Thousands of stories in which two or three devices change the same file at the same time. Whichever way it goes, all of them come to the
//! same end, and nothing that somebody has written is lost.

use keys::merge::merge;
use keys::time;
use keys::vault::{Change, Field, Vault, PASSWORD, TITLE};
use std::collections::{BTreeMap, BTreeSet};

/// Numbers that come in the same order each time, so that a story can be told again.
struct Dice(u64);

impl Dice {
    fn next(&mut self, most: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % most as u64) as usize
    }
}

fn word(name: &str, value: &str, is_secret: bool) -> Change {
    Change { fields: [(name.to_string(), Field { value: value.into(), is_secret })].into(), ..Change::default() }
}

fn copy(vault: &Vault) -> Vault {
    let file = &vault.file;
    Vault {
        file: keys::kdbx::File {
            version: file.version,
            cipher: file.cipher,
            is_packed: file.is_packed,
            kdf: file.kdf.clone(),
            public: file.public.clone(),
            binaries: file.binaries.clone(),
            tree: file.tree.clone(),
        },
    }
}

/// Everything that a person could see of it.
fn seen(vault: &Vault) -> BTreeMap<String, String> {
    vault
        .items()
        .into_iter()
        .map(|item| {
            let words = |fields: &BTreeMap<String, Field>| {
                fields.iter().filter(|(_, field)| !field.value.is_empty()).map(|(name, field)| format!("{name}={}", field.value)).collect::<Vec<_>>().join(",")
            };
            let earlier: Vec<_> = vault.earlier(&item.id).iter().map(|(when, fields)| format!("{when}:{}", words(fields))).collect();
            let files: Vec<_> = item.files.iter().map(|name| format!("{name}={:?}", vault.attachment(&item.id, name).map(|bytes| bytes.to_vec()))).collect();
            (
                item.id.clone(),
                format!(
                    "{} gone:{} changed:{} files:{} before:{}",
                    words(&vault.fields(&item.id).unwrap()),
                    item.is_gone,
                    item.changed,
                    files.join(","),
                    earlier.join("|")
                ),
            )
        })
        .collect()
}

/// All passwords that stand anywhere in it.
fn written(vault: &Vault) -> BTreeSet<String> {
    vault
        .items()
        .iter()
        .flat_map(|item| std::iter::once(vault.fields(&item.id).unwrap()).chain(vault.earlier(&item.id).into_iter().map(|(_, fields)| fields)))
        .filter_map(|fields| fields.get(PASSWORD).map(|field| field.value.clone()))
        .collect()
}

fn into(ours: &mut Vault, theirs: &Vault) {
    merge(&mut ours.file, &theirs.file);
}

fn story(seed: u64) {
    let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut now = 1_700_000_000;
    time::stop_at(Some(now));
    let mut first = Vault::new("Passwords");
    // No limit here, or it could not be told what was lost.
    first.file.tree.child_mut("Meta").set("HistoryMaxItems", "-1");
    for number in 0..4 {
        first.add(&word(TITLE, &format!("at first {number}"), false));
    }
    let count = 2 + dice.next(2);
    let mut devices: Vec<Vault> = (0..count).map(|_| copy(&first)).collect();
    let (mut all, mut erased) = (BTreeMap::new(), BTreeSet::new());
    for step in 0..6 + dice.next(20) {
        // Often several things happen in the same second.
        now += dice.next(3) as i64;
        time::stop_at(Some(now));
        let which = dice.next(count);
        let ids: Vec<String> = devices[which].items().into_iter().map(|item| item.id).collect();
        let id = ids.get(dice.next(ids.len().max(1))).cloned().unwrap_or_default();
        let device = &mut devices[which];
        match dice.next(9) {
            0..=3 => {
                let words = format!("{seed}-{step}-{which}");
                if device.change(&id, &word(PASSWORD, &words, true)) {
                    all.insert(words, id);
                }
            }
            4 => {
                let words = format!("{seed}-{step}-{which}");
                let id = device.add(&word(PASSWORD, &words, true));
                all.insert(words, id);
            }
            5 => {
                device.remove(&id, &format!("Bin {which}"));
            }
            6 => {
                device.bring_back(&id);
            }
            7 => {
                if dice.next(3) == 0 && device.erase(&id) {
                    erased.insert(id);
                } else {
                    device.attach(&id, "file", &[step as u8, which as u8]);
                }
            }
            _ => {
                let other = copy(&devices[dice.next(count)]);
                into(&mut devices[which], &other);
            }
        }
    }
    // In the end each hears of all the others, in whatever order.
    for _ in 0..count {
        for one in 0..count {
            for other in 0..count {
                let there = copy(&devices[(one + other) % count]);
                into(&mut devices[one], &there);
            }
        }
    }
    let ends: Vec<_> = devices.iter().map(seen).collect();
    for end in &ends[1..] {
        assert_eq!(&ends[0], end, "story {seed}: they do not come to the same end");
    }
    let before = seen(&devices[0]);
    let there = copy(&devices[1]);
    into(&mut devices[0], &there);
    assert_eq!(before, seen(&devices[0]), "story {seed}: once more changes something");
    let left = written(&devices[0]);
    for (words, id) in &all {
        assert!(left.contains(words) || erased.contains(id), "story {seed}: {words} is lost");
    }
    time::stop_at(None);
}

#[test]
fn all_devices_come_to_the_same_end_and_nothing_is_lost() {
    let stories: u64 = std::env::var("STORIES").ok().and_then(|words| words.parse().ok()).unwrap_or(600);
    // Each thread has a clock of its own.
    std::thread::scope(|all| (0..4).for_each(|thread| drop(all.spawn(move || (1..=stories).filter(|number| number % 4 == thread).for_each(story)))));
}

#[test]
fn a_program_that_only_writes_over_it_takes_nothing_away() {
    time::stop_at(Some(1_700_000_000));
    let mut ours = Vault::new("Passwords");
    let old = ours.add(&word(TITLE, "old", false));
    // The phone still has the older file, changes one thing, and puts that in the place of ours.
    let mut phone = copy(&ours);
    time::stop_at(Some(1_700_000_100));
    let new = ours.add(&word(TITLE, "new", false));
    time::stop_at(Some(1_700_000_200));
    phone.change(&old, &word(PASSWORD, "from the phone", true));
    into(&mut ours, &phone);
    assert_eq!(ours.fields(&old).unwrap()[PASSWORD].value, "from the phone");
    assert_eq!(ours.fields(&new).unwrap()[TITLE].value, "new");
    time::stop_at(None);
}
