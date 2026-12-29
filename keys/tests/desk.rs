//! What the browser asks and what it hears, with a machine of our own in the place of Windows.

use base64::prelude::*;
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
fn a_site_asks_for_a_passkey() {
    let mut room = Room::new("passkey");
    let wanted = json!({ "site": "shop.test", "title": "Shop", "handle": "AQID", "user": "maria", "kinds": [-7, -257], "not": [] });
    let make = json!({ "do": "passkeyMake", "wanted": wanted });
    assert_eq!(room.ask(make.clone())["wrong"], "locked");
    room.create();
    let made = room.ask(make.clone());
    let credential = made["credential"].clone();
    assert!(credential.as_str().unwrap().len() == 43 && made["attestation"].is_string() && made.get("more").is_none());
    let list = room.ask(json!({ "do": "passkeys", "site": "shop.test", "only": [] }));
    assert_eq!((list[0]["user"].as_str(), list[0]["title"].as_str(), &list[0]["credential"]), (Some("maria"), Some("Shop"), &credential));

    let sum = "A".repeat(43);
    let sign = json!({ "do": "passkeySign", "site": "shop.test", "credential": credential, "sum": sum });
    let signed = room.ask(sign.clone());
    assert_eq!(signed["handle"], "AQID");
    assert!(signed["signature"].is_string() && signed["data"].is_string());
    // It lies there as other programs write it, and the key itself is among what is secret.
    let has = room.ask(json!({ "do": "items" }))[0]["has"].to_string();
    assert!(has.contains("KPEX_PASSKEY_PRIVATE_KEY_PEM") && has.contains("KPEX_PASSKEY_USER_HANDLE"), "{has}");

    // The key itself never leaves, whoever asks.
    let id = list[0]["id"].clone();
    let fields = room.ask(json!({ "do": "fields", "id": id })).to_string();
    assert!(fields.contains("KPEX_PASSKEY_RELYING_PARTY") && !fields.contains("PRIVATE KEY"), "{fields}");
    assert_eq!(room.ask(json!({ "do": "copy", "id": id, "field": "KPEX_PASSKEY_PRIVATE_KEY_PEM" }))["wrong"], "unknown");

    // Whoever has opened it a moment ago has shown who they are. Later that does not count any more.
    let flags = |signed: &Value| BASE64_URL_SAFE_NO_PAD.decode(signed["data"].as_str().unwrap()).unwrap()[32];
    assert_eq!((room.ask(json!({ "do": "isProved" })), flags(&signed)), (json!(true), 0x1D));
    room.ask(json!({ "do": "unprove" }));
    let later = room.ask(sign.clone());
    assert_eq!((room.ask(json!({ "do": "isProved" })), flags(&later)), (json!(false), 0x19));
    assert_eq!(room.ask(json!({ "do": "prove" }))["wrong"], "unknown", "nobody has turned Windows Hello on");
    assert_eq!(room.ask(json!({ "do": "check", "password": "wrong" }))["wrong"], "password");
    assert_eq!(room.ask(json!({ "do": "isProved" })), false);
    room.ask(json!({ "do": "helloOn", "password": "one two three" }));
    assert_eq!(room.ask(json!({ "do": "prove" })), true);
    assert_eq!(flags(&room.ask(sign.clone())), 0x1D);

    // A new one takes its place, and goes again when the page has not heard of it.
    assert_eq!(room.ask(json!({ "do": "passkeyPlace", "wanted": wanted })), true);
    let next = room.ask(make.clone());
    assert_eq!(next["id"], id);
    let earlier = room.ask(json!({ "do": "earlier", "id": id })).to_string();
    assert!(!earlier.contains("PRIVATE KEY"), "{earlier}");
    assert_eq!(room.ask(json!({ "do": "passkeysBefore", "id": id }))[0]["credential"], credential);
    assert_eq!(room.ask(json!({ "do": "passkeyTakeBack", "id": id, "credential": next["credential"] })), true);
    assert_eq!(room.ask(sign.clone())["handle"], "AQID");

    let mut again = make.clone();
    again["wanted"]["not"] = json!([credential]);
    assert_eq!(room.ask(again)["wrong"], "exists");
    let mut other = make.clone();
    other["wanted"]["kinds"] = json!([-257]);
    assert_eq!(room.ask(other)["wrong"], "damaged");
    room.ask(json!({ "do": "lock" }));
    assert_eq!(room.ask(sign.clone())["wrong"], "locked");
    room.ask(json!({ "do": "unlock", "password": "one two three" }));
    assert_eq!(room.ask(sign.clone())["handle"], "AQID");
    assert_eq!(room.ask(json!({ "do": "passkeyRemove", "id": id, "bin": "Bin" })), true);
    assert_eq!(room.ask(sign)["wrong"], "unknown");
}

