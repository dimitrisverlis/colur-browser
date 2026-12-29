//! An older copy of the file beside the one of now: what has gone since, or was otherwise then, and how somebody gets some of it back. Nothing that is
//! here is lost by that: how a thing is now stays in its history.

use crate::kdbx::{sha256, Element};
use crate::passkey;
use crate::time;
use crate::vault::{hex, id_of, kind_of, lay, new_id, note_change, ours_of, put_before, set_ours, set_time, strings, tags, Id, Item, Kind, Ours, Vault};
use base64::prelude::*;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

/// A thing of the older copy that is not the same any more.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Then {
    pub id: Id,
    pub kind: Kind,
    pub title: String,
    pub user: String,
    pub sites: Vec<String>,
    /// When it was changed last before that copy.
    pub changed: i64,
    /// It is not here any more, or lies among what was deleted.
    pub is_gone: bool,
    /// The names of what was otherwise. Of files and tags only that they were.
    pub others: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Compared {
    pub then: Vec<Then>,
    /// How many are the same in both.
    pub same: usize,
    /// How many are only here, because they have come since.
    pub new: usize,
}

pub const FILES: &str = "files";
pub const TAGS: &str = "tags";
/// All parts of a passkey together, because nobody can tell them apart.
pub const PASSKEY: &str = "passkey";

/// Everything that somebody has written into a thing, by its name. Of what is secret there is only a sum, and whoever compares needs no more.
fn face(vault: &Vault, entry: &Element) -> BTreeMap<String, [u8; 32]> {
    let mut face: BTreeMap<String, [u8; 32]> = BTreeMap::new();
    let mut more = vec![];
    let mut add = |name: &str, words: &str| {
        let sum = sha256(&[name.as_bytes(), b"\0", words.as_bytes()]);
        more.push((name.to_string(), sum));
    };
    for (name, value) in strings(entry).filter(|(_, value)| !value.text().is_empty()) {
        add(&name, value.text());
    }
    for (name, sum) in more {
        let place = if passkey::is_of_passkey(&name) { PASSKEY.into() } else { name };
        // Several of them count as one, in the order of their names.
        let before = face.get(&place).copied().unwrap_or_default();
        face.insert(place, sha256(&[&before, &sum]));
    }
    let mut files: Vec<_> = entry
        .all("Binary")
        .filter_map(|one| {
            let at = one.child("Value")?.attribute("Ref")?.parse::<usize>().ok()?;
            Some(sha256(&[one.words("Key").as_bytes(), b"\0", &sha256(&[&vault.file.binaries.get(at)?.bytes])]))
        })
        .collect();
    files.sort();
    if !files.is_empty() {
        face.insert(FILES.into(), sha256(&[&files.concat()]));
    }
    let tags: BTreeSet<_> = tags(entry).into_iter().collect();
    if !tags.is_empty() {
        face.insert(TAGS.into(), sha256(&[tags.into_iter().collect::<Vec<_>>().join(";").as_bytes()]));
    }
    face
}

/// Whatever lies in the bin does not count as there, on either side.
fn living(vault: &Vault) -> HashMap<Id, (Item, BTreeMap<String, [u8; 32]>)> {
    let mut all = HashMap::new();
    vault.each(|item, entry| {
        if !item.is_gone {
            all.insert(item.id.clone(), (item, face(vault, entry)));
        }
    });
    all
}

/// Those that came back out of an older copy: the number that each had there, and the one that it has now (`renewed`).
fn renamed(vault: &Vault) -> HashMap<Id, Id> {
    let mut all = HashMap::new();
    vault.each(|item, entry| {
        if let Some(was) = ours_of(entry).and_then(|ours| ours.was) {
            all.insert(was, item.id);
        }
    });
    all
}

