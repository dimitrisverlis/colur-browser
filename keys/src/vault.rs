//! What somebody keeps, seen as a list of things and not as a tree: passwords, cards, notes and keys. Everything stands in the file the way that
//! KeePass and its relatives write it, so they show it too.

use crate::kdbx::{sha256, Binary, Cipher, Composite, Element, File, Kdf, Part};
use crate::programs::plainly;
use crate::time;
use base64::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use zeroize::Zeroizing;

/// What things are called in the file. The first five are KeePass' own.
pub const TITLE: &str = "Title";
pub const USER: &str = "UserName";
pub const PASSWORD: &str = "Password";
pub const SITE: &str = "URL";
pub const NOTES: &str = "Notes";
/// More sites for the same password. The programs for the phone know these, too.
pub const MORE_SITES: &str = "KP2A_URL";
/// A secret from which the codes for signing in are made, as an address (otp.rs).
pub const CODES: &str = "otp";
const USUAL: [&str; 5] = [TITLE, USER, PASSWORD, SITE, NOTES];

/// What only this program knows of a thing stands here.
const OURS: &str = "keys.item";

/// What a card has beside its name (`USER`) and its notes.
pub const NUMBER: &str = "Number";
pub const EXPIRY: &str = "Expiry";
pub const CVV: &str = "CVV";
/// What an address has beside the name of a person (`USER`) and its notes. The street can have several lines, and the country is a word of two letters.
pub const PLACE: [&str; 9] = ["Organization", "Street", "District", "City", "State", "PostalCode", "Country", "Phone", "Email"];

/// The number of a thing, as letters that can stand in an address.
pub type Id = String;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    #[default]
    Login,
    Card,
    Note,
    Ssh,
    /// Where somebody lives, for the forms of pages.
    Address,
}

/// What the browser wants to find again about a password that it has saved (vault-logins.sys.mjs), and with which programs a thing goes.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Ours {
    pub kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub login: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub programs: Vec<serde_json::Value>,
    /// Somebody wants it at the top of every list.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub is_star: bool,
    /// Somebody does not want to hear any more that this password wants a look (watch.rs). It counts only for the password that stood there then.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quiet: Option<String>,
    /// Passkeys of which no site has ever heard, because the page had gone (passkey.rs). They stand only in the history, and nobody is shown them.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub unheard: Vec<String>,
    /// The number under which it stood here before it was deleted for good and came back out of an older copy (past.rs).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub was: Option<Id>,
}

/// One of the things, for a list. Nothing in it is secret.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: Id,
    pub kind: Kind,
    pub title: String,
    pub user: String,
    pub sites: Vec<String>,
    pub tags: Vec<String>,
    /// The folders that it lies in, for whoever has made some in another program.
    pub folder: Vec<String>,
    /// Which secrets there are.
    pub has: Vec<String>,
    pub files: Vec<String>,
    pub ours: Ours,
    pub created: i64,
    pub changed: i64,
    pub is_gone: bool,
}

/// One value. The secret ones are locked once more in the file.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Field {
    #[serde(default)]
    pub value: String,
    #[serde(default)]
    pub is_secret: bool,
}

/// Nothing of it stays in the memory when nobody needs it any more.
impl Drop for Field {
    fn drop(&mut self) {
        zeroize::Zeroize::zeroize(&mut self.value);
    }
}

impl Field {
    /// Only the words, for whoever takes them over.
    pub fn into_words(mut self) -> String {
        std::mem::take(&mut self.value)
    }
}

/// How a thing shall be from now on. Whatever is not named stays as it is, and a field with nothing in it goes.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Change {
    pub fields: BTreeMap<String, Field>,
    pub sites: Option<Vec<String>>,
    pub tags: Option<Vec<String>>,
    pub ours: Option<Ours>,
}

/// Something from another program, with what that one knew about its past.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Coming {
    #[serde(flatten)]
    pub change: Change,
    /// Files beside it.
    pub files: Vec<(String, Bytes)>,
    pub created: Option<i64>,
    pub changed: Option<i64>,
    /// Passwords that it had before, and until when.
    pub earlier: Vec<(i64, String)>,
}

/// They stand in the questions as letters.
#[derive(Clone, PartialEq)]
pub struct Bytes(pub Zeroizing<Vec<u8>>);

impl std::fmt::Debug for Bytes {
    fn fmt(&self, to: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(to, "{} bytes", self.0.len())
    }
}

impl<'de> Deserialize<'de> for Bytes {
    fn deserialize<D: serde::Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        let words = Zeroizing::new(String::deserialize(from)?);
        BASE64_STANDARD.decode(words.as_bytes()).map(|bytes| Bytes(Zeroizing::new(bytes))).map_err(serde::de::Error::custom)
    }
}

/// What came of all of these: which ones are new, how many that were here have got something more, and how many were here as they are.
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
pub struct Came {
    pub added: Vec<Id>,
    pub more: usize,
    pub same: usize,
}

#[derive(Clone)]
pub struct Vault {
    pub file: File,
}

/* ---- Small helpers for the tree */

pub(crate) fn id_of(element: &Element) -> Id {
    hex(&element.words("UUID"))
}

