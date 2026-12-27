//! The main keys that a file had before, each with the time since when it does not count any more. They stand inside of the locked file. So when two
//! copies have different main passwords, each of them can tell which one was chosen later. And a file from somebody who does not know ours cannot
//! pretend that it has come out of ours.

use crate::kdbx::{sha256, Composite, Element};
use crate::time;
use crate::vault::Vault;
use base64::prelude::*;

/// Where they stand, among what programs may leave there for themselves: one for each key, with a part of its sum behind it.
pub(crate) const NAME: &str = "keys.before.";

fn name_of(key: &Composite) -> String {
    let sum = sha256(&[b"keys.before", key.bytes()]);
    format!("{NAME}{}", sum[..8].iter().map(|byte| format!("{byte:02x}")).collect::<String>())
}

fn read(item: &Element) -> Option<(Composite, i64)> {
    if !item.words("Key").starts_with(NAME) {
        return None;
    }
    let words = item.words("Value");
    let (when, key) = words.split_once(' ')?;
    Some((Composite::from_bytes(BASE64_STANDARD.decode(key).ok()?.try_into().ok()?), when.parse().ok()?))
}

/// The last one first.
pub fn all(vault: &Vault) -> Vec<(Composite, i64)> {
    let mut all: Vec<_> = vault.file.tree.child("Meta").and_then(|meta| meta.child("CustomData")).into_iter().flat_map(|list| list.all("Item")).filter_map(read).collect();
    all.sort_by(|(one, first), (other, second)| second.cmp(first).then_with(|| other.bytes().cmp(one.bytes())));
    all
}

fn since(vault: &Vault, key: &Composite) -> Option<i64> {
    all(vault).into_iter().find(|(one, _)| one.is(key)).map(|(_, when)| when)
}

fn put(vault: &mut Vault, key: &Composite, when: i64) {
    let name = name_of(key);
    let list = vault.file.tree.child_mut("Meta").child_mut("CustomData");
    list.take(|one| one.name == "Item" && one.words("Key") == name);
    let mut item = Element::new("Item");
    item.push(Element::with("Key", &name));
    item.push(Element::with("Value", &format!("{when} {}", BASE64_STANDARD.encode(key.bytes()))));
    list.push(item);
}

/// From now on this one does not count any more. A clock that goes wrong cannot bring that about for an earlier time than the last one.
pub fn retire(vault: &mut Vault, key: &Composite) {
    let last = all(vault).first().map_or(0, |(_, when)| *when);
    put(vault, key, time::now().max(last + 1));
}

/// What the other copy knows about it comes in too.
pub fn join(ours: &mut Vault, theirs: &Vault) {
    for (key, when) in all(theirs) {
        if since(ours, &key).is_none_or(|known| known < when) {
            put(ours, &key, when);
        }
    }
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
        assert_eq!(all(&here).iter().map(|(key, when)| (key.is(&self::key("two")), *when)).collect::<Vec<_>>(), [(true, 1_800_000_001), (false, 1_800_000_000)]);
        time::stop_at(None);
    }
}
