//! The main keys that a file had before, each with the time since when it does not count any more. They stand inside of the locked file. So when two
//! copies have different main passwords, each of them can tell which one was chosen later. And a file from somebody who does not know ours cannot
//! pretend that it has come out of ours.
//!
//! Only the last one stands there itself, for a device that has not heard of the new one yet. Of all others there is a sum: that is enough to know
//! them again, and nobody can open an older copy with it.
//!
//! Beside them stands when somebody has chosen a new one without knowing the old one, so that every device can say it (keeper.rs).

use crate::kdbx::{sha256, Composite, Element};
use crate::time;
use crate::vault::Vault;
use base64::prelude::*;

/// Where they stand, among what programs may leave there for themselves: one for each key, with its sum behind it.
const NAME: &str = "keys.before.";
/// And one for each time when nobody knew the one before, with that time behind it. Whatever a copy does not have comes along when two are joined
/// (merge.rs).
const RENEWED: &str = "keys.renewed.";

fn name_of(key: &Composite) -> String {
    let sum = sha256(&[b"keys.before", key.bytes()]);
    format!("{NAME}{}", sum[..16].iter().map(|byte| format!("{byte:02x}")).collect::<String>())
}

struct Retired {
    name: String,
    when: i64,
    key: Option<Composite>,
}

fn read(item: &Element) -> Option<Retired> {
    let name = item.words("Key");
    if !name.starts_with(NAME) {
        return None;
    }
    let words = item.words("Value");
    let (when, key) = words.split_once(' ').unwrap_or((&words, ""));
    // One that does not belong to its sum counts as none.
    let key = BASE64_STANDARD.decode(key).ok().and_then(|bytes| bytes.try_into().ok()).map(Composite::from_bytes).filter(|key| name_of(key) == name);
    Some(Retired { when: when.parse().ok()?, name, key })
}

/// The last one first.
fn all(vault: &Vault) -> Vec<Retired> {
    let mut all: Vec<_> = vault.file.tree.child("Meta").and_then(|meta| meta.child("CustomData")).into_iter().flat_map(|list| list.all("Item")).filter_map(read).collect();
    all.sort_by(|one, other| (other.when, &other.name).cmp(&(one.when, &one.name)));
    all
}

/// Writes these down, and only for the last of them the key itself.
fn put(vault: &mut Vault, mut these: Vec<Retired>) {
    these.sort_by(|one, other| (other.when, &other.name).cmp(&(one.when, &one.name)));
    let list = vault.file.tree.child_mut("Meta").child_mut("CustomData");
    list.take(|one| one.name == "Item" && one.words("Key").starts_with(NAME));
    for (at, one) in these.into_iter().enumerate() {
        let key = one.key.filter(|_| at == 0).map_or(String::new(), |key| format!(" {}", BASE64_STANDARD.encode(key.bytes())));
        let mut item = Element::new("Item");
        item.push(Element::with("Key", &one.name));
        item.push(Element::with("Value", &format!("{}{key}", one.when)));
        list.push(item);
    }
}

/// Somebody has only shown a finger or a PIN for the new one.
pub fn note_renewal(vault: &mut Vault, when: i64) {
    let list = vault.file.tree.child_mut("Meta").child_mut("CustomData");
    let mut item = Element::new("Item");
    item.push(Element::with("Key", &format!("{RENEWED}{when}")));
    item.push(Element::with("Value", "yes"));
    list.push(item);
}

/// When that was, each time, by the clock of the computer on which it happened.
pub fn renewals(vault: &Vault) -> Vec<i64> {
    let list = vault.file.tree.child("Meta").and_then(|meta| meta.child("CustomData"));
    list.into_iter().flat_map(|list| list.all("Item")).filter_map(|item| item.words("Key").strip_prefix(RENEWED)?.parse().ok()).collect()
}

/// The one from just before the one that counts now.
pub fn last(vault: &Vault) -> Option<Composite> {
    all(vault).into_iter().next()?.key
}