/// From how it stands in the file.
pub(crate) fn hex(words: &str) -> Id {
    BASE64_STANDARD.decode(words.trim()).unwrap_or_default().iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The same number, as it stands in the file.
pub(crate) fn uuid_words(id: &str) -> String {
    let bytes: Vec<u8> = (0..id.len() / 2).filter_map(|at| u8::from_str_radix(id.get(at * 2..at * 2 + 2)?, 16).ok()).collect();
    BASE64_STANDARD.encode(bytes)
}

pub(crate) fn new_id() -> [u8; 16] {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).expect("Windows gives no random numbers");
    // A random one, as the rule for these numbers says.
    bytes[6] = bytes[6] & 0x0F | 0x40;
    bytes[8] = bytes[8] & 0x3F | 0x80;
    bytes
}

pub(crate) fn fresh_id() -> Id {
    new_id().iter().map(|byte| format!("{byte:02x}")).collect()
}

const NOBODY: [u8; 16] = [0; 16];

pub(crate) fn strings(entry: &Element) -> impl Iterator<Item = (String, &Element)> {
    entry.all("String").filter_map(|one| Some((one.words("Key"), one.child("Value")?)))
}

pub fn field(entry: &Element, name: &str) -> Option<String> {
    strings(entry).find(|(key, _)| key == name).map(|(_, value)| value.text().to_string()).filter(|words| !words.is_empty())
}

/// Before the first part with one of these names, or at the end.
pub(crate) fn put_before(names: &[&str], around: &mut Element, one: Element) {
    let at = around.parts.iter().position(|part| matches!(part, Part::Element(one) if names.contains(&one.name.as_str())));
    around.parts.insert(at.unwrap_or(around.parts.len()), Part::Element(one));
}

/// Into an entry, where other programs expect it: the history stands at the end.
fn put_into(entry: &mut Element, one: Element) {
    put_before(&["AutoType", "CustomData", "History"], entry, one);
}

fn set_field(entry: &mut Element, name: &str, words: &str, is_secret: bool) {
    let is_usual = USUAL.contains(&name);
    if words.is_empty() && !is_usual {
        entry.take(|one| one.name == "String" && one.words("Key") == name);
        return;
    }
    if strings(entry).all(|(key, _)| key != name) {
        let mut string = Element::new("String");
        string.push(Element::with("Key", name));
        string.push(Element::new("Value"));
        put_into(entry, string);
    }
    let string = entry.elements_mut().find(|one| one.name == "String" && one.words("Key") == name).expect("it is there now");
    let value = string.child_mut("Value");
    value.set_text(words);
    value.set_protected(is_secret || name == PASSWORD);
}

pub(crate) fn ours_of(entry: &Element) -> Option<Ours> {
    let data = entry.child("CustomData")?.all("Item").find(|one| one.words("Key") == OURS)?.words("Value");
    serde_json::from_str(&data).ok()
}

pub(crate) fn set_ours(entry: &mut Element, ours: &Ours) {
    let words = serde_json::to_string(ours).expect("it is only words");
    let data = entry.child_mut("CustomData");
    data.take(|one| one.name == "Item" && one.words("Key") == OURS);
    let mut item = Element::new("Item");
    item.push(Element::with("Key", OURS));
    item.push(Element::with("Value", &words));
    data.push(item);
}

/// Leaves nothing of ours there but which kind of thing it is.
pub(crate) fn only_kind(entry: &mut Element) {
    if let Some(Ours { kind, .. }) = ours_of(entry) {
        set_ours(entry, &Ours { kind, ..Default::default() });
    }
}

pub(crate) fn time_of(element: &Element, name: &str) -> i64 {
    element.child("Times").and_then(|times| time::from_file(&times.words(name))).unwrap_or(0)
}

pub(crate) fn set_time(element: &mut Element, name: &str, when: i64) {
    element.child_mut("Times").set(name, &time::to_file(when));
}

fn times(now: i64) -> Element {
    let mut times = Element::new("Times");
    for name in ["LastModificationTime", "CreationTime", "LastAccessTime", "ExpiryTime"] {
        times.push(Element::with(name, &time::to_file(now)));
    }
    times.push(Element::with("Expires", "False"));
    times.push(Element::with("UsageCount", "0"));
    times.push(Element::with("LocationChanged", &time::to_file(now)));
    times
}

fn group(name: &str, icon: &str, now: i64) -> Element {
    let mut new = Element::new("Group");
    new.push(Element::with("UUID", &BASE64_STANDARD.encode(new_id())));
    new.push(Element::with("Name", name));
    new.push(Element::new("Notes"));
    new.push(Element::with("IconID", icon));
    new.push(times(now));
    new.push(Element::with("IsExpanded", "True"));
    new.push(Element::new("DefaultAutoTypeSequence"));
    new.push(Element::with("EnableAutoType", "null"));
    new.push(Element::with("EnableSearching", "null"));
    new.push(Element::with("LastTopVisibleEntry", &BASE64_STANDARD.encode(NOBODY)));
    new
}

fn is_true(words: &str) -> bool {
    words.eq_ignore_ascii_case("true")
}

