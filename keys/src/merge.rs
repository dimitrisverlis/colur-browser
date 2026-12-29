//! Two copies of the same file that were both changed become one: on a phone and here, or in another program while this one had it open.
//! Nothing that somebody has written on either side gets lost. Where both have changed the same thing the later one counts, and the other one
//! stays in its history. Both sides come to the same end, whichever of them does it.

use crate::kdbx::{sha256, Binary, Element, File, Part};
use crate::time;
use crate::vault::id_of;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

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

/// What a file holds, as sums, so that two can be compared: each folder and each thing as it is and where it lies, every state in which a thing has
/// been, what was deleted for good, and what counts for the file as a whole. The outermost folder has another number in each file that somebody has
/// begun, and is always the same one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Held {
    about: [u8; 32],
    now: BTreeMap<String, [u8; 32]>,
    states: BTreeSet<(String, [u8; 32])>,
    gone: BTreeSet<String>,
}

impl Held {
    pub fn of(file: &File) -> Held {
        let mut all = vec![];
        if let Some(root) = file.tree.child("Root").and_then(|root| root.child("Group")) {
            apart(root, "", &mut all);
        }
        let first = all.first().map(|one| one.id.clone()).unwrap_or_default();
        let sum = |one: &Element, around: &str| {
            let (time, words) = rank_of(one, &file.binaries);
            sha256(&[&time.to_le_bytes(), if around == first { b"" } else { around.as_bytes() }, b" ", words.as_bytes()])
        };
        let (mut now, mut states) = (BTreeMap::new(), BTreeSet::new());
        for one in all.iter().skip(1) {
            now.insert(one.id.clone(), sum(&one.own, &one.around));
            if !one.is_group {
                let before = one.own.child("History").into_iter().flat_map(|history| history.all("Entry"));
                states.extend(std::iter::once(&one.own).chain(before).map(|state| (one.id.clone(), sum(state, ""))));
            }
        }
        Held { about: sum_about(file), now, states, gone: deleted(file).into_keys().collect() }
    }

    /// Whether the other one does not know something that stands here.
    pub fn is_more_than(&self, other: &Held) -> bool {
        self.about != other.about || self.now != other.now || !self.states.is_subset(&other.states) || !self.gone.is_subset(&other.gone)
    }
}

fn rank_of(element: &Element, files: &[Binary]) -> Rank {
    (changed(element), words_in(element, files))
}

/// What some programs write down although nobody has said it, and others leave out. The last one stands for no number at all.
const USUAL: [(&str, &str); 7] = [
    ("IconID", "0"),
    ("Enabled", "True"),
    ("DataTransferObfuscation", "0"),
    ("QualityCheck", "True"),
    ("EnableAutoType", "null"),
    ("EnableSearching", "null"),
    ("CustomIconUUID", "AAAAAAAAAAAAAAAAAAAAAA=="),
];