#[test]
fn a_day_with_passwords() {
    let mut room = Room::new("day");
    assert_eq!(room.ask(json!({ "do": "state" }))["hasFile"], false);
    assert_eq!(room.create(), true);
    let new = json!({ "do": "add", "all": [
        { "fields": { "Title": { "value": "Shop" }, "UserName": { "value": "maria" }, "Password": { "value": "first", "isSecret": true }, "otp": { "value": "otpauth://totp/a?secret=JBSWY3DPEHPK3PXP", "isSecret": true } }, "sites": ["https://shop.test"] },
        { "fields": { "Title": { "value": "Σημείωση" }, "Notes": { "value": "δύο γραμμές\nεδώ" } }, "ours": { "kind": "note" } },
    ] });
    let ids = room.ask(new);
    let shop = ids[0].clone();
    assert_eq!(room.ask(json!({ "do": "attach", "id": shop, "name": "a.txt", "bytes": "aGk=" })), true);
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
    assert_eq!(room.ask(json!({ "do": "check", "password": "one two three" })), true);
    assert_eq!(room.ask(json!({ "do": "check", "password": "one" }))["wrong"], "password");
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
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "unknown");
    assert_eq!(room.ask(json!({ "do": "state" }))["hello"]["on"], false, "what was kept is of no use any more");
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two three" })), true);
    room.ask(json!({ "do": "helloOn", "password": "one two three" }));
    assert_eq!(room.ask(json!({ "do": "changePassword", "old": "one two three", "new": "four" })), true);
    assert_eq!(room.ask(json!({ "do": "state" }))["hello"], json!({ "can": true, "on": false }));
}