/// Several tags stand in one line. Programs put one of two signs between them.
pub(crate) fn tags(entry: &Element) -> Vec<String> {
    tags_in(&entry.words("Tags"))
}

pub(crate) fn tags_in(words: &str) -> Vec<String> {
    words.split([';', ',']).map(str::trim).filter(|tag| !tag.is_empty()).map(String::from).collect()
}

/// The first site, and then all others.
fn sites(entry: &Element) -> Vec<String> {
    let more = strings(entry).filter(|(key, _)| key.starts_with(MORE_SITES)).map(|(key, value)| (key, value.text().to_string())).collect::<BTreeMap<_, _>>();
    field(entry, SITE).into_iter().chain(more.into_values().filter(|words| !words.is_empty())).collect()
}

/// Without a word of ours it is what its fields say.
pub(crate) fn kind_of(entry: &Element, ours: Option<&Ours>) -> Kind {
    if let Some(ours) = ours {
        return ours.kind;
    }
    let has = |name| field(entry, name).is_some();
    if entry.all("Binary").any(|one| one.words("Key") == "KeeAgent.settings") {
        Kind::Ssh
    } else if has(NUMBER) && (has(CVV) || has(EXPIRY)) && !has(SITE) {
        Kind::Card
    } else if has(NOTES) && !has(USER) && !has(PASSWORD) && !has(SITE) && !has(CODES) {
        Kind::Note
    } else {
        Kind::Login
    }
}

fn item(entry: &Element, folder: &[String], is_gone: bool) -> Item {
    let ours = ours_of(entry);
    let kind = kind_of(entry, ours.as_ref());
    let has = strings(entry).filter(|(_, value)| value.is_protected() && !value.text().is_empty()).map(|(key, _)| key).collect();
    Item {
        id: id_of(entry),
        kind,
        title: field(entry, TITLE).unwrap_or_default(),
        user: field(entry, USER).unwrap_or_default(),
        sites: sites(entry),
        tags: tags(entry),
        folder: folder.to_vec(),
        has,
        files: entry.all("Binary").map(|one| one.words("Key")).collect(),
        // Nobody outside needs these three. What does not come back from there stays as it is (`apply`). And whoever writes something of ours into a thing from another
        // program writes down with it what kind it is, as its fields say it now.
        ours: Ours { kind, quiet: None, unheard: vec![], was: None, ..ours.unwrap_or_default() },
        created: time_of(entry, "CreationTime"),
        changed: time_of(entry, "LastModificationTime"),
        is_gone,
    }
}

/* ---- The vault */

impl Vault {
    /// A new one with nothing in it.
    pub fn new(name: &str) -> Vault {
        let now = time::now();
        let stamp = time::to_file(now);
        let mut meta = Element::new("Meta");
        for (key, words) in [
            ("Generator", name),
            ("DatabaseName", name),
            ("DatabaseNameChanged", &stamp),
            ("DatabaseDescription", ""),
            ("DefaultUserName", ""),
            ("MaintenanceHistoryDays", "365"),
            ("MasterKeyChanged", &stamp),
        ] {
            meta.push(Element::with(key, words));
        }
        meta.push(Element::with("MasterKeyChangeRec", "-1"));
        meta.push(Element::with("MasterKeyChangeForce", "-1"));
        let mut protection = Element::new("MemoryProtection");
        for name in ["ProtectTitle", "ProtectUserName", "ProtectPassword", "ProtectURL", "ProtectNotes"] {
            protection.push(Element::with(name, if name == "ProtectPassword" { "True" } else { "False" }));
        }
        meta.push(protection);
        for (key, words) in [
            ("RecycleBinEnabled", "True"),
            ("RecycleBinUUID", &BASE64_STANDARD.encode(NOBODY)),
            ("RecycleBinChanged", &stamp),
            ("HistoryMaxItems", "10"),
            ("HistoryMaxSize", "6291456"),
        ] {
            meta.push(Element::with(key, words));
        }
        let mut root = Element::new("Root");
        root.push(group(name, "48", now));
        root.push(Element::new("DeletedObjects"));
        let mut tree = Element::new("KeePassFile");
        tree.push(meta);
        tree.push(root);
        Vault { file: File { version: (4, 0), cipher: Cipher::Aes, is_packed: true, kdf: Kdf::usual(), public: None, binaries: vec![], tree } }
    }

    pub fn open(bytes: &[u8], key: &Composite) -> crate::kdbx::Result<Vault> {
        File::open(bytes, key).map(|file| Vault { file })
    }

    fn meta(&mut self) -> &mut Element {
        self.file.tree.child_mut("Meta")
    }

    fn root(&self) -> Option<&Element> {
        self.file.tree.child("Root")?.child("Group")
    }

    pub(crate) fn root_mut(&mut self) -> &mut Element {
        self.file.tree.child_mut("Root").child_mut("Group")
    }

    /// The number of the folder for what was deleted, if there is one.
    fn bin(&self) -> Option<Id> {
        let meta = self.file.tree.child("Meta")?;
        let id = hex(&meta.words("RecycleBinUUID"));
        (is_true(&meta.words("RecycleBinEnabled")) && id.bytes().any(|digit| digit != b'0')).then_some(id)
    }