/// All that stands in it, in one form for every program: each writes the parts in an order of its own, and says or does not say what is empty or as usual. Without
/// that a thing which another program has only written once more would look like another one.
fn words_in(element: &Element, files: &[Binary]) -> String {
    let is_said = |one: &&Element| {
        let is_empty_field = one.name == "String" && one.child("Value").is_none_or(|value| value.text().is_empty());
        !(["History", "Times", "LastModificationTime"].contains(&one.name.as_str()) || is_empty_field || USUAL.contains(&(one.name.as_str(), one.text())))
    };
    let mut parts: Vec<String> = element.elements().filter(is_said).map(|one| words_in(one, files)).filter(|words| !words.is_empty()).collect();
    parts.sort();
    // Each device gives a file another number.
    let file = element.attribute("Ref").and_then(|at| at.parse::<usize>().ok()).and_then(|at| files.get(at));
    let words = match file {
        Some(file) => sha256(&[&file.bytes]).iter().map(|byte| format!("{byte:02x}")).collect(),
        None if element.name == "Tags" => {
            let mut tags = crate::vault::tags_in(element.text());
            tags.sort();
            tags.join(";")
        }
        None => element.text().to_string(),
    };
    if words.is_empty() && parts.is_empty() {
        return String::new();
    }
    // No words in such a file can have these signs in them, so nothing can look like something else.
    format!("{}\u{1}{words}\u{2}{}\u{3}", element.name, parts.concat())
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

/// The place of a file in the list of all files, for a `Value` that leads to one.
fn place_of(value: &Element) -> Option<Option<usize>> {
    value.attribute("Ref").map(|at| at.parse().ok())
}

/// Files stand in a list of their own, and each side has given them other numbers.
fn bring_files(ours: &mut File, theirs: &File, element: &mut Element) {
    element.walk(&mut |one| {
        // One that leads nowhere there would lead to some other file here.
        let leads_nowhere = |value: &Element| place_of(value).is_some_and(|at| at.is_none_or(|at| at >= theirs.binaries.len()));
        one.take(|inside| inside.name == "Binary" && inside.child("Value").is_some_and(leads_nowhere));
        if one.name != "Value" {
            return;
        }
        let Some(file) = place_of(one).flatten().and_then(|at| theirs.binaries.get(at)) else { return };
        let at = ours.binaries.iter().position(|known| known == file).unwrap_or_else(|| {
            ours.binaries.push(Binary { is_secret: file.is_secret, bytes: file.bytes.clone() });
            ours.binaries.len() - 1
        });
        one.set_attribute("Ref", &at.to_string());
    });
}

/// Who has written a file that may only add something.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum By {
    Somebody,
    /// It has an earlier main password of ours, so most likely one of our own devices has written it, which has not heard of the new one yet. It
    /// can do that again and again. So what is different there gets one place beside ours, always the same, and what was deleted here stays away.
    Before,
}

/// Makes a file of somebody else ready to come into ours. It is no other copy of the same file, so it may only add something: nothing in it may
/// change, move or delete what is here, whatever numbers and times stand there. Gives back how many of its things are here already.
pub fn only_new(ours: &File, theirs: &mut File, by: By) -> usize {
    let mut mine = vec![];
    if let Some(root) = ours.tree.child("Root").and_then(|root| root.child("Group")) {
        apart(root, "", &mut mine);
    }
    let mine: HashMap<String, One> = mine.into_iter().map(|one| (one.id.clone(), one)).collect();
    // What counts for that file as a whole does not count here, and what lies in its bin was thrown away.
    let meta = theirs.tree.take(|one| one.name == "Meta").pop();
    let bin = meta.map(|meta| crate::vault::hex(&meta.words("RecycleBinUUID"))).unwrap_or_default();
    let root = theirs.tree.child_mut("Root");
    root.take(|one| one.name == "DeletedObjects");
    let gone = deleted(ours);
    let mut used: HashSet<String> = mine.keys().cloned().chain(gone.keys().cloned()).collect();
    let files = std::mem::take(&mut theirs.binaries);
    let mut new = OnlyNew { ours, files: &files, mine: &mine, gone: &gone, used: &mut used, bin: &bin, by, same: 0 };
    if let Some(first) = root.elements_mut().find(|one| one.name == "Group") {
        let own = mine.values().find(|one| one.around.is_empty()).map(|one| &one.own);
        new.like(first, own);
        new.inside(first);
    }
    let same = new.same;
    theirs.binaries = files;
    same
}

struct OnlyNew<'a> {
    ours: &'a File,
    files: &'a [Binary],
    mine: &'a HashMap<String, One>,
    /// All numbers that mean something here already, also those of what was deleted for good.
    used: &'a mut HashSet<String>,
    gone: &'a HashMap<String, i64>,
    bin: &'a str,
    by: By,
    same: usize,
}

