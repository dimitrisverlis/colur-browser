//! A file of somebody else that comes into ours, and files that were made to do harm. Whatever stands in them, nothing that is here may change or
//! go, and to open them may take neither minutes nor all of the memory.

use base64::prelude::*;
use keys::desk::{Bare, Desk};
use keys::kdbx::{Composite, Element, File, Kdf, Wrong};
use keys::keeper::Keeper;
use keys::vault::{Bytes, Change, Coming, Field, Kind, Ours, Vault, NOTES, PASSWORD, SITE, TITLE, USER};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

fn quick() -> Kdf {
    Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] }
}

fn change(fields: &[(&str, &str)]) -> Change {
    let field = |name: &str, value: &str| Field { value: value.into(), is_secret: ![TITLE, USER, SITE, NOTES].contains(&name) };
    Change { fields: fields.iter().map(|(name, value)| (name.to_string(), field(name, value))).collect(), ..Change::default() }
}

fn bytes(id: &str) -> String {
    BASE64_STANDARD.encode((0..16).map(|at| u8::from_str_radix(&id[at * 2..at * 2 + 2], 16).unwrap()).collect::<Vec<_>>())
}

struct Room {
    desk: Desk,
    folder: PathBuf,
}

impl Room {
    fn new(name: &str) -> Room {
        let folder = std::env::temp_dir().join(format!("stranger-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join("mine.kdbx");
        let key = Composite::from_password("mine");
        let mut mine = Vault::new("Mine");
        mine.file.kdf = quick();
        std::fs::write(&file, mine.file.write(&key).unwrap()).unwrap();
        let mut room = Room { desk: Desk::new(Keeper::new(&folder.join("home")), Box::new(Bare)), folder };
        assert_eq!(room.ask(json!({ "do": "take", "file": file, "password": "mine" })), true);
        room
    }
    fn ask(&mut self, what: Value) -> Value {
        let (mut answer, _) = self.desk.answer(&what.to_string());
        if answer.get("is").is_some() {
            answer["is"].take()
        } else {
            json!({ "wrong": answer["wrong"] })
        }
    }
    fn add(&mut self, title: &str, password: &str) -> String {
        let new = json!({ "fields": { TITLE: { "value": title }, USER: { "value": "maria" }, PASSWORD: { "value": password, "isSecret": true } } });
        self.ask(json!({ "do": "add", "all": [new] }))[0].as_str().unwrap().into()
    }
    fn bring(&mut self, theirs: &Vault) -> Value {
        let path = self.folder.join("theirs.kdbx");
        std::fs::write(&path, theirs.file.write(&Composite::from_password("theirs")).unwrap()).unwrap();
        self.ask(json!({ "do": "bring", "file": path, "password": "theirs" }))
    }
    fn password(&mut self, id: &str) -> Value {
        self.ask(json!({ "do": "fields", "id": id }))[PASSWORD]["value"].clone()
    }
    fn titles(&mut self) -> Vec<String> {
        let mut all: Vec<_> = self.desk.keeper.vault().unwrap().items().into_iter().filter(|item| !item.is_gone).map(|item| item.title).collect();
        all.sort();
        all
    }
}

impl Drop for Room {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

fn theirs() -> Vault {
    let mut vault = Vault::new("Theirs");
    vault.file.kdf = quick();
    vault
}

fn root(vault: &mut Vault) -> &mut Element {
    vault.file.tree.child_mut("Root").child_mut("Group")
}

#[test]
fn it_deletes_nothing() {
    let mut room = Room::new("deletes");
    let mut shared = theirs();
    let bank = shared.add(&change(&[(TITLE, "Bank"), (PASSWORD, "one")]));
    shared.add(&change(&[(TITLE, "Shop"), (PASSWORD, "two")]));
    assert_eq!(room.bring(&shared)["added"].as_array().unwrap().len(), 2);
    let own = json!([[bank, { "fields": { PASSWORD: { "value": "my own", "isSecret": true } } }]]);
    assert_eq!(room.ask(json!({ "do": "change", "all": own })), 1);
    // They have deleted it for good meanwhile, and say so in their file.
    assert!(shared.erase(&bank));
    let came = room.bring(&shared);
    assert_eq!((came["added"].as_array().unwrap().len(), &came["same"]), (0, &json!(1)));
    assert_eq!(room.titles(), ["Bank", "Shop"]);
    assert_eq!(room.password(&bank), "my own");
}

#[test]
fn it_changes_nothing() {
    let mut room = Room::new("changes");
    let bank = room.add("Bank", "the right one");
    // The same number, and from the future.
    let mut evil = theirs();
    let id = evil.add(&change(&[(TITLE, "Bank"), (PASSWORD, "")]));
    let later = BASE64_STANDARD.encode(66_000_000_000_i64.to_le_bytes());
    let one = root(&mut evil).child_mut("Entry");
    assert_eq!(one.words("UUID"), bytes(&id));
    one.set("UUID", &bytes(&bank));
    one.child_mut("Times").set("LastModificationTime", &later);
    let old = one.clone();
    for _ in 0..12 {
        one.child_mut("History").push(old.clone());
    }
    let came = room.bring(&evil);
    assert_eq!(came["added"].as_array().unwrap().len(), 1, "it comes as something new");
    assert_eq!(room.password(&bank), "the right one");
    assert_eq!(room.ask(json!({ "do": "earlier", "id": bank })), json!([]));
}

#[test]
fn it_says_nothing_about_programs_and_forms() {
    let mut room = Room::new("ours");
    let mut evil = theirs();
    let ours = Ours { kind: Kind::Card, login: Some(json!({ "form": ["odd"] })), programs: vec![json!({ "file": "steam.exe" })], ..Default::default() };
    evil.add(&Change { ours: Some(ours), ..change(&[(TITLE, "Card"), ("Number", "4111")]) });
    room.bring(&evil);
    let items = room.ask(json!({ "do": "items" }));
    assert_eq!(items[0]["ours"], json!({ "kind": "card" }));
    assert_eq!(room.bring(&evil)["same"], 1);
}

#[test]
fn a_folder_cannot_take_the_place_of_a_thing_and_the_bin_stays_there() {
    let mut room = Room::new("folder");
    let bank = room.add("Bank", "mine");
    let mut evil = theirs();
    let gone = evil.add(&change(&[(TITLE, "Thrown away"), (PASSWORD, "x")]));
    evil.remove(&gone, "Bin");
    let mut folder = Element::new("Group");
    folder.push(Element::with("UUID", &bytes(&bank)));
    folder.push(Element::with("Name", "Folder"));
    let mut inside = Vault::new("a");
    inside.add(&change(&[(TITLE, "Inside"), (PASSWORD, "y")]));
    folder.push(root(&mut inside).child("Entry").unwrap().clone());
    root(&mut evil).push(folder);
    assert_eq!(room.bring(&evil)["added"].as_array().unwrap().len(), 1);
    assert_eq!(room.titles(), ["Bank", "Inside"]);
    assert_eq!(room.password(&bank), "mine");
}

#[test]
fn an_older_state_of_what_is_here_does_not_come_again() {
    let mut room = Room::new("older");
    let mut shared = theirs();
    let bank = shared.add(&change(&[(TITLE, "Bank"), (PASSWORD, "one")]));
    room.bring(&shared);
    room.ask(json!({ "do": "change", "all": [[bank, { "fields": { PASSWORD: { "value": "two", "isSecret": true } } }]] }));
    assert_eq!(room.bring(&shared), json!({ "added": [], "more": 0, "same": 1 }));
    // But what they have changed since is something else, and stands beside it.
    shared.change(&bank, &change(&[(PASSWORD, "three")]));
    assert_eq!(room.bring(&shared)["added"].as_array().unwrap().len(), 1);
    assert_eq!(room.password(&bank), "two");
}

#[test]
fn a_file_that_is_not_there_does_not_become_one_of_ours() {
    let mut room = Room::new("files");
    let mine = room.add("Mine", "x");
    room.ask(json!({ "do": "attach", "id": mine, "name": "key", "bytes": BASE64_STANDARD.encode("my secret key") }));
    let mut evil = theirs();
    let id = evil.add(&change(&[(TITLE, "Contract"), (PASSWORD, "y")]));
    evil.attach(&id, "contract.pdf", b"theirs");
    evil.file.binaries.clear();
    let came = room.bring(&evil);
    let contract = came["added"][0].clone();
    assert_eq!(room.ask(json!({ "do": "file", "id": contract, "name": "contract.pdf" }))["wrong"], "unknown");
    let items = room.ask(json!({ "do": "items" }));
    let files = |id: &Value| items.as_array().unwrap().iter().find(|item| item["id"] == *id).unwrap()["files"].clone();
    assert_eq!((files(&contract), files(&json!(mine))), (json!([]), json!(["key"])));
}

/// The bytes of a file with this tree in it.
fn with_tree(tree: Element) -> std::result::Result<Vec<u8>, Wrong> {
    let mut file: File = theirs().file;
    file.tree = tree;
    file.write(&Composite::from_password("theirs"))
}

#[test]
fn a_tree_that_would_fill_the_memory_is_refused() {
    let begin = Instant::now();
    let mut words = String::from("<KeePassFile>");
    words.push_str(&"<a/>".repeat(3_200_000));
    words.push_str("</KeePassFile>");
    assert_eq!(keys::kdbx::read_plain(words.as_bytes()).err(), Some(Wrong::TooMuch));
    // One with very many attributes, and very many with some.
    let many: String = (0..400_000).map(|at| format!(" a{at}=\"\"")).collect();
    assert_eq!(keys::kdbx::read_plain(format!("<KeePassFile{many}/>").as_bytes()).err(), Some(Wrong::TooMuch));
    let some: String = (0..30).map(|at| format!(" a{at}=\"\"")).collect();
    let words = format!("<KeePassFile>{}</KeePassFile>", format!("<a{some}/>").repeat(120_000));
    assert_eq!(keys::kdbx::read_plain(words.as_bytes()).err(), Some(Wrong::TooMuch));
    // Too many words can neither be written nor read.
    assert_eq!(with_tree(Element::with("KeePassFile", &"a".repeat(65 << 20))).err(), Some(Wrong::TooMuch));
    assert!(begin.elapsed() < Duration::from_secs(20), "{:?}", begin.elapsed());
}

#[test]
fn a_long_word_does_not_make_all_others_slow() {
    let mut vault = theirs();
    vault.add(&change(&[(TITLE, "Long"), (NOTES, &"word & word\n".repeat(1_500_000))]));
    for number in 0..500 {
        vault.add(&change(&[(TITLE, &format!("Short {number}"))]));
    }
    let key = Composite::from_password("theirs");
    let bytes = vault.file.write(&key).unwrap();
    let begin = Instant::now();
    Vault::open(&bytes, &key).unwrap();
    assert!(begin.elapsed() < Duration::from_secs(12), "{:?}", begin.elapsed());
}

#[test]
fn work_without_end_is_refused() {
    let mut vault = theirs();
    vault.file.kdf = Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 2 << 30, turns: 1, secret: vec![], note: vec![] };
    assert_eq!(vault.file.write(&Composite::from_password("a")).err(), Some(Wrong::TooMuch));
}

#[test]
fn many_thousands_come_in_a_moment() {
    let mut vault = theirs();
    let of = |number: usize| Coming {
        change: Change {
            sites: Some(vec![format!("https://site{number}.test")]),
            ..change(&[(TITLE, "Site"), (USER, "maria"), (PASSWORD, &format!("{number}"))])
        },
        files: if number % 10 == 0 { vec![("a.txt".into(), Bytes(Zeroizing::new(vec![1, 2, 3])))] } else { vec![] },
        ..Default::default()
    };
    let all: Vec<_> = (0..12_000).map(of).collect();
    let begin = Instant::now();
    assert_eq!(vault.take_in(&all).added.len(), 12_000);
    assert_eq!(vault.take_in(&all).same, 12_000);
    assert!(begin.elapsed() < Duration::from_secs(8), "{:?}", begin.elapsed());

    let mut room = Room::new("many");
    let begin = Instant::now();
    assert_eq!(room.bring(&vault)["added"].as_array().unwrap().len(), 12_000);
    assert_eq!(room.bring(&vault)["same"], 12_000);
    assert!(begin.elapsed() < Duration::from_secs(40), "{:?}", begin.elapsed());
    assert!(Path::new(&room.folder).exists());
}