/// Whoever has only used their finger for a year does not know the main password any more. As long as the finger opens it they can choose another one, and
/// nobody else can.
#[test]
fn a_finger_says_who_may_choose_another_main_password() {
    let mut room = Room::new("renew");
    room.create();
    room.ask(json!({ "do": "add", "all": [{ "fields": { "Title": { "value": "Bank" } } }] }));
    let begin = |room: &mut Room| room.ask(json!({ "do": "renewBegin" }));
    let renew = |room: &mut Room| room.ask(json!({ "do": "renewPassword", "new": "four five six" }));
    let renewed = |room: &mut Room| room.ask(json!({ "do": "state" }))["renewed"].clone();
    assert_eq!(begin(&mut room)["wrong"], "unknown", "nobody has turned Windows Hello on");
    room.ask(json!({ "do": "helloOn", "password": "one two three" }));

    // It stands open, and somebody else sits there.
    *room.machine.is_there.lock().unwrap() = false;
    assert_eq!((begin(&mut room)["wrong"].clone(), renew(&mut room)["wrong"].clone()), (json!("locked"), json!("locked")));
    *room.machine.is_there.lock().unwrap() = true;
    assert_eq!(renew(&mut room)["wrong"], "locked", "the finger comes first");
    // Nor does it do anything while it is locked: that is opened first, and everybody sees that. What a finger has said before is over then.
    assert_eq!(begin(&mut room), true);
    room.ask(json!({ "do": "lock" }));
    assert_eq!(begin(&mut room)["wrong"], "locked");
    assert_eq!(room.ask(json!({ "do": "hello" })), true);
    assert_eq!(renew(&mut room)["wrong"], "locked", "somebody has only opened it");
    // A new PIN gives other answers. These open nothing, and what was kept is of no use any more.
    *room.machine.key.lock().unwrap() += 1;
    assert_eq!(begin(&mut room)["wrong"], "unknown");
    assert_eq!(room.ask(json!({ "do": "state" }))["hello"]["on"], false);
    room.ask(json!({ "do": "helloOn", "password": "one two three" }));

    assert_eq!((begin(&mut room), renewed(&mut room)), (json!(true), Value::Null));
    // Something can hold the file just then. The finger still counts, and it says what is wrong.
    let (file, aside) = (room.folder.join("a.kdbx"), room.folder.join("aside"));
    std::fs::rename(&file, &aside).unwrap();
    std::fs::create_dir(&file).unwrap();
    let held = renew(&mut room);
    std::fs::remove_dir(&file).unwrap();
    std::fs::rename(&aside, &file).unwrap();
    assert!(held["wrong"] != "unknown" && held["wrong"] != "locked", "{held}");
    assert_eq!(renew(&mut room), true);
    assert_eq!(renew(&mut room)["wrong"], "locked", "one finger, one password");
    // Whoever looks at their passwords in the next weeks hears of it, also before they are open. The copy from before opens with the one that they had.
    let when = renewed(&mut room);
    assert!(when.as_i64().is_some_and(|when| when > 1_700_000_000));
    let before = |room: &mut Room| room.ask(json!({ "do": "copyBefore" })).as_str().map(PathBuf::from);
    let opens_with = |path: &PathBuf, password: &str| keys::vault::Vault::open(&std::fs::read(path).unwrap(), &keys::kdbx::Composite::from_password(password)).is_ok();
    let copy = before(&mut room).unwrap();
    assert!(opens_with(&copy, "one two three"));
    room.ask(json!({ "do": "lock" }));
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two three" }))["wrong"], "password");
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "four five six" })), true);
    assert_eq!(room.ask(json!({ "do": "items" }))[0]["title"], "Bank");
    // What the finger could open was the old one.
    assert_eq!(room.ask(json!({ "do": "state" }))["hello"]["on"], false);
    // However much somebody changes on that day, the copy stays. And whoever leaves the file and takes it again cannot bury it that way.
    let id = room.ask(json!({ "do": "items" }))[0]["id"].clone();
    for turn in 0..14 {
        room.ask(json!({ "do": "change", "all": [[id, { "fields": { "Notes": { "value": format!("{turn}") } } }]] }));
    }
    assert_eq!(before(&mut room), Some(copy.clone()));
    assert!(room.ask(json!({ "do": "copies" })).as_array().unwrap().len() <= 12);
    room.ask(json!({ "do": "forget" }));
    assert_eq!(renewed(&mut room), Value::Null);
    assert_eq!(room.ask(json!({ "do": "take", "file": file, "password": "four five six" })), true);
    // The file says when that began, or the name of the copy from before, which can be a little later. Here it stood when it was done.
    let since = renewed(&mut room).as_i64().zip(when.as_i64()).map(|(file, here)| here - file);
    assert!(since.is_some_and(|since| since.abs() < 30), "{since:?}");
    assert_eq!(before(&mut room), Some(copy.clone()));
    // Whoever goes back to that copy gets it out of our folder first: there it would be thrown away one day.
    room.ask(json!({ "do": "forget" }));
    let free = room.folder.join("Passwords").join("mine again.kdbx");
    let take = |room: &mut Room, more: Value| {
        let mut ask = json!({ "do": "take", "file": copy, "password": "one two three" });
        more.as_object().unwrap().iter().for_each(|(name, value)| ask[name] = value.clone());
        room.ask(ask)
    };
    assert_eq!(take(&mut room, json!({}))["wrong"], "exists");
    assert_eq!(take(&mut room, json!({ "free": free, "password": "not mine" }))["wrong"], "password");
    assert!(!free.exists());
    assert_eq!(take(&mut room, json!({ "free": free })), true);
    assert_eq!((room.ask(json!({ "do": "state" }))["file"].clone(), free.exists(), copy.exists()), (json!(free), true, true));
    assert_eq!(renewed(&mut room), Value::Null, "it is from before that");
    room.ask(json!({ "do": "forget" }));
    assert_eq!(room.ask(json!({ "do": "take", "file": file, "password": "four five six" })), true);
    // Whoever does not get in, because they do not remember it, opens it for that with one finger.
    room.ask(json!({ "do": "helloOn", "password": "four five six" }));
    room.ask(json!({ "do": "lock" }));
    assert_eq!(room.ask(json!({ "do": "hello", "renews": true })), true);
    assert_eq!(room.ask(json!({ "do": "renewPassword", "new": "six seven eight" })), true);
    assert_eq!(room.ask(json!({ "do": "check", "password": "six seven eight" })), true);
    // It is about this file only.
    let other = room.folder.join("b.kdbx");
    room.ask(json!({ "do": "create", "file": other, "password": "seven eight nine", "name": "Other" }));
    assert_eq!(renewed(&mut room), Value::Null);
}

/// The clock of a computer can be days ahead. That neither hides the news nor lets it stand there for ever, and it hides no later one.
#[test]
fn a_wrong_clock_hides_nothing() {
    const DAY: i64 = 86_400;
    let mut room = Room::new("clock");
    room.create();
    let file = room.folder.join("a.kdbx");
    let now = 1_800_000_000;
    let at = |days: i64| keys::time::stop_at(Some(now + days * DAY));
    let renewed = |room: &mut Room| room.ask(json!({ "do": "state" }))["renewed"].as_i64().map(|when| (when - now) / DAY);
    let renew = |room: &mut Room, old: &str, new: &str| {
        room.ask(json!({ "do": "helloOn", "password": old }));
        assert_eq!((room.ask(json!({ "do": "renewBegin" })), room.ask(json!({ "do": "renewPassword", "new": new }))), (json!(true), json!(true)));
    };
    at(400);
    renew(&mut room, "one two three", "four five six");
    at(0);
    assert_eq!(renewed(&mut room), Some(0));
    // The same on a computer that only gets the file.
    room.ask(json!({ "do": "forget" }));
    assert_eq!(room.ask(json!({ "do": "take", "file": file, "password": "four five six" })), true);
    assert_eq!(renewed(&mut room), Some(0));
    let open = |room: &mut Room, password: &str| {
        room.ask(json!({ "do": "lock" }));
        assert_eq!(room.ask(json!({ "do": "unlock", "password": password })), true);
    };
    at(29);
    open(&mut room, "four five six");
    assert_eq!(renewed(&mut room), Some(0));
    at(31);
    open(&mut room, "four five six");
    assert_eq!(renewed(&mut room), None);
    renew(&mut room, "four five six", "six seven eight");
    room.ask(json!({ "do": "forget" }));
    at(33);
    assert_eq!(room.ask(json!({ "do": "take", "file": file, "password": "six seven eight" })), true);
    assert!(renewed(&mut room).is_some());
    keys::time::stop_at(None);
}

