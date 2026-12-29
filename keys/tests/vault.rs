//! What somebody keeps: adding, changing, deleting and bringing back, and that nothing of another program is lost on the way.

use keys::kdbx::{Composite, Element, Kdf};
use keys::vault::{Change, Coming, Field, Kind, Ours, Vault, CODES, NOTES, PASSWORD, SITE, TITLE, USER};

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
        quiet: Some("abc".into()),
        ..Default::default()
    };
    vault.change(&id, &Change { ours: Some(ours.clone()), ..Change::default() });
    let item = again(&vault).items().remove(0);
    // Nobody outside hears that somebody does not want to hear of it any more.
    assert_eq!((item.kind, item.ours), (Kind::Card, Ours { quiet: None, ..ours }));
}

#[test]
fn a_star_on_something_from_another_program_does_not_change_what_it_is() {
    let mut vault = Vault::new("Passwords");
    let all = [&[(TITLE, "Key"), (USER, "maria")][..], &[(TITLE, "Card"), ("Number", "4111"), ("Expiry", "07/29")], &[(TITLE, "Note"), (NOTES, "words")]];
    let ids = all.map(|fields| vault.add(&change(fields)));
    vault.attach(&ids[0], "KeeAgent.settings", b"<EntrySettings/>");
    // As if another program had written them: nothing of ours stands there.
    vault.file.tree.walk(&mut |one| drop(one.take(|inside| inside.name == "CustomData")));
    let kinds = |vault: &Vault| ids.clone().map(|id| vault.items().into_iter().find(|item| item.id == id).unwrap()).map(|item| (item.kind, item.ours.is_star));
    assert_eq!(kinds(&vault), [Kind::Ssh, Kind::Card, Kind::Note].map(|kind| (kind, false)));
    for item in vault.items() {
        vault.change(&item.id, &Change { ours: Some(Ours { is_star: true, ..item.ours.clone() }), ..Change::default() });
    }
    assert_eq!(kinds(&vault), [Kind::Ssh, Kind::Card, Kind::Note].map(|kind| (kind, true)));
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

/// One from another program, with a site.
fn coming(fields: &[(&str, &str)], sites: &[&str]) -> Coming {
    Coming { change: Change { sites: Some(sites.iter().map(|site| site.to_string()).collect()), ..change(fields) }, ..Default::default() }
}

#[test]
fn what_is_here_already_only_gets_what_it_did_not_have() {
    let (mut vault, id) = sample();
    let maria = [(TITLE, "Another name"), (USER, "maria"), (PASSWORD, "one")];
    let come = |vault: &mut Vault, one: Coming| {
        let came = vault.take_in(&[one]);
        (came.added.len(), came.more, came.same)
    };
    assert_eq!(come(&mut vault, coming(&maria, &["http://www.shop.gr/in?a=b"])), (0, 0, 1), "the same site, written otherwise");
    assert_eq!(come(&mut vault, coming(&maria, &["my.shop.test"])), (0, 1, 0), "a part of the same site");
    assert_eq!(vault.items()[0].sites.last().unwrap(), "my.shop.test");
    assert_eq!(vault.items()[0].title, "Shop", "somebody has given it this name");
    let with_code = [&maria[..], &[(CODES, "JBSWY3DPEHPK3PXP"), (NOTES, "one\ntwo")]].concat();
    assert_eq!(come(&mut vault, coming(&with_code, &["shop.eu"])), (0, 1, 0));
    assert_eq!(come(&mut vault, coming(&with_code, &["shop.eu"])), (0, 0, 1));
    let fields = vault.fields(&id).unwrap();
    assert_eq!((fields[CODES].value.as_str(), fields[NOTES].value.as_str()), ("JBSWY3DPEHPK3PXP", "one\ntwo"));
    // Each of these is something else.
    for (fields, site) in [
        (vec![(TITLE, "Shop"), (USER, "maria"), (PASSWORD, "two")], "shop.test"),
        (vec![(TITLE, "Shop"), (USER, "nikos"), (PASSWORD, "one")], "shop.test"),
        (vec![(TITLE, "Shop"), (USER, "maria"), (PASSWORD, "one")], "myshop.test"),
        (vec![(TITLE, "Shop"), (USER, "maria"), (PASSWORD, "one"), (CODES, "AAAAAAAAAAAAAAAA")], "shop.test"),
    ] {
        assert_eq!(come(&mut vault, coming(&fields, &[site])), (1, 0, 0), "{fields:?} {site}");
    }
    // Without a site it is known by its name, and only when one side has none.
    assert_eq!(come(&mut vault, coming(&[(TITLE, "Steam"), (USER, "maria"), (PASSWORD, "three")], &[])), (1, 0, 0));
    assert_eq!(come(&mut vault, coming(&[(TITLE, "steam"), (USER, "maria"), (PASSWORD, "three")], &["store.steampowered.com"])), (0, 1, 0));
    assert_eq!(come(&mut vault, coming(&[(TITLE, "Epic"), (USER, "maria"), (PASSWORD, "three")], &[])), (1, 0, 0));
    again(&vault);
    // One in the bin does not count.
    let (mut vault, id) = sample();
    assert!(vault.remove(&id, "Bin"));
    assert_eq!(come(&mut vault, coming(&maria, &["shop.test"])), (1, 0, 0));
}

#[test]
fn cards_and_notes_are_known_too() {
    let mut vault = Vault::new("a");
    let of =
        |kind, fields: &[(&str, &str)]| Coming { change: Change { ours: Some(Ours { kind, ..Default::default() }), ..change(fields) }, ..Default::default() };
    let all = [
        of(Kind::Card, &[(TITLE, "Card"), ("Number", "4111 1111 1111 1111")]),
        of(Kind::Card, &[(TITLE, "The card"), ("Number", "4111111111111111"), ("CVV", "123")]),
        of(Kind::Card, &[(TITLE, "Card"), ("Number", "5555 5555 5555 4444")]),
        of(Kind::Note, &[(TITLE, "Wi-Fi"), (NOTES, "first")]),
        of(Kind::Note, &[(TITLE, "Wi-Fi"), (NOTES, "second")]),
        of(Kind::Note, &[(TITLE, "Wi-Fi"), (NOTES, "first")]),
    ];
    let came = vault.take_in(&all);
    assert_eq!((came.added.len(), came.more, came.same), (4, 0, 1));
    let items = vault.items();
    assert_eq!(items.iter().map(|item| item.title.as_str()).collect::<Vec<_>>(), ["Card", "Card", "Wi-Fi", "Wi-Fi"]);
    assert_eq!(vault.fields(&items[0].id).unwrap()["CVV"].value, "123");
}

#[test]
fn what_the_browser_had_saved_makes_room_for_the_one_from_keepass() {
    let (mut vault, plain) = sample();
    let kept = vault
        .add(&Change { sites: Some(vec!["https://bank.test".into()]), ..change(&[(TITLE, "bank.test"), (USER, "maria"), (PASSWORD, "b"), (NOTES, "mine")]) });
    vault.change(
        &plain,
        &Change { tags: Some(vec![]), ours: Some(Ours { login: Some(serde_json::json!({ "form": "x" })), ..Default::default() }), ..Default::default() },
    );
    // Its own history counts as something that only it has.
    vault.file.tree.walk(&mut |one| drop(one.take(|inside| inside.name == "History")));
    let before = vault.items().into_iter().map(|item| item.id).collect();
    let shop = vault.add(&Change { sites: Some(vec!["shop.test".into()]), ..change(&[(TITLE, "Theirs"), (USER, "maria"), (PASSWORD, "one")]) });
    let bank = vault.add(&Change { sites: Some(vec!["bank.test".into()]), ..change(&[(TITLE, "Theirs"), (USER, "maria"), (PASSWORD, "b")]) });
    assert_eq!(vault.fold(&before), 1);
    let items = vault.items();
    assert_eq!(items.iter().map(|item| item.id.clone()).collect::<Vec<_>>(), [kept, shop, bank]);
    assert_eq!(items[1].ours.login.as_ref().unwrap()["form"], "x");
    assert_eq!(items[1].sites, ["shop.test", "https://shop.gr", "https://shop.eu"]);
}

/// The clocks of two devices are never quite the same.
#[test]
fn what_is_deleted_stays_away_also_when_the_other_clock_is_ahead() {
    let secret = |value: &str| Change { fields: [(PASSWORD.to_string(), Field { value: value.into(), is_secret: true })].into(), ..Change::default() };
    keys::time::stop_at(Some(1_800_000_120));
    let mut phone = Vault::new("Passwords");
    let (one, other) = (phone.add(&secret("one")), phone.add(&secret("other")));
    phone.remove(&other, "Bin");
    keys::time::stop_at(Some(1_800_000_000));
    let mut here = again(&phone);
    assert!(here.erase(&one) && here.bring_back(&other));
    keys::merge::merge(&mut here.file, &phone.file);
    assert_eq!(here.items().iter().map(|item| (&item.id, item.is_gone)).collect::<Vec<_>>(), [(&other, false)]);
    keys::merge::merge(&mut phone.file, &here.file);
    assert_eq!(phone.items().iter().map(|item| (&item.id, item.is_gone)).collect::<Vec<_>>(), [(&other, false)]);
    keys::time::stop_at(None);
}
