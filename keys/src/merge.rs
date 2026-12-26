//! Two copies of the same file that were both changed become one: on a phone and here, or in another program while this one had it open.
//! Nothing that somebody has written on either side gets lost. Where both have changed the same thing the later one counts, and the other one
//! stays in its history. Both sides come to the same end, whichever of them does it.

use crate::kdbx::{sha256, Binary, Element, File, Part};
use crate::time;
use crate::vault::id_of;
use std::collections::{BTreeMap, HashMap, HashSet};

/// A folder or a thing, without what lies in it, and in which folder it lies.
#[derive(Clone)]
struct One {
    id: String,
    around: String,
    is_group: bool,
    own: Element,
}

fn when(element: &Element, name: &str) -> i64 {
    element.child("Times").and_then(|times| time::from_file(&times.words(name))).unwrap_or(0)
}

fn changed(element: &Element) -> i64 {
    when(element, "LastModificationTime")
}

fn moved(element: &Element) -> i64 {
    when(element, "LocationChanged")
}

fn is_inside(part: &Part) -> bool {
    matches!(part, Part::Element(one) if one.name == "Entry" || one.name == "Group")
}

/// Everything under this folder, one after the other, each folder before what lies in it.
fn apart(group: &Element, around: &str, all: &mut Vec<One>) {
    let id = id_of(group);
    let own = Element {
        parts: group.parts.iter().filter(|part| !is_inside(part)).cloned().collect(),
        name: group.name.clone(),
        attributes: group.attributes.clone(),
    };
    all.push(One { id: id.clone(), around: around.into(), is_group: true, own });
    for one in group.all("Entry") {
        all.push(One { id: id_of(one), around: id.clone(), is_group: false, own: one.clone() });
    }
    group.all("Group").for_each(|inside| apart(inside, &id, all));
}

fn together(id: &str, all: &HashMap<&str, Vec<&One>>, own: &Element) -> Element {
    let mut group = own.clone();
    let inside = all.get(id).map_or(&[][..], Vec::as_slice);
    inside.iter().filter(|one| !one.is_group).for_each(|one| group.push(one.own.clone()));
    inside.iter().filter(|one| one.is_group).for_each(|one| group.push(together(&one.id, all, &one.own)));
    group
}

/// When it was changed, and the words and files in it, to say which of two comes first when both are from the same second.
type Rank = (i64, String);

fn rank_of(element: &Element, files: &[Binary]) -> Rank {
    fn go(element: &Element, files: &[Binary], all: &mut String) {
        all.push_str(&element.name);
        all.push_str(element.text());
        // Each device gives a file another number.
        if let Some(file) = element.attribute("Ref").and_then(|at| at.parse::<usize>().ok()).and_then(|at| files.get(at)) {
            all.extend(sha256(&[&file.bytes]).iter().map(|byte| format!("{byte:02x}")));
        }
        element.elements().filter(|one| one.name != "History" && one.name != "Times").for_each(|one| go(one, files, all));
    }
    let mut all = String::new();
    go(element, files, &mut all);
    (changed(element), all)
}

/// How it was at each time, on both sides, without saying the same twice.
fn history(now: &mut Element, others: Vec<Element>, most: i64, files: &[Binary]) {
    let mut all: Vec<Element> = now.take(|one| one.name == "History").into_iter().flat_map(|mut one| one.take(|entry| entry.name == "Entry")).collect();
    for mut one in others {
        for mut before in one.take(|inside| inside.name == "History") {
            all.extend(before.take(|entry| entry.name == "Entry"));
        }
        all.push(one);
    }
    let last = rank_of(now, files);
    let ranks: BTreeMap<Rank, Element> = all.into_iter().map(|one| (rank_of(&one, files), one)).filter(|(rank, _)| *rank != last).collect();
    let too_many = if most < 0 { 0 } else { ranks.len().saturating_sub(most as usize) };
    if ranks.len() > too_many {
        let mut history = Element::new("History");
        ranks.into_values().skip(too_many).for_each(|one| history.push(one));
        now.push(history);
    }
}

/// When each of them was deleted for good.
fn deleted(file: &File) -> HashMap<String, i64> {
    let mut all = HashMap::new();
    for one in file.tree.child("Root").and_then(|root| root.child("DeletedObjects")).into_iter().flat_map(|list| list.all("DeletedObject")) {
        let time = time::from_file(&one.words("DeletionTime")).unwrap_or(0);
        let known = all.entry(id_of(one)).or_insert(time);
        *known = time.max(*known);
    }
    all
}

