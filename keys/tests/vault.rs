//! What somebody keeps: adding, changing, deleting and bringing back, and that nothing of another program is lost on the way.

use keys::kdbx::{Composite, Element, Kdf};
use keys::vault::{Change, Field, Kind, Ours, Vault, CODES, NOTES, PASSWORD, SITE, TITLE, USER};

fn change(fields: &[(&str, &str)]) -> Change {
    Change {
        fields: fields
            .iter()
            .map(|(name, value)| (name.to_string(), Field { value: value.to_string(), is_secret: ![TITLE, USER, SITE, NOTES].contains(name) }))
            .collect(),
        ..Change::default()
    }
}

fn sample() -> (Vault, String) {
    let mut vault = Vault::new("Κωδικοί");
    vault.file.kdf = Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] };
    let id = vault.add(&Change {
        sites: Some(vec!["https://shop.test".into(), "https://shop.gr".into(), "https://shop.eu".into()]),
        tags: Some(vec!["σπίτι".into()]),
        ..change(&[(TITLE, "Shop"), (USER, "maria"), (PASSWORD, "one")])
    });
    (vault, id)
}

/// Through a file and back.
fn again(vault: &Vault) -> Vault {
    let key = Composite::from_password("a");
    let back = Vault::open(&vault.file.write(&key).unwrap(), &key).unwrap();
    assert!(back.file.tree == vault.file.tree);
    back
}

#[test]
fn something_new_stands_there_with_all_that_was_said() {
    let (vault, id) = sample();
    let all = again(&vault).items();
    assert_eq!(all.len(), 1);
    let one = &all[0];
    assert_eq!((one.id.as_str(), one.title.as_str(), one.user.as_str(), one.kind), (id.as_str(), "Shop", "maria", Kind::Login));
    assert_eq!(
        (one.sites.join(" "), one.tags.join(" "), one.has.join(" ")),
        ("https://shop.test https://shop.gr https://shop.eu".into(), "σπίτι".into(), "Password".into())
    );
    assert!(one.changed > 1_700_000_000 && one.changed == one.created && !one.is_gone);
}

#[test]
fn how_it_was_before_stays_and_only_so_often() {
    let (mut vault, id) = sample();
    for number in 0..15 {
        assert!(vault.change(&id, &change(&[(PASSWORD, &format!("number {number}"))])));
    }
    // The same once more is no change.
    assert!(vault.change(&id, &change(&[(PASSWORD, "number 14")])));
    let vault = again(&vault);
    assert_eq!(vault.fields(&id).unwrap()[PASSWORD], Field { value: "number 14".into(), is_secret: true });
    let earlier = vault.earlier(&id);
    let words: Vec<_> = earlier.iter().map(|(_, fields)| fields[PASSWORD].value.as_str()).collect();
    assert_eq!(words, ["number 13", "number 12", "number 11", "number 10", "number 9", "number 8", "number 7", "number 6", "number 5", "number 4"]);
    assert!(earlier.windows(2).all(|two| two[0].0 > two[1].0), "each has a time of its own");
}

#[test]
fn what_is_left_empty_goes_and_what_is_not_named_stays() {
    let (mut vault, id) = sample();
    vault.change(&id, &change(&[("Card number", "4111"), (CODES, "otpauth://totp/a?secret=AAAA")]));
    assert_eq!(vault.items()[0].has, ["Password", "Card number", "otp"]);
    vault.change(&id, &Change { sites: Some(vec!["https://other.test".into()]), ..change(&[("Card number", ""), (USER, "")]) });
    let fields = vault.fields(&id).unwrap();
    assert!(!fields.contains_key("Card number") && !fields.contains_key("KP2A_URL"));
    assert_eq!((fields[USER].value.as_str(), fields[TITLE].value.as_str(), vault.items()[0].sites.join(" ")), ("", "Shop", "https://other.test".into()));
}

#[test]
fn deleted_things_come_back_until_they_are_erased() {
    let (mut vault, id) = sample();
    let other = vault.add(&change(&[(TITLE, "Other")]));
    assert!(vault.remove(&id, "Κάδος") && vault.remove(&other, "Κάδος"));
    let mut vault = again(&vault);
    assert!(vault.items().iter().all(|one| one.is_gone && one.folder == ["Κάδος"]));
    assert!(vault.bring_back(&id));
    assert_eq!(vault.items().iter().filter(|one| !one.is_gone).map(|one| one.title.as_str()).collect::<Vec<_>>(), ["Shop"]);
    assert!(vault.erase(&other) && !vault.erase(&other) && !vault.remove("ff", "Κάδος") && !vault.bring_back("ff") && !vault.change("ff", &Change::default()));
    let vault = again(&vault);
    assert_eq!(vault.items().len(), 1);
    assert_eq!(vault.file.tree.child("Root").unwrap().child("DeletedObjects").unwrap().elements().count(), 1);
}

#[test]
fn files_come_along_and_go_when_nothing_needs_them() {
    let (mut vault, id) = sample();
    assert!(vault.attach(&id, "id_ed25519", b"first") && vault.attach(&id, "id_ed25519", b"second") && vault.attach(&id, "note.txt", b"third"));
    vault.tidy();
    let mut vault = again(&vault);
    assert_eq!(vault.file.binaries.len(), 3, "the first one still stands in the history");
    assert_eq!(
        (vault.attachment(&id, "id_ed25519").unwrap().as_slice(), vault.attachment(&id, "note.txt").unwrap().as_slice()),
        (&b"second"[..], &b"third"[..])
    );
    vault.file.tree.child_mut("Meta").set("HistoryMaxItems", "0");
    assert!(vault.detach(&id, "id_ed25519") && !vault.detach(&id, "id_ed25519"));
    vault.tidy();
    let vault = again(&vault);
    assert_eq!(
        (vault.file.binaries.len(), vault.items()[0].files.join(" "), vault.attachment(&id, "note.txt").unwrap().as_slice()),
        (1, "note.txt".into(), &b"third"[..])
    );
}

#[test]
fn what_only_we_know_of_it_comes_back_too() {
    let (mut vault, id) = sample();
    let ours = Ours {
        kind: Kind::Card,
        login: Some(serde_json::json!({ "guid": "{1}", "timesUsed": 3 })),
        programs: vec![serde_json::json!({ "path": "C:\\Games\\steam.exe" })],
    };
    vault.change(&id, &Change { ours: Some(ours.clone()), ..Change::default() });
    let item = again(&vault).items().remove(0);
    assert_eq!((item.kind, item.ours), (Kind::Card, ours));
}

#[test]
fn whatever_another_program_has_put_there_stays() {
    let (mut vault, id) = sample();
    let mut strange = Element::with("Strange", "stays");
    strange.set_attribute("Like", "this");
    let find = |vault: &mut Vault| {
        let mut found = 0;
        vault.file.tree.walk(&mut |one| found += usize::from(one.name == "Strange" && one.attribute("Like") == Some("this")));
        found
    };
    vault.file.tree.walk(&mut |one| {
        if ["Entry", "Group", "Meta", "Times", "Root"].contains(&one.name.as_str()) {
            one.push(strange.clone());
        }
    });
    let before = find(&mut vault);
    vault.change(&id, &change(&[(PASSWORD, "two")]));
    vault.remove(&id, "Bin");
    vault.bring_back(&id);
    let mut vault = again(&vault);
    // The entry stands in its own history now as well, with its times.
    assert_eq!(find(&mut vault), before + 2);
}