    /// Everything that somebody keeps, also what lies among the deleted things.
    pub fn items(&self) -> Vec<Item> {
        let mut all = Vec::new();
        self.each(|item, _| all.push(item));
        all
    }

    /// The same for whoever needs more of each thing than that. To look for one after the other by their numbers takes long when there are many.
    pub(crate) fn each(&self, mut work: impl FnMut(Item, &Element)) {
        fn go(group: &Element, folder: &mut Vec<String>, bin: &Option<Id>, is_gone: bool, work: &mut impl FnMut(Item, &Element)) {
            group.all("Entry").for_each(|entry| work(item(entry, folder, is_gone), entry));
            for inside in group.all("Group") {
                let is_bin = bin.as_ref() == Some(&id_of(inside));
                folder.push(inside.words("Name"));
                go(inside, folder, bin, is_gone || is_bin, work);
                folder.pop();
            }
        }
        if let Some(root) = self.root() {
            go(root, &mut vec![], &self.bin(), false, &mut work);
        }
    }

    /// What we have written down about a thing, also what no list has in it.
    pub(crate) fn ours(&self, id: &str) -> Option<Ours> {
        let entry = self.entry(id)?;
        let ours = ours_of(entry);
        Some(Ours { kind: kind_of(entry, ours.as_ref()), ..ours.unwrap_or_default() })
    }