/// Whoever knows only their finger would never come in again without it.
#[test]
fn only_the_main_password_turns_the_finger_off() {
    let mut room = Room::new("finger-off");
    room.create();
    room.ask(json!({ "do": "helloOn", "password": "one two three" }));
    let is_on = |room: &mut Room| room.ask(json!({ "do": "state" }))["hello"]["on"].clone();
    assert_eq!(room.ask(json!({ "do": "helloOff" }))["wrong"], "unknown");
    assert_eq!(room.ask(json!({ "do": "helloOff", "password": "one two" }))["wrong"], "password");
    room.ask(json!({ "do": "lock" }));
    assert_eq!(room.ask(json!({ "do": "helloOff", "password": "one two three" }))["wrong"], "locked");
    assert_eq!((is_on(&mut room), room.ask(json!({ "do": "hello" }))), (json!(true), json!(true)));
    assert_eq!(room.ask(json!({ "do": "helloOff", "password": "one two three" })), true);
    assert_eq!(is_on(&mut room), false);
}

#[test]
fn an_easy_main_password_is_called_so() {
    let mut room = Room::new("judge");
    let mut is_weak = |password: &str| room.ask(json!({ "do": "judge", "password": password })) == json!(true);
    for easy in ["1234567890", "password12", "aaaaaaaaaaaa", "qwertyuiop", "κωδικος123", "abcdefghij"] {
        assert!(is_weak(easy), "{easy}");
    }
    for good in ["kavala rain 47 lamps", "Tr0ub4dor&3xyz!", "ελια θρανιο πετρα λιμνη ανεμος κερι"] {
        assert!(!is_weak(good), "{good}");
    }
}

/// Several states can be from the same second, and something can change between the look and the press.
#[test]
fn a_password_from_before_can_be_copied() {
    let mut room = Room::new("before");
    room.create();
    let id = room.ask(json!({ "do": "add", "all": [{ "fields": { "Title": { "value": "Shop" }, "Password": { "value": "first", "isSecret": true } } }] }))[0].clone();
    for next in ["second", "third"] {
        room.ask(json!({ "do": "change", "all": [[id, { "fields": { "Password": { "value": next, "isSecret": true } } }]] }));
    }
    let earlier = room.ask(json!({ "do": "earlier", "id": id }));
    let seen: Vec<_> = earlier.as_array().unwrap().iter().map(|one| one["fields"]["Password"]["value"].as_str().unwrap().to_string()).collect();
    assert_eq!(seen, ["second", "first"]);
    for (at, password) in seen.iter().enumerate() {
        assert_eq!(room.ask(json!({ "do": "copy", "id": id, "field": "Password", "at": at, "when": earlier[at]["when"] })), true);
        assert_eq!(*room.machine.copied.lock().unwrap(), *password);
    }
    assert_eq!(room.ask(json!({ "do": "copy", "id": id, "field": "Password", "at": 0, "when": 1 }))["wrong"], "unknown");
    assert_eq!(room.ask(json!({ "do": "copy", "id": id, "field": "Password", "at": 9, "when": earlier[0]["when"] }))["wrong"], "unknown");
}

