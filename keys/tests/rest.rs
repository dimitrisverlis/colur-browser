//! Two computers and a phone with one file between them, and more kinds of changes than in cloud.rs: folders come, move, get other names and go, and
//! some programs do not write down when. Whoever sees a state that lacks something of theirs writes theirs again. That has to come to an end, or
//! they would go on for ever and push every older state out of the place where the file lies.

use base64::prelude::*;
use keys::kdbx::{Element, Part};
use keys::merge::{merge, Held};
use keys::time;
use keys::vault::{Change, Field, Vault, PASSWORD, TITLE};

struct Dice(u64);

impl Dice {
    fn next(&mut self, most: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % most as u64) as usize
    }
}

fn secret(value: &str) -> Change {
    Change {
        fields: [(TITLE, false), (PASSWORD, true)].map(|(name, is_secret)| (name.to_string(), Field { value: value.into(), is_secret })).into(),
        ..Change::default()
    }
}

/// As `bring_in` of keeper.rs.
fn bring_in(ours: &mut Vault, theirs: &Vault) -> bool {
    let known = Held::of(&theirs.file);
    merge(&mut ours.file, &theirs.file);
    Held::of(&ours.file).is_more_than(&known)
}

/// Both look at the place in turns, until nobody writes any more. Gives back how often somebody has.
fn until_rest(here: &mut Vault, there: &mut Vault, place: &mut Vault) -> Option<usize> {
    let (mut writes, mut quiet) = (0, 0);
    for step in 0..200 {
        let one = if step % 2 == 0 { &mut *here } else { &mut *there };
        if bring_in(one, place) {
            *place = one.clone();
            (writes, quiet) = (writes + 1, 0);
        } else if quiet > 2 {
            return Some(writes);
        } else {
            quiet += 1;
        }
    }
    None
}

fn top(vault: &mut Vault) -> &mut Element {
    vault.file.tree.child_mut("Root").child_mut("Group")
}

fn folders(vault: &mut Vault) -> Vec<String> {
    fn go(folder: &Element, all: &mut Vec<String>) {
        all.push(folder.words("UUID"));
        folder.all("Group").for_each(|one| go(one, all));
    }
    let mut all = vec![];
    go(top(vault), &mut all);
    all
}

fn folder_mut<'a>(folder: &'a mut Element, id: &str) -> Option<&'a mut Element> {
    if folder.words("UUID") == id {
        return Some(folder);
    }
    folder.elements_mut().filter(|one| one.name == "Group").find_map(|one| folder_mut(one, id))
}

fn take_out(folder: &mut Element, id: &str) -> Option<Element> {
    let found = folder.take(|one| (one.name == "Entry" || one.name == "Group") && one.words("UUID") == id).pop();
    found.or_else(|| folder.elements_mut().filter(|one| one.name == "Group").find_map(|one| take_out(one, id)))
}

fn new_folder(number: [u8; 16], now: i64) -> Element {
    let mut one = Element::new("Group");
    one.push(Element::with("UUID", &BASE64_STANDARD.encode(number)));
    one.push(Element::with("Name", "Folder"));
    let mut times = Element::new("Times");
    for name in ["LastModificationTime", "CreationTime", "LocationChanged"] {
        times.push(Element::with(name, &time::to_file(now)));
    }
    one.push(times);
    one
}

/// The number of a thing as it stands in the file.
fn in_file(id: &str) -> String {
    BASE64_STANDARD.encode((0..16).map(|at| u8::from_str_radix(&id[at * 2..at * 2 + 2], 16).unwrap()).collect::<Vec<u8>>())
}

fn forget(root: &mut Element, one: &Element, now: i64) {
    let mut mark = Element::new("DeletedObject");
    mark.push(Element::with("UUID", &one.words("UUID")));
    mark.push(Element::with("DeletionTime", &time::to_file(now)));
    root.child_mut("DeletedObjects").push(mark);
    for part in &one.parts {
        if let Part::Element(inside) = part {
            if inside.name == "Entry" || inside.name == "Group" {
                forget(root, inside, now);
            }
        }
    }
}