    pub fn entry(&self, id: &str) -> Option<&Element> {
        fn go<'a>(group: &'a Element, words: &str) -> Option<&'a Element> {
            group.all("Entry").find(|entry| has_id(entry, words)).or_else(|| group.all("Group").find_map(|inside| go(inside, words)))
        }
        go(self.root()?, &uuid_words(id))
    }

    pub(crate) fn entry_mut(&mut self, id: &str) -> Option<&mut Element> {
        fn go<'a>(group: &'a mut Element, words: &str) -> Option<&'a mut Element> {
            // Looked for twice, because otherwise it would count as taken for the whole way.
            if group.all("Entry").any(|entry| has_id(entry, words)) {
                return group.elements_mut().find(|one| one.name == "Entry" && has_id(one, words));
            }
            group.elements_mut().filter(|one| one.name == "Group").find_map(|inside| go(inside, words))
        }
        go(self.root_mut(), &uuid_words(id))
    }

    /// All fields of a thing, also the secret ones.
    pub fn fields(&self, id: &str) -> Option<BTreeMap<String, Field>> {
        Some(strings(self.entry(id)?).map(|(key, value)| (key, Field { value: value.text().into(), is_secret: value.is_protected() })).collect())
    }

    pub fn attachment(&self, id: &str, name: &str) -> Option<Zeroizing<Vec<u8>>> {
        let at = self.entry(id)?.all("Binary").find(|one| one.words("Key") == name)?.child("Value")?.attribute("Ref")?.parse::<usize>().ok()?;
        self.file.binaries.get(at).map(|one| one.bytes.clone())
    }

    /// Adds something new and gives back its number.
    pub fn add(&mut self, change: &Change) -> Id {
        let entry = made(change);
        let id = id_of(&entry);
        put_before(&["Group"], self.root_mut(), entry);
        id
    }

    /// Changes something. How it was stays in its history.
    pub fn change(&mut self, id: &str, change: &Change) -> bool {
        self.work_on(id, |entry| apply(entry, change))
    }

    fn work_on(&mut self, id: &str, work: impl FnOnce(&mut Element)) -> bool {
        let most = self.most();
        let Some(entry) = self.entry_mut(id) else { return false };
        let before = entry.clone();
        work(entry);
        note_change(entry, before, most);
        true
    }

    /// Everything in which each of these words stands somewhere, also in its notes and in fields of somebody's own. Whatever is secret is not looked at:
    /// otherwise a window that shows no password could be asked for one, letter by letter.
    pub fn search(&self, words: &str) -> Vec<Id> {
        let wanted = plainly(words);
        let wanted: Vec<_> = wanted.split_whitespace().collect();
        let mut found = vec![];
        self.each(|item, entry| {
            let open = strings(entry).filter(|(_, value)| !value.is_protected()).flat_map(|(key, value)| [if USUAL.contains(&key.as_str()) { String::new() } else { key }, value.text().into()]);
            let place = plainly(&open.chain(item.tags).chain(item.folder).chain(item.files).collect::<Vec<_>>().join(" "));
            if wanted.iter().all(|word| place.contains(word)) {
                found.push(item.id);
            }
        });
        found
    }

    /// How something was before, the newest first: when, and with which fields.
    pub fn earlier(&self, id: &str) -> Vec<(i64, BTreeMap<String, Field>)> {
        let Some(history) = self.entry(id).and_then(|entry| entry.child("History")) else { return vec![] };
        let mut all: Vec<_> = history
            .all("Entry")
            .map(|entry| {
                (
                    time_of(entry, "LastModificationTime"),
                    strings(entry).map(|(key, value)| (key, Field { value: value.text().into(), is_secret: value.is_protected() })).collect(),
                )
            })
            .collect();
        // The last one stands at the end. Several can be from the same second.
        all.reverse();
        all.sort_by_key(|(when, _)| -when);
        all
    }

    /// Takes something out of wherever it lies.
    fn lift(&mut self, id: &str) -> Option<Element> {
        fn go(group: &mut Element, id: &str) -> Option<Element> {
            group
                .take(|one| one.name == "Entry" && id_of(one) == id)
                .pop()
                .or_else(|| group.elements_mut().filter(|one| one.name == "Group").find_map(|inside| go(inside, id)))
        }
        go(self.root_mut(), id)
    }

    fn drop_into(&mut self, folder: Option<&str>, mut entry: Element) {
        // Whatever the clock of the last device said: this comes after it.
        let before = time_of(&entry, "LocationChanged");
        set_time(&mut entry, "LocationChanged", time::now().max(before + 1));
        fn go<'a>(group: &'a mut Element, id: &str) -> Option<&'a mut Element> {
            if id_of(group) == id {
                return Some(group);
            }
            group.elements_mut().filter(|one| one.name == "Group").find_map(|inside| go(inside, id))
        }
        let root = self.root_mut();
        let is_there = folder.is_some_and(|id| go(root, id).is_some());
        let place = if is_there { go(root, folder.unwrap_or_default()).expect("it was there a moment ago") } else { root };
        // The folders inside come after the things themselves.
        put_before(&["Group"], place, entry);
    }

    /// Puts something among the deleted things, from where it can come back. `bin_name` is for the folder, if there is none yet.
    pub fn remove(&mut self, id: &str, bin_name: &str) -> bool {
        let Some(entry) = self.lift(id) else { return false };
        let bin = self.bin().filter(|bin| self.has_group(bin)).unwrap_or_else(|| {
            let now = time::now();
            let mut new = group(bin_name, "43", now);
            new.set("EnableAutoType", "False");
            new.set("EnableSearching", "False");
            let id = id_of(&new);
            let words = new.words("UUID");
            self.root_mut().push(new);
            let meta = self.meta();
            meta.set("RecycleBinEnabled", "True");
            meta.set("RecycleBinUUID", &words);
            meta.set("RecycleBinChanged", &time::to_file(now));
            id
        });
        self.drop_into(Some(&bin), entry);
        true
    }

    fn has_group(&self, id: &str) -> bool {
        fn go(group: &Element, id: &str) -> bool {
            id_of(group) == id || group.all("Group").any(|inside| go(inside, id))
        }
        self.root().is_some_and(|root| go(root, id))
    }

    pub fn bring_back(&mut self, id: &str) -> bool {
        self.lift(id).map(|entry| self.drop_into(None, entry)).is_some()
    }

    /// Deletes something for good. Other devices hear of it by its number.
    pub fn erase(&mut self, id: &str) -> bool {
        let Some(entry) = self.lift(id) else { return false };
        let mut gone = Element::new("DeletedObject");
        gone.push(Element::with("UUID", &entry.words("UUID")));
        // The same here. Otherwise a device with a clock that is ahead would bring it back.
        let last = time_of(&entry, "LastModificationTime").max(time_of(&entry, "LocationChanged"));
        gone.push(Element::with("DeletionTime", &time::to_file(time::now().max(last))));
        self.file.tree.child_mut("Root").child_mut("DeletedObjects").push(gone);
        true
    }

    /// Puts a file beside something, in the place of one with the same name.
    pub fn attach(&mut self, id: &str, name: &str, bytes: &[u8]) -> bool {
        let at = self.file.binaries.len();
        let is_there = self.work_on(id, |entry| set_file(entry, name, at));
        if is_there {
            self.file.binaries.push(Binary { is_secret: true, bytes: Zeroizing::new(bytes.to_vec()) });
        }
        is_there
    }

    pub fn detach(&mut self, id: &str, name: &str) -> bool {
        self.entry(id).is_some_and(|entry| entry.all("Binary").any(|one| one.words("Key") == name))
            && self.work_on(id, |entry| drop(entry.take(|one| one.name == "Binary" && one.words("Key") == name)))
    }

    /// Takes in what another program has written. A thing that is here already does not come a second time: it only gets what it did not have,
    /// such as a note or the key for its codes. Some people bring many thousands, so each is looked up in a list and the tree is walked only twice.
    pub fn take_in(&mut self, all: &[Coming]) -> Came {
        let (most, bin) = (self.most(), self.bin());
        let File { tree, binaries, .. } = &mut self.file;
        let Some(root) = tree.child("Root").and_then(|root| root.child("Group")) else { return Came::default() };
        let living = living(root, &bin);
        let mut known: HashMap<[u8; 32], Vec<Id>> = HashMap::new();
        for entry in &living {
            known.entry(face_of(entry, binaries)).or_default().push(id_of(entry));
        }
        let here: HashMap<Id, &Element> = living.into_iter().map(|entry| (id_of(entry), entry)).collect();

        let mut came = Came::default();
        let (mut new, mut places, mut touched) = (Vec::<Element>::new(), HashMap::<Id, usize>::new(), HashMap::<Id, Element>::new());
        for one in all {
            let kind = one.change.ours.as_ref().map(|ours| ours.kind).unwrap_or_default();
            let value = |name: &str| one.change.fields.get(name).map_or("", |field| field.value.as_str());
            let face = face(kind, value, one.files.iter().map(|(name, bytes)| (name.as_str(), &bytes.0[..])));
            let same = known.get(&face).into_iter().flatten().find_map(|id| {
                let entry = places.get(id).map(|&at| &new[at]).or_else(|| touched.get(id)).or_else(|| here.get(id).copied())?;
                Some((id.clone(), missing(entry, kind, one)?))
            });
            let Some((id, (change, files))) = same else {
                let mut entry = made(&one.change);
                for (name, bytes) in &one.files {
                    set_file(&mut entry, name, lay(binaries, &bytes.0));
                }
                past(&mut entry, one);
                let id = id_of(&entry);
                known.entry(face).or_default().push(id.clone());
                places.insert(id.clone(), new.len());
                came.added.push(id);
                new.push(entry);
                continue;
            };
            let is_same = change.is_nothing() && files.is_empty();
            if is_same {
                came.same += 1;
                continue;
            }
            // One that is new itself and stands there twice is still one.
            let entry = match places.get(&id) {
                Some(&at) => &mut new[at],
                None => touched.entry(id.clone()).or_insert_with(|| here[&id].clone()),
            };
            apply(entry, &change);
            for (name, bytes) in files {
                set_file(entry, name, lay(binaries, &bytes.0));
            }
        }
        came.more = touched.len();

        let root = self.root_mut();
        exchange(root, &mut touched, most);
        let at = root.parts.iter().position(|part| matches!(part, Part::Element(one) if one.name == "Group")).unwrap_or(root.parts.len());
        root.parts.splice(at..at, new.into_iter().map(Part::Element));
        came
    }

    /// How many older states of a thing stay.
    pub(crate) fn most(&self) -> i64 {
        self.file.tree.child("Meta").and_then(|meta| meta.words("HistoryMaxItems").parse().ok()).unwrap_or(10)
    }

    /// Everything came out of another file of this kind (merge.rs), and `before` was here. What the browser has saved for the same name on the same
    /// site is not needed beside it any more. Gives back how many these were.
    pub fn fold(&mut self, before: &HashSet<Id>) -> usize {
        // Once through all of them: to look each one up by its number would take minutes with many thousands.
        let (mut old, mut new) = (vec![], HashMap::<[u8; 32], Vec<Item>>::new());
        self.each(|item, entry| {
            if item.is_gone || item.kind != Kind::Login {
                return;
            }
            let face = face_of(entry, &self.file.binaries);
            if !before.contains(&item.id) {
                new.entry(face).or_default().push(item);
            } else if is_plain(entry) {
                old.push((item, face));
            }
        });
        let mut count = 0;
        for (item, face) in old {
            let Some(same) = new.get_mut(&face).into_iter().flatten().find(|one| shares_site(&one.sites, &item.sites)) else { continue };
            let ours = (same.ours == Ours::default()).then(|| item.ours.clone());
            // Several of ours can go into the same new one.
            same.sites = all_sites(&same.sites, &item.sites);
            same.ours = ours.clone().unwrap_or_else(|| same.ours.clone());
            let change = Change { sites: Some(same.sites.clone()), ours, ..Default::default() };
            let id = same.id.clone();
            self.change(&id, &change);
            self.erase(&item.id);
            count += 1;
        }
        count
    }

    /// Files to which nothing leads any more go, also from the history, and the others get new numbers.
    pub fn tidy(&mut self) {
        let mut used = HashSet::new();
        self.file.tree.walk(&mut |one| {
            if one.name == "Value" {
                used.extend(one.attribute("Ref").and_then(|at| at.parse::<usize>().ok()));
            }
        });
        let mut numbers = HashMap::new();
        let mut at = 0;
        self.file.binaries.retain(|_| {
            at += 1;
            let is_used = used.contains(&(at - 1));
            if is_used {
                numbers.insert(at - 1, numbers.len());
            }
            is_used
        });
        self.file.tree.walk(&mut |one| {
            if one.name == "Value" {
                if let Some(next) = one.attribute("Ref").and_then(|at| at.parse::<usize>().ok()).and_then(|at| numbers.get(&at)) {
                    one.set_attribute("Ref", &next.to_string());
                }
            }
        });
    }
}