/// Files stand in a list of their own, and each side has given them other numbers.
fn bring_files(ours: &mut File, theirs: &File, element: &mut Element) {
    element.walk(&mut |one| {
        if one.name != "Value" {
            return;
        }
        let Some(file) = one.attribute("Ref").and_then(|at| at.parse::<usize>().ok()).and_then(|at| theirs.binaries.get(at)) else { return };
        let at = ours.binaries.iter().position(|known| known == file).unwrap_or_else(|| {
            ours.binaries.push(Binary { is_secret: file.is_secret, bytes: file.bytes.clone() });
            ours.binaries.len() - 1
        });
        one.set_attribute("Ref", &at.to_string());
    });
}

/// Puts everything into `ours` that `theirs` has and that is not here, or older here.
pub fn merge(ours: &mut File, theirs: &File) {
    let root = |file: &File| file.tree.child("Root").and_then(|root| root.child("Group")).cloned();
    let (Some(here), Some(there)) = (root(ours), root(theirs)) else { return };
    let most = ours.tree.child("Meta").and_then(|meta| meta.words("HistoryMaxItems").parse::<i64>().ok()).unwrap_or(10);
    let (first, their_first) = (id_of(&here), id_of(&there));
    let (mut all, mut others) = (vec![], vec![]);
    apart(&here, "", &mut all);
    apart(&there, "", &mut others);
    // The outermost folder is the same one, also when each side has made its own.
    if first != their_first {
        for one in &mut others {
            if one.id == their_first {
                one.id = first.clone();
            }
            if one.around == their_first {
                one.around = first.clone();
            }
        }
    }

    let (gone_here, gone_there) = (deleted(ours), deleted(theirs));
    let is_gone =
        |one: &One, gone: &HashMap<String, i64>| one.id != first && gone.get(&one.id).is_some_and(|&time| time >= changed(&one.own).max(moved(&one.own)));
    let mut place: HashMap<String, usize> = all.iter().enumerate().map(|(at, one)| (one.id.clone(), at)).collect();
    for mut other in others {
        bring_files(ours, theirs, &mut other.own);
        let Some(&at) = place.get(&other.id) else {
            if !is_gone(&other, &gone_here) {
                place.insert(other.id.clone(), all.len());
                all.push(other);
            }
            continue;
        };
        let mine = &mut all[at];
        let theirs_moved = (moved(&other.own), &other.around) > (moved(&mine.own), &mine.around);
        let place_of = if theirs_moved { (other.around.clone(), moved(&other.own)) } else { (mine.around.clone(), moved(&mine.own)) };
        let files = &ours.binaries;
        let is_later = rank_of(&other.own, files) > rank_of(&mine.own, files);
        let less = if is_later { std::mem::replace(&mut mine.own, other.own) } else { other.own };
        if !mine.is_group {
            history(&mut mine.own, vec![less], most, files);
        }
        if mine.id != first {
            mine.around = place_of.0;
            mine.own.child_mut("Times").set("LocationChanged", &time::to_file(place_of.1));
        }
    }

    one_bin(ours, theirs, &mut all, &first);

    // A folder that still has something in it stays, whoever has deleted it.
    all.retain(|one| one.is_group || !(is_gone(one, &gone_there) || is_gone(one, &gone_here)));
    loop {
        let used: HashSet<String> = all.iter().map(|one| one.around.clone()).collect();
        let before = all.len();
        all.retain(|one| !one.is_group || used.contains(&one.id) || !(is_gone(one, &gone_there) || is_gone(one, &gone_here)));
        if all.len() == before {
            break;
        }
    }
    anchor(&mut all, &first);

    let mut inside: HashMap<&str, Vec<&One>> = HashMap::new();
    all.iter().filter(|one| one.id != first).for_each(|one| inside.entry(&one.around).or_default().push(one));
    let own = &all.iter().find(|one| one.id == first).expect("the outermost folder never goes").own;
    let whole = together(&first, &inside, own);

    let left: HashSet<&str> = all.iter().map(|one| one.id.as_str()).collect();
    let mut gone: Vec<_> = gone_here
        .iter()
        .chain(&gone_there)
        .fold(HashMap::new(), |mut all: HashMap<&str, i64>, (id, &time)| {
            let known = all.entry(id).or_insert(time);
            *known = time.max(*known);
            all
        })
        .into_iter()
        .filter(|(id, _)| !left.contains(id))
        .collect();
    gone.sort();
    let mut list = Element::new("DeletedObjects");
    for (id, time) in gone {
        let mut one = Element::new("DeletedObject");
        one.push(Element::with("UUID", &crate::vault::uuid_words(id)));
        one.push(Element::with("DeletionTime", &time::to_file(time)));
        list.push(one);
    }
    let root = ours.tree.child_mut("Root");
    root.take(|one| one.name == "Group" || one.name == "DeletedObjects");
    root.push(whole);
    root.push(list);
    if let Some(meta) = theirs.tree.child("Meta") {
        about(ours.tree.child_mut("Meta"), meta);
    }
}