/// Somebody does something. A careless program does not write down when it has moved or renamed something.
fn something(vault: &mut Vault, dice: &mut Dice, words: &str, now: i64, is_careless: bool) {
    let ids: Vec<String> = vault.items().into_iter().map(|item| item.id).collect();
    let id = ids.get(dice.next(ids.len() + 1)).cloned();
    let all = folders(vault);
    let some = all[dice.next(all.len())].clone();
    match (dice.next(if is_careless { 15 } else { 14 }), id) {
        (0 | 1, Some(id)) => drop(vault.change(&id, &secret(words))),
        (2, Some(id)) => drop(vault.remove(&id, "Bin")),
        (3, Some(id)) => drop(vault.bring_back(&id)),
        (4, Some(id)) => drop(vault.erase(&id)),
        (5, Some(id)) => drop(vault.attach(&id, "file", words.as_bytes())),
        (6, Some(id)) => drop(vault.detach(&id, "file")),
        (7, _) => {
            let number = std::array::from_fn(|_| dice.next(256) as u8);
            folder_mut(top(vault), &some).unwrap().push(new_folder(number, now));
        }
        // Into another folder. One that would lie in itself then goes to the outermost one.
        (what @ 8..=10, id) => {
            let which = if what == 10 && all.len() > 1 { all[1 + dice.next(all.len() - 1)].clone() } else { id.as_deref().map(in_file).unwrap_or_default() };
            if let Some(mut one) = take_out(top(vault), &which) {
                if !is_careless {
                    one.child_mut("Times").set("LocationChanged", &time::to_file(now));
                }
                match folder_mut(top(vault), &some) {
                    Some(place) => place.push(one),
                    None => top(vault).push(one),
                }
            }
        }
        (11, _) => {
            let one = folder_mut(top(vault), &some).unwrap();
            one.set("Name", words);
            if !is_careless {
                one.child_mut("Times").set("LastModificationTime", &time::to_file(now));
            }
        }
        (12, _) => {
            let meta = vault.file.tree.child_mut("Meta");
            let (name, stamp, value) = [("HistoryMaxItems", "SettingsChanged", ["0", "1", "2", "10", "-1"][dice.next(5)]), ("DatabaseName", "DatabaseNameChanged", words)][dice.next(2)];
            meta.set(name, value);
            meta.set(stamp, &time::to_file(now));
        }
        // A copy with the same number, as only a broken program makes one.
        (14, Some(id)) => {
            let one = vault.entry(&id).unwrap().clone();
            folder_mut(top(vault), &some).unwrap().push(one);
        }
        // A folder goes for good with all that is in it.
        (13, _) if some != all[0] => {
            let one = take_out(top(vault), &some).unwrap();
            forget(vault.file.tree.child_mut("Root"), &one, now);
        }
        _ => drop(vault.add(&secret(words))),
    }
}

fn story(seed: u64, is_careless: bool, is_apart: bool) -> Option<usize> {
    let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut now = 1_800_000_000;
    time::stop_at(Some(now));
    let mut here = Vault::new("Passwords");
    // Some have begun on the second computer too, before they signed in there.
    let mut there = if is_apart { Vault::new("Passwords") } else { here.clone() };
    let (mut place, mut phone) = (here.clone(), here.clone());
    for step in 0..30 {
        now += dice.next(3) as i64;
        time::stop_at(Some(now));
        let words = format!("{seed}-{step}");
        match dice.next(6) {
            0 | 1 => something(&mut here, &mut dice, &words, now, false),
            2 | 3 => something(&mut there, &mut dice, &words, now, false),
            4 => {
                something(&mut phone, &mut dice, &words, now, is_careless);
                place = phone.clone();
                bring_in(&mut here, &place);
                bring_in(&mut there, &place);
            }
            _ => {
                bring_in(&mut here, &place);
                place = here.clone();
                phone = place.clone();
            }
        }
    }
    let writes = until_rest(&mut here, &mut there, &mut place);
    time::stop_at(None);
    writes
}

fn stories(is_careless: bool, is_apart: bool) {
    let count: u64 = std::env::var("STORIES").ok().and_then(|words| words.parse().ok()).unwrap_or(400);
    // Each thread has a clock of its own.
    std::thread::scope(|all| {
        for thread in 0..4 {
            all.spawn(move || {
                for seed in (1..=count).filter(|seed| seed % 4 == thread) {
                    let writes = story(seed, is_careless, is_apart);
                    assert!(writes.is_some_and(|writes| writes < 8), "story {seed}: {writes:?}");
                }
            });
        }
    });
}

#[test]
fn two_computers_come_to_rest() {
    stories(false, false);
}

#[test]
fn also_when_each_has_begun_on_its_own() {
    stories(false, true);
}

#[test]
fn also_with_a_phone_that_does_not_write_down_when() {
    stories(true, false);
}

#[test]
fn also_with_both_of_that() {
    stories(true, true);
}