fn set_file(entry: &mut Element, name: &str, at: usize) {
    entry.take(|one| one.name == "Binary" && one.words("Key") == name);
    let mut value = Element::new("Value");
    value.set_attribute("Ref", &at.to_string());
    let mut binary = Element::new("Binary");
    binary.push(Element::with("Key", name));
    binary.push(value);
    put_into(entry, binary);
}

impl Change {
    fn is_nothing(&self) -> bool {
        self.fields.is_empty() && self.sites.is_none() && self.tags.is_none() && self.ours.is_none()
    }
}

/* ---- Whether two things are the same one */

/// Only the name of a site, without what stands before and behind it.
fn host_of(site: &str) -> String {
    let rest = site.trim().split_once("://").map_or(site.trim(), |(_, rest)| rest);
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default().rsplit('@').next().unwrap_or_default().to_lowercase();
    host.strip_prefix("www.").map(String::from).unwrap_or(host)
}

/// `mail.example.org` and `example.org` have the same accounts. Whoever asks knows already that the name and the password are the same.
fn is_same_site(one: &str, other: &str) -> bool {
    let (one, other) = (host_of(one), host_of(other));
    let is_below = |long: &str, short: &str| short.contains('.') && long.strip_suffix(short).is_some_and(|before| before.ends_with('.'));
    !one.is_empty() && (one == other || is_below(&one, &other) || is_below(&other, &one))
}