/// Somebody who opens their passwords with a finger each day may not know the main one by heart any more. So whoever can put another file there, even for
/// a moment, must not be able to take that away.
#[test]
fn a_strange_file_does_not_take_the_finger_away() {
    let mut room = Room::new("strange");
    room.create();
    let (file, home) = (room.folder.join("a.kdbx"), room.folder.join("home"));
    let has_finger = |room: &mut Room| room.ask(json!({ "do": "state" }))["hello"]["on"].clone();
    let made = |password: &str| {
        let mut vault = keys::vault::Vault::new("Passwords");
        vault.file.kdf = keys::kdbx::Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] };
        vault.file.write(&keys::kdbx::Composite::from_password(password)).unwrap()
    };
    room.ask(json!({ "do": "add", "all": [{ "fields": { "Title": { "value": "Bank" } } }] }));
    room.ask(json!({ "do": "helloOn", "password": "one two three" }));
    room.ask(json!({ "do": "lock" }));
    let mine = std::fs::read(&file).unwrap();
    std::fs::write(&file, made("theirs")).unwrap();
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "otherPassword");
    assert_eq!(has_finger(&mut room), true);
    std::fs::write(&file, &mine).unwrap();
    assert_eq!(room.ask(json!({ "do": "hello" })), true);

    // Or they bring theirs back with it.
    room.ask(json!({ "do": "lock" }));
    std::fs::write(&file, made("theirs")).unwrap();
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "otherPassword");
    *room.machine.is_there.lock().unwrap() = false;
    assert_eq!(room.ask(json!({ "do": "restore" }))["wrong"], "locked");
    *room.machine.is_there.lock().unwrap() = true;
    let other = room.ask(json!({ "do": "restore" }))["other"].as_str().map(PathBuf::from).unwrap();
    assert!(other.starts_with(&home) && other.exists());
    assert_eq!((room.ask(json!({ "do": "items" }))[0]["title"].clone(), has_finger(&mut room)), (json!("Bank"), json!(true)));

    // They have really chosen another one. Then the finger opens nothing any more, and somebody has to turn it on again.
    room.ask(json!({ "do": "lock" }));
    std::fs::write(&file, made("chosen elsewhere")).unwrap();
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "otherPassword");
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "chosen elsewhere" }))["wrong"], "stranger");
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "chosen elsewhere", "whose": "theirs", "before": "wrong" }))["wrong"], "password");
    assert_eq!(has_finger(&mut room), true);
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "chosen elsewhere", "whose": "theirs", "before": "one two three" })), true);
    assert_eq!((room.ask(json!({ "do": "items" }))[0]["title"].clone(), has_finger(&mut room)), (json!("Bank"), json!(false)));

    // The same when nothing is left of what was here last.
    room.ask(json!({ "do": "helloOn", "password": "chosen elsewhere" }));
    room.ask(json!({ "do": "lock" }));
    for one in std::fs::read_dir(&home).unwrap().flatten().filter(|one| one.file_name().to_string_lossy().starts_with("rest-")) {
        std::fs::remove_file(one.path()).unwrap();
    }
    std::fs::write(&file, made("another one")).unwrap();
    assert_eq!(room.ask(json!({ "do": "hello" }))["wrong"], "password");
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "another one" })), true);
    assert_eq!(has_finger(&mut room), false);
}

/// Whoever knows a password that somebody has replaced can put an older file there. Neither that password nor anything else of it counts, and the finger
/// opens theirs as before.
#[test]
fn an_older_file_changes_nothing() {
    let mut room = Room::new("older");
    room.create();
    let file = room.folder.join("a.kdbx");
    let older = std::fs::read(&file).unwrap();
    room.ask(json!({ "do": "changePassword", "old": "one two three", "new": "four five six" }));
    room.ask(json!({ "do": "add", "all": [{ "fields": { "Title": { "value": "Bank" } } }] }));
    room.ask(json!({ "do": "helloOn", "password": "four five six" }));
    for how in ["yes", "no", "finger"] {
        room.ask(json!({ "do": "lock" }));
        std::fs::write(&file, &older).unwrap();
        if how == "finger" {
            assert_eq!(room.ask(json!({ "do": "hello" })), true);
        } else {
            assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two three" }))["wrong"], "stranger");
        }
        if how == "yes" {
            assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two three", "whose": "theirs", "before": "four five six" })), false, "it is not the one that counts");
        } else if how == "no" {
            assert_eq!(room.ask(json!({ "do": "restore", "password": "four five six", "typed": "one two three" })), json!({ "other": null }));
        }
        room.ask(json!({ "do": "look" }));
        assert_eq!(room.ask(json!({ "do": "check", "password": "one two three" }))["wrong"], "password", "{how}");
        assert_eq!(room.ask(json!({ "do": "check", "password": "four five six" })), true, "{how}");
        assert_eq!((room.ask(json!({ "do": "items" }))[0]["title"].clone(), room.ask(json!({ "do": "state" }))["hello"]["on"].clone()), (json!("Bank"), json!(true)), "{how}");
        let there = std::fs::read(&file).unwrap();
        assert!(keys::vault::Vault::open(&there, &keys::kdbx::Composite::from_password("one two three")).is_err(), "{how}");
    }
}

/// Somebody has turned it off, and begins again one day with another file of the same name and the same password.
#[test]
fn what_was_here_before_does_not_come_into_another_file() {
    let mut room = Room::new("again");
    room.create();
    let file = room.folder.join("a.kdbx");
    let empty = std::fs::read(&file).unwrap();
    room.ask(json!({ "do": "add", "all": [{ "fields": { "Title": { "value": "From long ago" } } }] }));
    room.ask(json!({ "do": "forget" }));
    std::fs::write(&file, empty).unwrap();
    assert_eq!(room.ask(json!({ "do": "take", "file": file, "password": "one two three" })), true);
    assert_eq!(room.ask(json!({ "do": "items" })), json!([]));
    assert!(!room.ask(json!({ "do": "copies" })).as_array().unwrap().is_empty(), "it is not thrown away either");
}

