//! What the browser asks and what it hears, with a machine of our own in the place of Windows.

use keys::desk::{Desk, Machine};
use keys::keeper::Keeper;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use zeroize::Zeroizing;

/// Says yes as often as it is allowed to, and remembers what was copied.
#[derive(Clone, Default)]
struct Pretended {
    key: Arc<Mutex<u8>>,
    is_there: Arc<Mutex<bool>>,
    copied: Arc<Mutex<String>>,
}

impl Machine for Pretended {
    fn can_hello(&self) -> bool {
        true
    }
    fn hello(&self, question: &[u8], is_new: bool) -> Option<Zeroizing<[u8; 32]>> {
        let mut key = self.key.lock().unwrap();
        *key += u8::from(is_new);
        self.is_there.lock().unwrap().then(|| Zeroizing::new(std::array::from_fn(|at| question[at] ^ *key)))
    }
    fn copy(&self, words: &str) -> bool {
        *self.copied.lock().unwrap() = words.into();
        true
    }
}

struct Room {
    desk: Desk,
    machine: Pretended,
    folder: PathBuf,
}

impl Room {
    fn new(name: &str) -> Room {
        let folder = std::env::temp_dir().join(format!("desk-{name}-{}", std::process::id()));
        let machine = Pretended::default();
        *machine.is_there.lock().unwrap() = true;
        Room { desk: Desk::new(Keeper::new(&folder.join("home")), Box::new(machine.clone())), machine, folder }
    }
    fn ask(&mut self, mut what: Value) -> Value {
        what["n"] = json!(7);
        let (answer, _) = self.desk.answer(&what.to_string());
        assert_eq!(answer["n"], 7);
        answer.get("is").cloned().unwrap_or_else(|| json!({ "wrong": answer["wrong"] }))
    }
    fn create(&mut self) -> Value {
        let file = self.folder.join("a.kdbx");
        self.ask(json!({ "do": "create", "file": file, "password": "one two three", "name": "Κωδικοί" }))
    }
}

impl Drop for Room {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

#[test]
fn a_day_with_passwords() {
    let mut room = Room::new("day");
    assert_eq!(room.ask(json!({ "do": "state" }))["hasFile"], false);
    assert_eq!(room.create(), true);
    let new = json!({ "do": "add", "all": [
        { "fields": { "Title": { "value": "Shop" }, "UserName": { "value": "maria" }, "Password": { "value": "first", "isSecret": true }, "otp": { "value": "otpauth://totp/a?secret=JBSWY3DPEHPK3PXP", "isSecret": true } }, "sites": ["https://shop.test"], "files": [["a.txt", "aGk="]] },
        { "fields": { "Title": { "value": "Σημείωση" }, "Notes": { "value": "δύο γραμμές\nεδώ" } }, "ours": { "kind": "note" } },
    ] });
    let ids = room.ask(new);
    let shop = ids[0].clone();
    let items = room.ask(json!({ "do": "items" }));
    assert_eq!(
        (items[0]["title"].as_str(), items[0]["has"].to_string(), items[1]["kind"].as_str()),
        (Some("Shop"), "[\"Password\",\"otp\"]".into(), Some("note"))
    );
    assert!(!items.to_string().contains("first"), "a list has no secrets in it");
    assert_eq!(room.ask(json!({ "do": "change", "all": [[shop, { "fields": { "Password": { "value": "second", "isSecret": true } } }], ["ff", {}]] })), 1);
    assert_eq!(room.ask(json!({ "do": "fields", "id": shop }))["Password"]["value"], "second");
    assert_eq!(room.ask(json!({ "do": "earlier", "id": shop }))[0]["fields"]["Password"]["value"], "first");
    assert_eq!(room.ask(json!({ "do": "file", "id": shop, "name": "a.txt" })), "aGk=");
    assert_eq!(room.ask(json!({ "do": "code", "id": shop }))["code"].as_str().unwrap().len(), 6);
    assert_eq!(room.ask(json!({ "do": "copy", "id": shop, "field": "Password" })), true);
    assert_eq!(*room.machine.copied.lock().unwrap(), "second");
    assert_eq!(room.ask(json!({ "do": "remove", "ids": ids, "bin": "Κάδος" })), 2);
    assert!(room.ask(json!({ "do": "items" })).as_array().unwrap().iter().all(|item| item["isGone"] == true));
    assert_eq!(room.ask(json!({ "do": "bringBack", "ids": [shop] })), 1);
    assert_eq!(room.ask(json!({ "do": "erase", "ids": [ids[1]] })), 1);
    assert_eq!(room.ask(json!({ "do": "lock" })), true);
    for what in ["items", "fields", "earlier", "code", "copy", "file"] {
        assert_eq!(room.ask(json!({ "do": what, "id": shop, "field": "Password", "name": "a.txt" }))["wrong"], "locked", "{what}");
    }
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two" }))["wrong"], "password");
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two three" })), true);
    assert_eq!(room.ask(json!({ "do": "items" })).as_array().unwrap().len(), 1);
    // New passwords are there also while it is locked.
    assert_eq!(room.ask(json!({ "do": "password", "length": 30 })).as_str().unwrap().len(), 30);
}

#[test]
fn a_finger_opens_it_until_the_password_is_another_one() {
    let mut room = Room::new("finger");
    room.create();
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "unknown");
    assert_eq!(room.ask(json!({ "do": "helloOn", "password": "wrong" }))["wrong"], "password");
    assert_eq!(room.ask(json!({ "do": "helloOn", "password": "one two three" })), true);
    let written = std::fs::read_to_string(room.folder.join("home").join("settings.json")).unwrap();
    assert!(written.contains("question") && !written.contains("one two"));
    room.ask(json!({ "do": "lock" }));
    *room.machine.is_there.lock().unwrap() = false;
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "locked", "somebody else sits there");
    *room.machine.is_there.lock().unwrap() = true;
    assert_eq!(room.ask(json!({ "do": "hello" })), true);
    // Whoever has made a new PIN has another key, and the password still works.
    room.ask(json!({ "do": "lock" }));
    *room.machine.key.lock().unwrap() += 1;
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "otherPassword");
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two three" })), true);
    room.ask(json!({ "do": "helloOn", "password": "one two three" }));
    assert_eq!(room.ask(json!({ "do": "changePassword", "old": "one two three", "new": "four" })), true);
    assert_eq!(room.ask(json!({ "do": "state" }))["hello"], json!({ "can": true, "on": false }));
}

#[test]
fn another_file_comes_in_once() {
    let mut room = Room::new("bring");
    room.create();
    let file = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/files/test_db_with_password.kdbx");
    assert_eq!(room.ask(json!({ "do": "bring", "file": file, "password": "nothing" }))["wrong"], "password");
    let count = room.ask(json!({ "do": "bring", "file": file, "password": "demopass" }));
    assert!(count.as_u64().unwrap() > 0, "{count}");
    assert_eq!(room.ask(json!({ "do": "bring", "file": file, "password": "demopass" })), 0);
    let items = room.ask(json!({ "do": "items" }));
    assert_eq!(items.as_array().unwrap().len() as u64, count.as_u64().unwrap());
}

#[test]
fn nonsense_gets_an_answer_and_nothing_else() {
    let mut room = Room::new("nonsense");
    for line in ["", "{", "[]", "{\"do\":\"nothing\"}", "{\"do\":\"create\"}", "{\"do\":\"add\",\"all\":3}", "{\"do\":7}"] {
        assert_eq!(room.desk.answer(line).0["wrong"], "unknown", "{line}");
    }
}