pub fn has(vault: &Vault, key: &Composite) -> bool {
    since(vault, key).is_some()
}

fn since(vault: &Vault, key: &Composite) -> Option<i64> {
    let name = name_of(key);
    all(vault).into_iter().find(|one| one.name == name).map(|one| one.when)
}

/// From now on this one does not count any more. A clock that goes wrong cannot bring that about for an earlier time than the last one.
pub fn retire(vault: &mut Vault, key: &Composite) {
    let mut these = all(vault);
    let when = time::now().max(these.first().map_or(0, |last| last.when + 1));
    let name = name_of(key);
    these.retain(|one| one.name != name);
    these.push(Retired { name, when, key: Some(key.clone()) });
    put(vault, these);
}

/// What the other copy knows about it comes in too.
pub fn join(ours: &mut Vault, theirs: &Vault) {
    let (mut these, others) = (all(ours), all(theirs));
    if others.is_empty() {
        return;
    }
    for other in others {
        match these.iter_mut().find(|one| one.name == other.name) {
            Some(one) => {
                one.when = one.when.max(other.when);
                one.key = one.key.take().or(other.key);
            }
            None => these.push(other),
        }
    }
    put(ours, these);
}

/// Whether theirs is the one that was chosen later. Nobody can tell when neither copy has ever had the main key of the other one.
pub fn is_theirs_later(ours: &Vault, key: &Composite, theirs: &Vault, their_key: &Composite) -> Option<bool> {
    let (our_end, their_end) = (since(theirs, key), since(ours, their_key));
    match (our_end, their_end) {
        (None, None) => None,
        // Both computers have to come to the same answer.
        (one, other) if one == other => Some(their_key.bytes() > key.bytes()),
        (one, other) => Some(one > other),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(words: &str) -> Composite {
        Composite::from_password(words)
    }

    #[test]
    fn the_later_one_counts_on_both_sides() {
        time::stop_at(Some(1_800_000_000));
        let mut here = Vault::new("a");
        let there = here.clone();
        assert_eq!(is_theirs_later(&here, &key("one"), &there, &key("two")), None);
        // Here: one, then two.
        retire(&mut here, &key("one"));
        assert_eq!(is_theirs_later(&here, &key("two"), &there, &key("one")), Some(false));
        assert_eq!(is_theirs_later(&there, &key("one"), &here, &key("two")), Some(true));
        // And then one again, on a computer whose clock is years behind.
        let mut again = here.clone();
        time::stop_at(Some(1_600_000_000));
        retire(&mut again, &key("two"));
        assert_eq!(is_theirs_later(&here, &key("two"), &again, &key("one")), Some(true));
        assert_eq!(is_theirs_later(&again, &key("one"), &here, &key("two")), Some(false));
        join(&mut here, &again);
        assert_eq!(all(&here).iter().map(|one| (one.name == name_of(&key("two")), one.when, one.key.is_some())).collect::<Vec<_>>(), [(true, 1_800_000_001, true), (false, 1_800_000_000, false)]);
        assert!(last(&here).unwrap().is(&key("two")) && has(&here, &key("one")));
        time::stop_at(None);
    }

    /// Whoever writes a file can write anything into this list, but not the sum of a key that they do not know.
    #[test]
    fn a_key_that_does_not_belong_to_its_sum_is_none() {
        let mut theirs = Vault::new("a");
        retire(&mut theirs, &key("theirs"));
        let list = theirs.file.tree.child_mut("Meta").child_mut("CustomData");
        let item = list.elements_mut().find(|one| one.words("Key").starts_with(NAME)).unwrap();
        item.set("Value", &format!("1900000000 {}", BASE64_STANDARD.encode(key("another").bytes())));
        assert!(last(&theirs).is_none() && has(&theirs, &key("theirs")) && !has(&theirs, &key("another")));
    }
}