/// Each side may have made a folder of its own for what was deleted. What lies in the one that loses goes to the other, or it would look as if
/// it had come back.
fn one_bin(ours: &File, theirs: &File, all: &mut Vec<One>, first: &str) {
    let bin = |file: &File| {
        let meta = file.tree.child("Meta")?;
        let id = crate::vault::hex(&meta.words("RecycleBinUUID"));
        all.iter().any(|one| one.is_group && one.id == id && id != first).then(|| (rank(meta, "RecycleBinChanged", &BIN), id))
    };
    let (Some(mine), Some(other)) = (bin(ours), bin(theirs)) else { return };
    if mine.1 == other.1 {
        return;
    }
    // The same rule as for everything else that counts for the whole file (about).
    let (stays, goes) = if other.0 > mine.0 { (other.1, mine.1) } else { (mine.1, other.1) };
    all.iter_mut().filter(|one| one.around == goes).for_each(|one| one.around = stays.clone());
    all.retain(|one| one.id != goes);
}

/// Whatever lies in a folder that is not there any more, or in one that lies in itself, goes to the outermost one.
fn anchor(all: &mut [One], first: &str) {
    let around: HashMap<String, String> = all.iter().filter(|one| one.is_group).map(|one| (one.id.clone(), one.around.clone())).collect();
    for one in all.iter_mut().filter(|one| one.id != first) {
        let (mut at, mut steps) = (one.around.as_str(), 0);
        while at != first && steps <= around.len() {
            steps += 1;
            match around.get(at) {
                Some(next) if *next != one.id => at = next,
                _ => steps = usize::MAX - 1,
            }
        }
        if at != first {
            one.around = first.into();
        }
    }
}

const BIN: [&str; 2] = ["RecycleBinEnabled", "RecycleBinUUID"];

/// The time that stands beside these words, and the words themselves for when both are from the same second.
fn rank(meta: &Element, stamp: &str, names: &[&str]) -> (i64, Vec<String>) {
    (time::from_file(&meta.words(stamp)).unwrap_or(0), names.iter().map(|name| meta.words(name)).collect())
}

/// What counts for the whole file: of each part the later one.
fn about(ours: &mut Element, theirs: &Element) {
    for (stamp, names) in [
        ("DatabaseNameChanged", &["DatabaseName"][..]),
        ("DatabaseDescriptionChanged", &["DatabaseDescription"]),
        ("DefaultUserNameChanged", &["DefaultUserName"]),
        ("RecycleBinChanged", &BIN),
        ("EntryTemplatesGroupChanged", &["EntryTemplatesGroup"]),
        ("SettingsChanged", &["HistoryMaxItems", "HistoryMaxSize", "MaintenanceHistoryDays", "Color"]),
    ] {
        if rank(theirs, stamp, names) > rank(ours, stamp, names) {
            names.iter().chain([&stamp]).for_each(|name| ours.set(name, &theirs.words(name)));
        }
    }
    // Pictures and notes of other programs: whatever is missing here comes along.
    for (list, name) in [("CustomIcons", "UUID"), ("CustomData", "Key")] {
        let Some(all) = theirs.child(list) else { continue };
        let here = ours.child_mut(list);
        for one in all.elements() {
            if here.elements().all(|known| known.words(name) != one.words(name)) {
                here.push(one.clone());
            }
        }
    }
}