#[test]
fn the_browser_hears_what_is_wrong_with_the_place() {
    let mut room = Room::new("place");
    room.create();
    let (file, other) = (room.folder.join("a.kdbx"), room.folder.join("b.kdbx"));
    let trouble = |room: &mut Room| room.ask(json!({ "do": "state" }))["trouble"].clone();
    assert_eq!(trouble(&mut room), Value::Null);
    room.ask(json!({ "do": "lock" }));
    std::fs::rename(&file, &other).unwrap();
    assert_eq!(room.ask(json!({ "do": "unlock", "password": "one two three" })), true);
    assert_eq!(trouble(&mut room), "noFile");
    assert_eq!(room.ask(json!({ "do": "add", "all": [{ "fields": { "Title": { "value": "Bank" } } }] })).as_array().unwrap().len(), 1);
    // Nothing of that has to do with what comes from a cloud.
    let mut phone = keys::vault::Vault::open(&std::fs::read(&other).unwrap(), &keys::kdbx::Composite::from_password("one two three")).unwrap();
    phone.add(&serde_json::from_value(json!({ "fields": { "Title": { "value": "Phone" } } })).unwrap_or_default());
    std::fs::write(room.folder.join("c.kdbx"), phone.file.write(&keys::kdbx::Composite::from_password("one two three")).unwrap()).unwrap();
    let from_there = room.folder.join("c.kdbx");
    assert_eq!(room.ask(json!({ "do": "meet", "file": from_there }))["wrong"], "place");
    assert_eq!(room.ask(json!({ "do": "followTo", "file": other })), true);
    assert_eq!((trouble(&mut room), room.ask(json!({ "do": "state" }))["file"].clone()), (Value::Null, json!(other)));
    assert_eq!(room.ask(json!({ "do": "meet", "file": from_there }))["isNew"], true);
    assert_eq!(room.ask(json!({ "do": "items" })).as_array().unwrap().len(), 2);
}

#[test]
fn another_file_comes_in_once() {
    let mut room = Room::new("bring");
    room.create();
    let file = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/files/test_db_with_password.kdbx");
    assert_eq!(room.ask(json!({ "do": "bring", "file": file, "password": "nothing" }))["wrong"], "password");
    let came = room.ask(json!({ "do": "bring", "file": file, "password": "demopass" }));
    let added = came["added"].as_array().unwrap().clone();
    assert!(!added.is_empty(), "{came}");
    assert_eq!(came["more"], 0);
    let again = room.ask(json!({ "do": "bring", "file": file, "password": "demopass" }));
    assert_eq!(again, json!({ "added": [], "more": 0, "same": added.len() }));
    let items = room.ask(json!({ "do": "items" }));
    assert_eq!(items.as_array().unwrap().iter().filter(|item| item["isGone"] == false).count(), added.len());
}

#[test]
fn things_from_another_program() {
    let mut room = Room::new("things");
    room.create();
    let mine = json!({ "fields": { "Title": { "value": "shop.test" }, "UserName": { "value": "maria" }, "Password": { "value": "first", "isSecret": true } }, "sites": ["https://shop.test"], "ours": { "kind": "login", "login": { "form": "https://shop.test" } } });
    let id = room.ask(json!({ "do": "add", "all": [mine] }))[0].clone();
    let theirs = json!([
        { "fields": { "Title": { "value": "The shop" }, "UserName": { "value": "maria" }, "Password": { "value": "first", "isSecret": true }, "Notes": { "value": "Behind the station" } }, "sites": ["https://www.shop.test/login"], "tags": ["Home"], "files": [["bill.txt", "aGk="]] },
        { "fields": { "Title": { "value": "Bank" }, "UserName": { "value": "maria" }, "Password": { "value": "new", "isSecret": true } }, "sites": ["bank.test"], "created": 1_500_000_000, "changed": 1_600_000_000, "earlier": [[1_550_000_000, "older"], [1_540_000_000, "oldest"]] },
    ]);
    let came = room.ask(json!({ "do": "takeIn", "all": theirs }));
    assert_eq!((came["added"].as_array().unwrap().len(), &came["more"], &came["same"]), (1, &json!(1), &json!(0)), "{came}");
    assert_eq!(room.ask(json!({ "do": "takeIn", "all": theirs })), json!({ "added": [], "more": 0, "same": 2 }));
    let items = room.ask(json!({ "do": "items" }));
    let shop = items.as_array().unwrap().iter().find(|item| item["id"] == id).unwrap();
    assert_eq!(
        (&shop["title"], &shop["tags"], &shop["files"], &shop["sites"]),
        (&json!("The shop"), &json!(["Home"]), &json!(["bill.txt"]), &json!(["https://shop.test"]))
    );
    assert_eq!(shop["ours"]["login"]["form"], "https://shop.test", "the browser still knows its form");
    let bank = items.as_array().unwrap().iter().find(|item| item["title"] == "Bank").unwrap();
    assert_eq!((&bank["created"], &bank["changed"]), (&json!(1_500_000_000), &json!(1_600_000_000)));
    let earlier = room.ask(json!({ "do": "earlier", "id": bank["id"] }));
    assert_eq!((&earlier[0]["fields"]["Password"]["value"], &earlier[1]["fields"]["Password"]["value"]), (&json!("older"), &json!("oldest")));
    // A file that is no letters at all, and nothing of the rest comes either.
    assert_eq!(room.ask(json!({ "do": "takeIn", "all": [{ "fields": { "Title": { "value": "a" } } }, { "files": [["a", "?"]] }] }))["wrong"], "unknown");
    assert_eq!(room.ask(json!({ "do": "items" })).as_array().unwrap().len(), 2);
}