fn shares_site(one: &[String], other: &[String]) -> bool {
    one.iter().any(|site| other.iter().any(|there| is_same_site(site, there)))
}

/// The first ones, and those of the second ones that are nowhere among them.
fn all_sites(first: &[String], second: &[String]) -> Vec<String> {
    let mut all = first.to_vec();
    for site in second {
        if !all.iter().any(|known| host_of(known) == host_of(site)) {
            all.push(site.clone());
        }
    }
    all
}

/// The same for two things that could be the same one: the name and the password, the number of a card, or all of a note.
fn face<'a>(kind: Kind, value: impl Fn(&str) -> &'a str, files: impl Iterator<Item = (&'a str, &'a [u8])>) -> [u8; 32] {
    let digits: String = value(NUMBER).chars().filter(char::is_ascii_digit).collect();
    let mut sums: Vec<_> = files.filter(|(name, _)| *name != "KeeAgent.settings").map(|(_, bytes)| sha256(&[bytes])).collect();
    sums.sort();
    let words = match kind {
        Kind::Login => vec!["login", value(USER), value(PASSWORD)],
        Kind::Card if !digits.is_empty() => vec!["card", &digits],
        Kind::Address => std::iter::once("address").chain(std::iter::once(value(USER))).chain(PLACE.map(&value)).collect(),
        Kind::Ssh => vec!["ssh"],
        _ => vec!["note", value(TITLE), value(NOTES), &digits],
    };
    let mut all = Vec::new();
    // With its length before each part no two different lists look the same.
    for part in words.iter().map(|part| part.as_bytes()).chain(if kind == Kind::Ssh { &sums[..] } else { &[] }.iter().map(|sum| &sum[..])) {
        all.extend((part.len() as u64).to_le_bytes());
        all.extend(part);
    }
    sha256(&[&Zeroizing::new(all)])
}

fn face_of(entry: &Element, binaries: &[Binary]) -> [u8; 32] {
    let value = |name: &str| strings(entry).find(|(key, _)| key == name).map_or("", |(_, value)| value.text());
    let files: Vec<_> =
        entry.all("Binary").filter_map(|one| Some((one.words("Key"), binaries.get(one.child("Value")?.attribute("Ref")?.parse::<usize>().ok()?)?))).collect();
    face(kind_of(entry, ours_of(entry).as_ref()), value, files.iter().map(|(name, file)| (name.as_str(), &file.bytes[..])))
}

/// Nothing stands there but what the browser itself writes for a password that it has saved.
fn is_plain(entry: &Element) -> bool {
    strings(entry).all(|(key, value)| [TITLE, USER, PASSWORD, SITE].contains(&key.as_str()) || key.starts_with(MORE_SITES) || value.text().is_empty())
        && entry.child("Binary").is_none()
        && entry.child("History").is_none_or(|history| history.elements().next().is_none())
        && tags(entry).is_empty()
}

type Files<'a> = Vec<&'a (String, Bytes)>;

/// What `entry` does not have of this one, or nothing when they are two different things after all.
fn missing<'a>(entry: &Element, kind: Kind, new: &'a Coming) -> Option<(Change, Files<'a>)> {
    let has = |name: &str| field(entry, name).unwrap_or_default();
    let (here, there) = (sites(entry), new.change.sites.clone().unwrap_or_default());
    let title = new.change.fields.get(TITLE).map_or("", |field| field.value.as_str());
    let is_same_title = has(TITLE).to_lowercase() == title.to_lowercase();
    // Without a site on one of the sides only its name says what it is for.
    if kind == Kind::Login && !shares_site(&here, &there) && !(is_same_title && (here.is_empty() || there.is_empty())) {
        return None;
    }
    let mut change = Change::default();
    for (name, value) in new.change.fields.iter().filter(|(_, field)| !field.value.is_empty()) {
        let old = has(name);
        let next = match name.as_str() {
            _ if old == value.value => continue,
            _ if old.is_empty() => value.value.clone(),
            // The browser calls everything by its site.
            TITLE if here.iter().any(|site| host_of(site) == old.to_lowercase()) => value.value.clone(),
            TITLE => continue,
            NOTES if old.contains(&value.value) => continue,
            NOTES => format!("{old}\n\n{}", value.value),
            NUMBER => continue,
            _ => return None,
        };
        change.fields.insert(name.clone(), Field { value: next, is_secret: value.is_secret });
    }
    let all = all_sites(&here, &there);
    change.sites = (all != here).then_some(all);
    let mut all = tags(entry);
    let count = all.len();
    for tag in new.change.tags.iter().flatten() {
        if !all.contains(tag) {
            all.push(tag.clone());
        }
    }
    change.tags = (all.len() > count).then_some(all);
    let files = new.files.iter().filter(|(name, _)| entry.all("Binary").all(|one| one.words("Key") != *name)).collect();
    Some((change, files))
}