/// The number of the one beside this one. Everybody comes to the same.
fn beside(id: &str) -> String {
    let sum = sha256(&[b"beside ", id.as_bytes()]);
    let mut bytes: [u8; 16] = sum[..16].try_into().expect("a sum is longer than that");
    bytes[6] = bytes[6] & 0x0F | 0x80;
    bytes[8] = bytes[8] & 0x3F | 0x80;
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// How many things there are in a file.
pub fn count(file: &File) -> usize {
    fn go(group: &Element) -> usize {
        group.all("Entry").count() + group.all("Group").map(go).sum::<usize>()
    }
    file.tree.child("Root").and_then(|root| root.child("Group")).map_or(0, go)
}

impl OnlyNew<'_> {
    /// A folder that both have is ours, with its name and its times.
    fn like(&self, group: &mut Element, own: Option<&Element>) {
        if let Some(own) = own {
            let inside: Vec<_> = std::mem::take(&mut group.parts).into_iter().filter(is_inside).collect();
            *group = own.clone();
            group.parts.extend(inside);
        }
    }

    /// Whether it stands here just like that, or stood so once.
    fn is_known(&self, id: &str, entry: &Element) -> bool {
        let face = |entry: &Element, files: &[Binary]| rank_of(entry, files).1;
        let Some(known) = self.mine.get(id).filter(|one| !one.is_group) else { return false };
        let there = face(entry, self.files);
        let before = known.own.child("History").into_iter().flat_map(|history| history.all("Entry"));
        std::iter::once(&known.own).chain(before).any(|one| face(one, &self.ours.binaries) == there)
    }

    fn inside(&mut self, group: &mut Element) {
        let bin = self.bin;
        group.take(|one| one.name == "Group" && !bin.is_empty() && id_of(one) == bin && bin.bytes().any(|digit| digit != b'0'));
        // With which programs it goes and what a browser remembers about it was said by somebody else.
        group.elements_mut().filter(|one| one.name == "Entry").for_each(crate::vault::only_kind);
        let before = group.parts.len();
        let is_before = self.by == By::Before;
        let is_here = |one: &Element| {
            let id = id_of(one);
            let is_gone = || self.gone.get(&id).is_some_and(|&time| time >= changed(one).max(moved(one)));
            // The one beside ours has another number in it, too.
            let is_beside = || {
                let mut other = one.clone();
                other.set("UUID", &crate::vault::uuid_words(&beside(&id)));
                self.is_known(&beside(&id), &other)
            };
            self.is_known(&id, one) || is_before && (is_gone() || is_beside())
        };
        group.parts.retain(|part| !matches!(part, Part::Element(one) if one.name == "Entry" && is_here(one)));
        self.same += before - group.parts.len();
        for one in group.elements_mut() {
            let id = id_of(one);
            match one.name.as_str() {
                "Group" => {
                    match self.mine.get(&id).filter(|known| known.is_group && !known.around.is_empty()) {
                        Some(known) => self.like(one, Some(&known.own)),
                        None if !self.used.insert(id.clone()) => one.set("UUID", &self.other(&id)),
                        None => {}
                    }
                    self.inside(one);
                }
                "Entry" if !self.used.insert(id.clone()) => {
                    let number = self.other(&id);
                    one.walk(&mut |inside| {
                        if inside.name == "Entry" {
                            inside.set("UUID", &number);
                        }
                    });
                }
                _ => {}
            }
        }
        // A folder that is not here any more, and in which nothing new lies.
        if is_before {
            group.take(|one| one.name == "Group" && !self.mine.contains_key(&id_of(one)) && one.elements().all(|inside| inside.name != "Entry" && inside.name != "Group"));
        }
    }

    /// Another number for something whose own one means something else here.
    fn other(&mut self, id: &str) -> String {
        match self.by {
            By::Somebody => self.fresh(),
            By::Before => crate::vault::uuid_words(&beside(id)),
        }
    }

    fn fresh(&mut self) -> String {
        let number = crate::vault::uuid_words(&crate::vault::fresh_id());
        self.used.insert(crate::vault::hex(&number));
        number
    }
}

/// What the other file may do here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum May {
    /// It is the same one on another device: whatever has happened there has happened.
    Everything,
    /// It only lies beside ours.
    Add,
}

/// Puts everything into `ours` that `theirs` has and that is not here, or older here.
pub fn merge(ours: &mut File, theirs: &File) {
    join(ours, theirs, May::Everything);
}

/// The same out of a second copy that only lies beside ours (keeper.rs): nobody has said what it is for, and somebody can have made it to give a part of it away. So
/// what is new in it comes in, and so does what was changed there after the state that stands here. Where both sides have changed the same thing ours stays, and the
/// other one goes into its history: a change there can still have the password of last year in it. And nothing goes from here, moves, or loses a part of what
/// stands in it because of that copy. Gives back of how many things the later state is there, and went only into the history.
pub fn gather(ours: &mut File, theirs: &File) -> usize {
    join(ours, theirs, May::Add)
}