#[test]
fn nonsense_gets_an_answer_and_nothing_else() {
    let mut room = Room::new("nonsense");
    for line in ["", "{", "[]", "{\"do\":\"nothing\"}", "{\"do\":\"create\"}", "{\"do\":\"add\",\"all\":3}", "{\"do\":7}"] {
        assert_eq!(room.desk.answer(line).0["wrong"], "unknown", "{line}");
    }
}

fn thing(title: &str, password: &str) -> Value {
    json!({ "fields": { "Title": { "value": title }, "UserName": { "value": "maria" }, "Password": { "value": password, "isSecret": true }, "Notes": { "value": format!("About {title}, κοντά στον σταθμό") } }, "sites": [format!("https://{}.test", title.to_lowercase())] })
}

#[test]
fn what_leaves_the_file_wants_the_main_password() {
    let mut room = Room::new("export");
    room.create();
    let ids = room.ask(json!({ "do": "add", "all": [thing("Shop", "s-3cret"), thing("Bank", "b-3cret")] }));
    let file = |name: &str| room.folder.join(name);
    let (table, list, locked, small) = (file("all.csv"), file("all.json"), file("all.kdbx"), file("small.kdbx"));
    let own = file("a.kdbx");
    for (form, path) in [(json!("table"), &table), (json!("list"), &list), (Value::Null, &locked)] {
        assert_eq!(room.ask(json!({ "do": "export", "form": form, "file": path, "password": "wrong" }))["wrong"], "password");
        assert!(!path.exists());
        assert_eq!(room.ask(json!({ "do": "export", "form": form, "file": path, "password": "one two three" }))["things"], 2, "{form}");
    }
    assert!(std::fs::read_to_string(&table).unwrap().contains("Shop,https://shop.test,maria,s-3cret,"));
    assert!(std::fs::read_to_string(&list).unwrap().contains("b-3cret"));
    let open = |path: &PathBuf, password: &str| keys::vault::Vault::open(&std::fs::read(path).unwrap(), &keys::kdbx::Composite::from_password(password));
    assert_eq!(open(&locked, "one two three").unwrap().items().len(), 2);
    // Nobody writes over the file itself, nor over what lies beside the settings.
    let before = std::fs::read(&own).unwrap();
    assert_eq!(room.ask(json!({ "do": "export", "form": "table", "file": own, "password": "one two three" }))["wrong"], "exists");
    let settings = room.folder.join("home").join("settings.json");
    assert_eq!(room.ask(json!({ "do": "export", "form": "table", "file": settings, "password": "one two three" }))["wrong"], "exists");
    assert_eq!(std::fs::read(&own).unwrap(), before);

    // One of them for somebody else.
    let given = room.ask(json!({ "do": "share", "ids": [ids[0]], "file": small, "password": "green apple", "name": "For Nikos" }));
    assert_eq!(given["things"], 1);
    let theirs = open(&small, "green apple").unwrap();
    assert_eq!(theirs.items().iter().map(|item| item.title.as_str()).collect::<Vec<_>>(), ["Shop"]);
    assert!(open(&small, "one two three").is_err());
    let many: Vec<_> = (0..21).map(|_| ids[0].clone()).collect();
    assert_eq!(room.ask(json!({ "do": "share", "ids": many, "file": small, "password": "green apple", "name": "All" }))["wrong"], "unknown");
    room.ask(json!({ "do": "lock" }));
    assert_eq!(room.ask(json!({ "do": "export", "form": "table", "file": table, "password": "one two three" }))["wrong"], "locked");
}

#[test]
fn words_in_notes_are_found_and_secrets_are_not() {
    let mut room = Room::new("search");
    room.create();
    let ids = room.ask(json!({ "do": "add", "all": [thing("Shop", "s-3cret"), thing("Bank", "b-3cret")] }));
    let mut find = |words: &str| room.ask(json!({ "do": "search", "words": words }));
    assert_eq!(find("ΣΤΑΘΜΌ shop"), json!([ids[0]]));
    assert_eq!(find("κοντα").as_array().unwrap().len(), 2);
    assert_eq!(find("3cret"), json!([]));
}