/// Gives something new the times and the older passwords that it had in the other program.
fn past(entry: &mut Element, one: &Coming) {
    let now = time::now();
    let is_real = |when: &i64| (1..=now).contains(when);
    let changed = one.changed.filter(is_real).unwrap_or(now);
    set_time(entry, "CreationTime", one.created.filter(is_real).unwrap_or(changed).min(changed));
    set_time(entry, "LastModificationTime", changed);
    let mut earlier: Vec<_> = one.earlier.iter().filter(|(when, password)| is_real(when) && !password.is_empty()).collect();
    earlier.sort();
    if earlier.is_empty() {
        return;
    }
    let like = entry.clone();
    let history = entry.child_mut("History");
    for (when, password) in earlier.iter().rev().take(10).rev() {
        let mut before = like.clone();
        set_field(&mut before, PASSWORD, password, true);
        set_time(&mut before, "LastModificationTime", *when);
        history.push(before);
    }
}

fn apply(entry: &mut Element, change: &Change) {
    for (name, Field { value, is_secret }) in &change.fields {
        set_field(entry, name, value, *is_secret);
    }
    if let Some(all) = &change.sites {
        let old: Vec<_> = strings(entry).map(|(key, _)| key).filter(|key| key.starts_with(MORE_SITES)).collect();
        old.iter().for_each(|key| set_field(entry, key, "", false));
        set_field(entry, SITE, all.first().map_or("", String::as_str), false);
        for (at, site) in all.iter().skip(1).enumerate() {
            let name = if at == 0 { MORE_SITES.into() } else { format!("{MORE_SITES}_{at}") };
            set_field(entry, &name, site, false);
        }
    }
    if let Some(tags) = &change.tags {
        entry.set("Tags", &tags.join(";"));
    }
    if let Some(ours) = &change.ours {
        let known = ours_of(entry);
        let mut ours = ours.clone();
        if let Some(known) = &known {
            ours.quiet = ours.quiet.or_else(|| known.quiet.clone());
            ours.unheard = if ours.unheard.is_empty() { known.unheard.clone() } else { ours.unheard };
            ours.was = ours.was.or_else(|| known.was.clone());
        }
        if known.as_ref() != Some(&ours) {
            set_ours(entry, &ours);
        }
    }
}

/// A thing with nothing in it but what was said.
fn made(change: &Change) -> Element {
    let mut entry = Element::new("Entry");
    entry.push(Element::with("UUID", &BASE64_STANDARD.encode(new_id())));
    entry.push(Element::with("IconID", "0"));
    entry.push(times(time::now()));
    for name in USUAL {
        set_field(&mut entry, name, "", false);
    }
    apply(&mut entry, change);
    entry
}

/// Whether this is the thing with that number, as it stands in the file.
fn has_id(element: &Element, words: &str) -> bool {
    element.child("UUID").is_some_and(|id| id.text().trim() == words)
}

/// Everything that does not lie in the bin.
fn living<'a>(group: &'a Element, bin: &Option<Id>) -> Vec<&'a Element> {
    let inside = group.all("Group").filter(|inside| bin.as_ref() != Some(&id_of(inside))).flat_map(|inside| living(inside, bin));
    group.all("Entry").chain(inside).collect()
}

/// Puts these in the place of the ones with the same number. How those were stays in their history.
fn exchange(group: &mut Element, new: &mut HashMap<Id, Element>, most: i64) {
    for one in group.elements_mut() {
        match one.name.as_str() {
            _ if new.is_empty() => return,
            "Group" => exchange(one, new, most),
            "Entry" => {
                if let Some(next) = new.remove(&id_of(one)) {
                    let before = std::mem::replace(one, next);
                    note_change(one, before, most);
                }
            }
            _ => {}
        }
    }
}

/// Puts a file among the others and gives back its place.
pub(crate) fn lay(binaries: &mut Vec<Binary>, bytes: &[u8]) -> usize {
    binaries.push(Binary { is_secret: true, bytes: Zeroizing::new(bytes.to_vec()) });
    binaries.len() - 1
}

pub(crate) fn note_change(entry: &mut Element, before: Element, most: i64) {
    if *entry != before {
        // Two changes in the same second also come one after the other.
        set_time(entry, "LastModificationTime", time::now().max(time_of(&before, "LastModificationTime") + 1));
        remember(entry, before, most);
    }
}

/// The oldest stands first, and only so many stay.
fn remember(entry: &mut Element, mut before: Element, most: i64) {
    before.take(|one| one.name == "History");
    let history = entry.child_mut("History");
    history.push(before);
    let count = history.elements().count() as i64;
    if most >= 0 && count > most {
        history.parts.drain(..(count - most) as usize);
    }
}