/// Whether something that stands in `old` is missing in `new`.
fn lacks(new: &Element, old: &Element) -> bool {
    let has = |entry: &Element, name: &str| crate::vault::strings(entry).any(|(key, value)| key == name && !value.text().is_empty());
    let files = |entry: &Element| entry.all("Binary").map(|one| one.words("Key")).collect::<HashSet<_>>();
    crate::vault::strings(old).any(|(name, value)| !value.text().is_empty() && !has(new, &name)) || !files(old).is_subset(&files(new))
}

/// Whether `new` was made out of `old`, which then stands in its history.
fn is_made_of(new: &Element, old: &Element, files: &[Binary]) -> bool {
    let wanted = words_in(old, files);
    new.child("History").into_iter().flat_map(|history| history.all("Entry")).any(|state| words_in(state, files) == wanted)
}

/// Whether the history of `now` is full, and this state is older than everything in it: then it stood there once, and has gone by now.
fn has_gone_by(now: &Element, state: &Element, most: i64) -> bool {
    let times: Vec<_> = now.child("History").into_iter().flat_map(|history| history.all("Entry")).map(changed).collect();
    most >= 0 && times.len() as i64 >= most && times.iter().all(|&time| changed(state) < time)
}

/// Of these new things none begins in our bin, although the folder that they had there lies in it by now.
fn out_of_bin(ours: &File, all: &mut [One], new: &HashSet<String>, first: &str) {
    let bin = ours.tree.child("Meta").map(|meta| crate::vault::hex(&meta.words("RecycleBinUUID"))).unwrap_or_default();
    let around: HashMap<String, String> = all.iter().filter(|one| one.is_group).map(|one| (one.id.clone(), one.around.clone())).collect();
    let is_in_it = |from: &str| std::iter::successors(Some(from), |id| around.get(*id).map(String::as_str)).take(around.len() + 1).any(|id| !bin.is_empty() && id == bin);
    let lost: HashSet<String> = all.iter().filter(|one| new.contains(&one.id) && is_in_it(&one.around)).map(|one| one.id.clone()).collect();
    // Whatever lies in a new folder goes along with it.
    all.iter_mut().filter(|one| lost.contains(&one.id) && !lost.contains(&one.around)).for_each(|one| one.around = first.into());
}