/// What was in the older one and is not here like that. The newest changes stand first.
pub fn compare(now: &Vault, then: &Vault) -> Compared {
    let (here, there, renamed) = (living(now), living(then), renamed(now));
    let own = |id: &Id| here.get_key_value(id).or_else(|| here.get_key_value(renamed.get(id)?));
    let known: HashSet<&Id> = there.keys().filter_map(|id| own(id).map(|(id, _)| id)).collect();
    let mut compared = Compared { new: here.keys().filter(|id| !known.contains(id)).count(), ..Default::default() };
    for (id, (item, old)) in there {
        let new = own(&id).map(|(_, (_, face))| face);
        if new == Some(&old) {
            compared.same += 1;
            continue;
        }
        let others = new.map_or(vec![], |new| old.keys().chain(new.keys()).collect::<BTreeSet<_>>().into_iter().filter(|name| old.get(*name) != new.get(*name)).cloned().collect());
        compared.then.push(Then { kind: item.kind, title: item.title, user: item.user, sites: item.sites, changed: item.changed, is_gone: new.is_none(), others, id });
    }
    compared.then.sort_by(|one, other| (other.changed, &one.title, &one.id).cmp(&(one.changed, &other.title, &other.id)));
    compared
}

/// Brings these back as they were then. One that is here gets what it had, and one that has gone is there again. Gives back how many these were.
pub fn bring(now: &mut Vault, then: &Vault, ids: &[Id]) -> usize {
    let most = now.most();
    let mut renamed = renamed(now);
    let mut count = 0;
    for there in ids {
        let Some(old) = then.entry(there) else { continue };
        // One that came back before is not put here a second time.
        let id = if now.entry(there).is_some() { there } else { renamed.get(there).unwrap_or(there) };
        // The files lie elsewhere in the file, and there under other numbers.
        let mut old = old.clone();
        for binary in old.elements_mut().filter(|one| one.name == "Binary") {
            let value = binary.child_mut("Value");
            let bytes = value.attribute("Ref").and_then(|at| at.parse::<usize>().ok()).and_then(|at| then.file.binaries.get(at)).map(|one| one.bytes.clone());
            if let Some(bytes) = bytes {
                let at = lay(&mut now.file.binaries, &bytes);
                value.set_attribute("Ref", &at.to_string());
            }
        }
        let is_there = now.entry(id).is_some();
        if is_there {
            if now.items().iter().any(|item| item.id == *id && item.is_gone) {
                now.bring_back(id);
            }
            let entry = now.entry_mut(id).expect("it was there a moment ago");
            let before = entry.clone();
            // Which programs it may go to is not turned back: somebody can have taken one of them its permission since. And of a passkey the site knows
            // only the newest one.
            let is_of_passkey = |one: &Element| one.name == "String" && passkey::is_of_passkey(&one.words("Key"));
            let has_passkey = entry.elements().any(is_of_passkey);
            let written = |one: &Element| matches!(one.name.as_str(), "String" | "Binary" | "Tags") && !(has_passkey && is_of_passkey(one));
            entry.take(written);
            let mut old = old;
            for one in old.take(written) {
                put_before(&["AutoType", "CustomData", "History"], entry, one);
            }
            note_change(entry, before, most);
        } else {
            let new = renewed(old);
            renamed.insert(there.clone(), id_of(&new));
            put_before(&["Group"], now.root_mut(), new);
        }
        count += 1;
    }
    count
}

/// One that was deleted for good comes under another number: every other device knows by its old one that it has to go.
fn renewed(mut entry: Element) -> Element {
    let was = Some(id_of(&entry));
    entry.set("UUID", &BASE64_STANDARD.encode(new_id()));
    entry.take(|one| one.name == "History");
    let ours = ours_of(&entry);
    let kind = kind_of(&entry, ours.as_ref());
    let Ours { login, is_star, .. } = ours.unwrap_or_default();
    set_ours(&mut entry, &Ours { kind, login, is_star, was, ..Default::default() });
    let now = time::now();
    for name in ["LastModificationTime", "LocationChanged"] {
        set_time(&mut entry, name, now);
    }
    entry
}