#[test]
fn an_older_copy_gives_back_what_has_gone_since() {
    let mut room = Room::new("past");
    room.create();
    let ids = room.ask(json!({ "do": "add", "all": [thing("Shop", "old"), thing("Bank", "bank")] }));
    // The next change lays this state aside.
    room.ask(json!({ "do": "change", "all": [[ids[0], { "fields": { "Password": { "value": "new", "isSecret": true } } }]] }));
    room.ask(json!({ "do": "erase", "ids": [ids[1]] }));
    let copies = room.ask(json!({ "do": "copies" }));
    let looked: Vec<Value> = copies.as_array().unwrap().iter().map(|copy| room.ask(json!({ "do": "copyLook", "when": copy["when"] }))).collect();
    let at = looked.iter().position(|one| one["then"].as_array().is_some_and(|all| all.len() == 2)).unwrap();
    let then = looked[at]["then"].as_array().unwrap();
    let of = |title: &str| then.iter().find(|one| one["title"] == title).unwrap();
    assert_eq!((&of("Bank")["isGone"], &of("Shop")["others"]), (&json!(true), &json!(["Password"])));
    assert!(!looked[at].to_string().contains("old"), "nothing secret");
    let when = copies[at]["when"].clone();
    assert_eq!(room.ask(json!({ "do": "copyBring", "when": when, "ids": ids })), 2);
    assert_eq!(room.ask(json!({ "do": "fields", "id": ids[0] }))["Password"]["value"], "old");
    assert_eq!(room.ask(json!({ "do": "items" })).as_array().unwrap().len(), 2);
    assert_eq!(room.ask(json!({ "do": "copyLook", "when": 5 }))["wrong"], "noFile");
}

#[test]
fn somebody_can_choose_other_keys() {
    let mut room = Room::new("keys");
    room.create();
    let usual = json!({ "ctrl": true, "shift": true, "alt": false, "win": false, "code": 32 });
    let which = |room: &mut Room| room.ask(json!({ "do": "state" }))["keys"]["which"].clone();
    assert_eq!(which(&mut room), usual);
    let mine = json!({ "ctrl": true, "shift": true, "alt": false, "win": false, "code": 80 });
    assert_eq!(room.ask(json!({ "do": "alone", "which": mine })), true);
    assert_eq!(which(&mut room), mine);
    // Ctrl C, a letter alone, Shift and a letter, only the keys at the side, and what is no key.
    for (ctrl, shift, code) in [(true, false, 67), (false, false, 80), (false, true, 80), (true, true, 17), (true, true, 0)] {
        assert_eq!(room.ask(json!({ "do": "alone", "which": { "ctrl": ctrl, "shift": shift, "code": code } }))["wrong"], "unknown");
    }
    assert_eq!(room.ask(json!({ "do": "alone", "keys": false })), true);
    assert_eq!(which(&mut room), mine, "another switch leaves them as they are");
    assert_eq!(room.ask(json!({ "do": "alone", "which": { "ctrl": true, "code": 112 } })), true);
    assert_eq!(room.ask(json!({ "do": "alone", "which": usual })), true);
    let settings = std::fs::read_to_string(room.folder.join("home").join("settings.json")).unwrap();
    assert!(!settings.contains("whichKeys"), "{settings}");
}

#[test]
fn a_form_hears_little_of_a_card_and_all_of_an_address() {
    let mut room = Room::new("forms");
    room.create();
    let card = json!({ "fields": { "Title": { "value": "Visa" }, "UserName": { "value": "Maria P." }, "Number": { "value": "4111 1111 1111 1111", "isSecret": true }, "CVV": { "value": "123", "isSecret": true }, "Expiry": { "value": "12/29" } }, "ours": { "kind": "card" } });
    let home = json!({ "fields": { "Title": { "value": "Home" }, "UserName": { "value": "Maria P." }, "Street": { "value": "Ermou 1" }, "Door": { "value": "1234", "isSecret": true } }, "ours": { "kind": "address" } });
    let ids = room.ask(json!({ "do": "add", "all": [card, home] }));
    let cards = room.ask(json!({ "do": "cards" }));
    assert_eq!((&cards[0]["id"], &cards[0]["last"], &cards[0]["kind"], &cards[0]["hasCode"]), (&ids[0], &json!("1111"), &json!("visa"), &json!(true)));
    assert!(!cards.to_string().contains("4111") && !cards.to_string().contains("123\""));
    let homes = room.ask(json!({ "do": "addresses" }));
    assert_eq!((&homes[0]["id"], &homes[0]["fields"]["Street"]), (&ids[1], &json!("Ermou 1")));
    assert_eq!(homes[0]["fields"]["Door"], Value::Null);
    assert_eq!(room.ask(json!({ "do": "count" })), json!({ "card": 1, "address": 1 }));
}