fn join(ours: &mut File, theirs: &File, may: May) -> usize {
    let root = |file: &File| file.tree.child("Root").and_then(|root| root.child("Group")).cloned();
    let (Some(here), Some(mut there)) = (root(ours), root(theirs)) else { return 0 };
    let only_adds = may == May::Add;
    if only_adds {
        // What was thrown away there does not come here.
        let bin = theirs.tree.child("Meta").map(|meta| crate::vault::hex(&meta.words("RecycleBinUUID"))).unwrap_or_default();
        there.walk(&mut |one| drop(one.take(|inside| inside.name == "Group" && !bin.is_empty() && id_of(inside) == bin)));
    }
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

    let (gone_here, gone_there) = (deleted(ours), if only_adds { HashMap::new() } else { deleted(theirs) });
    let is_gone =
        |one: &One, gone: &HashMap<String, i64>| one.id != first && gone.get(&one.id).is_some_and(|&time| time >= changed(&one.own).max(moved(&one.own)));
    let mut place: HashMap<String, usize> = HashMap::new();
    let mut new: HashSet<String> = HashSet::new();
    let mut overtaken = 0;
    // Ours go the same way. A number that stands twice in one file is one thing, and has to be that on both sides.
    let mine = std::mem::take(&mut all);
    for (is_theirs, mut other) in mine.into_iter().map(|one| (false, one)).chain(others.into_iter().map(|one| (true, one))) {
        if is_theirs {
            bring_files(ours, theirs, &mut other.own);
        }
        let Some(&at) = place.get(&other.id) else {
            // A folder comes along first, and what lies in it says below whether it stays. Otherwise the two sides could disagree for ever: that
            // one would keep it because of what lies in it, and this one would put the same thing somewhere else.
            if other.is_group || !is_gone(&other, &gone_here) {
                if is_theirs {
                    new.insert(other.id.clone());
                }
                place.insert(other.id.clone(), all.len());
                all.push(other);
            }
            continue;
        };
        let mine = &mut all[at];
        let theirs_moved = !(is_theirs && only_adds) && (moved(&other.own), &other.around) > (moved(&mine.own), &mine.around);
        let place_of = if theirs_moved { (other.around.clone(), moved(&other.own)) } else { (mine.around.clone(), moved(&mine.own)) };
        let files = &ours.binaries;
        let is_careful = is_theirs && only_adds;
        if is_careful && mine.is_group {
            continue;
        }
        let (there, here) = (rank_of(&other.own, files), rank_of(&mine.own, files));
        let may_count = !is_careful || !lacks(&other.own, &mine.own) && is_made_of(&other.own, &mine.own, files);
        let is_later = may_count && there > here;
        let mut less = if is_later { std::mem::replace(&mut mine.own, other.own) } else { other.own };
        if is_careful && !is_later {
            overtaken += usize::from(there > here && there.1 != here.1);
            // Only how it is there now, and nothing of ours makes room for it. Its own past would push out ours.
            less.take(|one| one.name == "History");
            if !has_gone_by(&mine.own, &less, most) {
                history(&mut mine.own, vec![less], -1, files);
            }
        } else if !mine.is_group {
            history(&mut mine.own, vec![less], most, files);
        }
        if mine.id != first {
            mine.around = place_of.0;
            mine.own.child_mut("Times").set("LocationChanged", &time::to_file(place_of.1));
        }
    }

    if only_adds {
        out_of_bin(ours, &mut all, &new, &first);
    } else {
        one_bin(ours, theirs, &mut all, &first);
    }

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
    match theirs.tree.child("Meta") {
        // The pictures of what has just come.
        Some(meta) if only_adds => bring_list(ours.tree.child_mut("Meta"), meta, LISTS[0]),
        Some(meta) => about(ours.tree.child_mut("Meta"), meta),
        None => {}
    }
    overtaken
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

/// What counts for the whole file, each with the time that stands beside it.
const ABOUT: [(&str, &[&str]); 6] = [
    ("DatabaseNameChanged", &["DatabaseName"]),
    ("DatabaseDescriptionChanged", &["DatabaseDescription"]),
    ("DefaultUserNameChanged", &["DefaultUserName"]),
    ("RecycleBinChanged", &BIN),
    ("EntryTemplatesGroupChanged", &["EntryTemplatesGroup"]),
    ("SettingsChanged", &["HistoryMaxItems", "HistoryMaxSize", "MaintenanceHistoryDays", "Color"]),
];

/// Lists for the whole file, and by what one of their parts is known.
const LISTS: [(&str, &str); 2] = [("CustomIcons", "UUID"), ("CustomData", "Key")];

/// All of that as one sum. Of the lists only the names count: when both have the same one, each keeps its own.
fn sum_about(file: &File) -> [u8; 32] {
    let Some(meta) = file.tree.child("Meta") else { return [0; 32] };
    let mut all = String::new();
    for (stamp, names) in ABOUT {
        let (time, words) = rank(meta, stamp, names);
        all.push_str(&format!("{time} {words:?}\n"));
    }
    for (list, name) in LISTS {
        let names: BTreeSet<_> = meta.child(list).into_iter().flat_map(|list| list.elements()).map(|one| one.words(name)).collect();
        all.push_str(&format!("{names:?}\n"));
    }
    sha256(&[all.as_bytes()])
}

/// Of each part the later one.
fn about(ours: &mut Element, theirs: &Element) {
    for (stamp, names) in ABOUT {
        if rank(theirs, stamp, names) > rank(ours, stamp, names) {
            names.iter().chain([&stamp]).for_each(|name| ours.set(name, &theirs.words(name)));
        }
    }
    LISTS.iter().for_each(|list| bring_list(ours, theirs, *list));
}

/// Whatever is missing here comes along.
fn bring_list(ours: &mut Element, theirs: &Element, (list, name): (&str, &str)) {
    let Some(all) = theirs.child(list) else { return };
    let here = ours.child_mut(list);
    for one in all.elements() {
        if here.elements().all(|known| known.words(name) != one.words(name)) {
            here.push(one.clone());
        }
    }
}