/// The number of a thing as another file of this kind writes it.
pub fn is_same_root(one: &Vault, other: &Vault) -> bool {
    let root = |vault: &Vault| vault.file.tree.child("Root").and_then(|root| root.child("Group")).map(|group| hex(&group.words("UUID")));
    root(one).is_some_and(|id| !id.is_empty() && Some(id) == root(other))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::{uuid_words, Change, Field, PASSWORD, TITLE};

    fn change(fields: &[(&str, &str)]) -> Change {
        Change { fields: fields.iter().map(|(name, value)| (name.to_string(), Field { value: value.to_string(), is_secret: *name == PASSWORD })).collect(), ..Default::default() }
    }

    fn password(vault: &Vault, id: &str) -> String {
        vault.fields(id).and_then(|mut fields| fields.remove(PASSWORD)).map(Field::into_words).unwrap_or_default()
    }

    #[test]
    fn what_was_otherwise_is_found_and_comes_back() {
        let mut vault = Vault::new("a");
        let same = vault.add(&change(&[(TITLE, "Same"), (PASSWORD, "s")]));
        let changed = vault.add(&change(&[(TITLE, "Changed"), (PASSWORD, "old"), ("Notes", "a note")]));
        let binned = vault.add(&change(&[(TITLE, "Binned"), (PASSWORD, "b")]));
        let erased = vault.add(&change(&[(TITLE, "Erased"), (PASSWORD, "e")]));
        vault.attach(&changed, "codes.txt", b"1 2 3");
        vault.attach(&erased, "letter.txt", b"a letter");
        let then = vault.clone();

        vault.change(&changed, &change(&[(PASSWORD, "new"), ("Notes", "")]));
        vault.detach(&changed, "codes.txt");
        vault.remove(&binned, "Bin");
        vault.erase(&erased);
        let new = vault.add(&change(&[(TITLE, "New")]));
        vault.tidy();

        let compared = compare(&vault, &then);
        assert_eq!((compared.same, compared.new, compared.then.len()), (1, 1, 3));
        let of = |id: &str| compared.then.iter().find(|one| one.id == id).unwrap();
        assert!(!of(&changed).is_gone && of(&binned).is_gone && of(&erased).is_gone);
        assert_eq!(of(&changed).others, ["Notes", PASSWORD, FILES]);
        assert!(!compared.then.iter().any(|one| one.id == same));

        assert_eq!(bring(&mut vault, &then, &[changed.clone(), binned.clone(), erased.clone(), "0123".into()]), 3);
        assert_eq!((password(&vault, &changed), password(&vault, &binned)), ("old".into(), "b".into()));
        assert_eq!(*vault.attachment(&changed, "codes.txt").unwrap(), *b"1 2 3");
        // How it was a moment ago stands in its history.
        assert_eq!(vault.earlier(&changed)[0].1[PASSWORD].value, "new");
        let living: Vec<_> = vault.items().into_iter().filter(|item| !item.is_gone).collect();
        assert_eq!(living.len(), 5);
        let again = living.iter().find(|item| item.title == "Erased").unwrap();
        assert!(again.id != erased, "other devices would delete it once more");
        assert_eq!(*vault.attachment(&again.id, "letter.txt").unwrap(), *b"a letter");
        assert!(vault.entry(&new).is_some() && vault.entry(&uuid_words("")).is_none());

        // Everything is here again as it was then, also the one that has another number now.
        let compared = compare(&vault, &then);
        assert_eq!((compared.same, compared.new, compared.then.len()), (4, 1, 0), "{compared:?}");
        assert_eq!(bring(&mut vault, &then, std::slice::from_ref(&erased)), 1);
        assert_eq!(vault.items().len(), 5, "never twice");
        vault.remove(&again.id, "Bin");
        assert!(compare(&vault, &then).then.iter().any(|one| one.id == erased && one.is_gone));
        bring(&mut vault, &then, std::slice::from_ref(&erased));
        assert!(vault.items().len() == 5 && vault.items().iter().all(|item| !item.is_gone));
    }

    #[test]
    fn a_permission_that_was_taken_away_does_not_come_back() {
        let mut vault = Vault::new("a");
        let id = vault.add(&Change { ours: Some(Ours { programs: vec![serde_json::json!({ "file": "steam.exe" })], ..Default::default() }), ..change(&[(TITLE, "Steam"), (PASSWORD, "old")]) });
        let then = vault.clone();
        vault.change(&id, &Change { ours: Some(Ours::default()), ..change(&[(PASSWORD, "new")]) });
        bring(&mut vault, &then, std::slice::from_ref(&id));
        assert_eq!((password(&vault, &id).as_str(), vault.items()[0].ours.programs.len()), ("old", 0));
        vault.erase(&id);
        bring(&mut vault, &then, std::slice::from_ref(&id));
        assert_eq!((vault.items().len(), vault.items()[0].ours.programs.len()), (1, 0));
    }

    #[test]
    fn a_copy_of_the_same_file_is_known_by_its_root() {
        let vault = Vault::new("a");
        assert!(is_same_root(&vault, &vault.clone()) && !is_same_root(&vault, &Vault::new("a")));
    }
}
