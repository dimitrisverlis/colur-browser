//! What leaves the locked file for somebody else: a table that every browser and every program for passwords reads, a list for those that take more than a
//! table can hold, and a small locked file of its own with only a few things in it, for another person.

use crate::cards::digits_of;
use crate::passkey;
use crate::ssh::key::{fingerprint, public, written};
use crate::ssh::things::{key_of, FINGERPRINT, FOR_OTHERS, PUBLIC};
use crate::time;
use crate::vault::{field, lay, ours_of, put_before, set_ours, strings, Field, Id, Item, Kind, Ours, Vault, CODES, CVV, EXPIRY, MORE_SITES, NOTES, NUMBER, PASSWORD, SITE, TITLE, USER};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

/// In which form somebody wants it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Form {
    Table,
    List,
}

/// How many things are in it, and what could not come along.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Given {
    pub things: usize,
    /// Cards, notes and the like, of which a table knows nothing.
    pub others: usize,
    pub files: usize,
    pub passkeys: usize,
}

fn cell(words: &str) -> Zeroizing<String> {
    let is_plain = !words.contains(['"', ',', '\n', '\r', ';', '\t']) && words.trim() == words;
    Zeroizing::new(if is_plain { words.into() } else { format!("\"{}\"", words.replace('"', "\"\"")) })
}

/// The first five names are those that Chrome gives its own table, and every other browser knows them. What stands behind them others can use, and nobody
/// stumbles over it. One line for each site, because such a table has only one place for that.
pub fn table(vault: &Vault) -> (Zeroizing<String>, Given) {
    let mut all = Zeroizing::new(String::from("name,url,username,password,note,otpauth\r\n"));
    let mut given = Given::default();
    vault.each(|item, entry| {
        if item.is_gone {
            return;
        }
        given.files += files_of(&item);
        given.passkeys += usize::from(has_passkey(entry));
        let value = |name: &str| Zeroizing::new(field(entry, name).unwrap_or_default());
        let (user, password, note, codes) = (value(USER), value(PASSWORD), value(NOTES), value(CODES));
        if item.kind != Kind::Login || (password.is_empty() && codes.is_empty()) {
            given.others += 1;
            return;
        }
        given.things += 1;
        let sites = if item.sites.is_empty() { vec![String::new()] } else { item.sites };
        for site in &sites {
            let row = [item.title.as_str(), site, &user, &password, &note, &codes].map(cell);
            for (at, one) in row.iter().enumerate() {
                all.push_str(if at == 0 { "" } else { "," });
                all.push_str(one);
            }
            all.push_str("\r\n");
        }
    });
    (all, given)
}

fn files_of(item: &Item) -> usize {
    if item.kind == Kind::Ssh {
        0
    } else {
        item.files.iter().filter(|name| *name != FOR_OTHERS).count()
    }
}

fn has_passkey(entry: &crate::kdbx::Element) -> bool {
    strings(entry).any(|(name, value)| passkey::is_of_passkey(&name) && !value.text().is_empty())
}

/// A month and a year out of what somebody has written: 12/28, 12/2028, 2028-12, 1228.
fn expiry(words: &str) -> Option<(u32, u32)> {
    let numbers: Vec<&str> = words.split(|letter: char| !letter.is_ascii_digit()).filter(|part| !part.is_empty()).collect();
    let (month, year) = match numbers[..] {
        [one] if one.len() == 4 => one.split_at(2),
        [one] if one.len() == 6 => one.split_at(2),
        [year, month] if year.len() == 4 => (month, year),
        [month, year] => (month, year),
        _ => return None,
    };
    let (month, year) = (month.parse::<u32>().ok()?, year.parse::<u32>().ok()?);
    let year = if year < 100 { 2000 + year } else { year };
    ((1..=12).contains(&month) && (2000..2200).contains(&year)).then_some((month, year))
}

/// The names of a person in three parts, as the list wants them.
fn names(words: &str) -> (String, String, String) {
    let all: Vec<&str> = words.split_whitespace().collect();
    match all[..] {
        [] => Default::default(),
        [one] => (one.into(), String::new(), String::new()),
        [first, ref middle @ .., last] => (first.into(), middle.join(" "), last.into()),
    }
}

/// All of it as Bitwarden writes it when it is not locked. Most programs for passwords read that, and nothing else holds as much.
pub fn list(vault: &Vault) -> (Zeroizing<String>, Given) {
    let mut given = Given::default();
    let mut items = vec![];
    for item in vault.items().into_iter().filter(|item| !item.is_gone) {
        let Some(entry) = vault.entry(&item.id) else { continue };
        let Some(mut fields) = vault.fields(&item.id) else { continue };
        given.things += 1;
        given.files += files_of(&item);
        given.passkeys += usize::from(has_passkey(entry));
        fields.retain(|name, _| !passkey::is_of_passkey(name) && !name.starts_with(MORE_SITES) && ![TITLE, SITE].contains(&name.as_str()));
        let mut take = |name: &str| fields.remove(name).map(Field::into_words).filter(|words| !words.is_empty());
        let notes = take(NOTES);
        let mut one = json!({
            "id": number(&item.id), "organizationId": null, "folderId": null, "collectionIds": null, "reprompt": 0,
            "name": item.title, "notes": notes, "favorite": item.ours.is_star,
            "creationDate": time::to_words(item.created), "revisionDate": time::to_words(item.changed), "deletedDate": null,
        });
        let (kind, name, part) = match item.kind {
            Kind::Login => {
                let uris: Vec<Value> = item.sites.iter().map(|site| json!({ "match": null, "uri": site })).collect();
                (1, "login", json!({ "uris": uris, "username": take(USER), "password": take(PASSWORD), "totp": take(CODES) }))
            }
            Kind::Note => (2, "secureNote", json!({ "type": 0 })),
            Kind::Card => {
                let digits = digits_of(&take(NUMBER).map(Zeroizing::new).unwrap_or_default());
                let written = take(EXPIRY).unwrap_or_default();
                let until = expiry(&written);
                if until.is_none() && !written.is_empty() {
                    fields.insert(EXPIRY.into(), Field { value: written, is_secret: false });
                }
                let mut take = |name: &str| fields.remove(name).map(Field::into_words).filter(|words| !words.is_empty());
                let brand = crate::cards::kind_of(&digits).map(brand_of);
                (3, "card", json!({ "cardholderName": take(USER), "brand": brand, "number": *digits, "expMonth": until.map(|(month, _)| month.to_string()), "expYear": until.map(|(_, year)| year.to_string()), "code": take(CVV) }))
            }
            Kind::Address => {
                let (first, middle, last) = names(&take(USER).unwrap_or_default());
                let street = take("Street").unwrap_or_default();
                let mut lines = street.lines();
                let mut line = || lines.next().map(String::from);
                let (address1, address2) = (line(), line());
                let rest = lines.collect::<Vec<_>>().join(", ");
                (4, "identity", json!({
                    "title": null, "firstName": first, "middleName": middle, "lastName": last, "address1": address1, "address2": address2, "address3": rest,
                    "city": take("City"), "state": take("State"), "postalCode": take("PostalCode"), "country": take("Country"), "company": take("Organization"),
                    "email": take("Email"), "phone": take("Phone"), "ssn": null, "username": null, "passportNumber": null, "licenseNumber": null,
                }))
            }
            Kind::Ssh => match key_of(vault, &item) {
                Some(key) => {
                    [PASSWORD, PUBLIC, FINGERPRINT].iter().for_each(|name| drop(take(name)));
                    (5, "sshKey", json!({ "privateKey": *written(&key), "publicKey": public(&key), "keyFingerprint": fingerprint(&key) }))
                }
                // One that nobody can open here is still something to read.
                None => (2, "secureNote", json!({ "type": 0 })),
            },
        };
        one["type"] = kind.into();
        one[name] = part;
        one["fields"] = fields.iter().filter(|(_, field)| !field.value.is_empty()).map(|(name, field)| json!({ "name": name, "value": field.value, "type": u8::from(field.is_secret), "linkedId": null })).collect();
        one["passwordHistory"] = earlier(vault, &item);
        items.push(one);
    }
    let all = json!({ "encrypted": false, "folders": [], "items": items });
    (Zeroizing::new(serde_json::to_string_pretty(&all).expect("it is only words")), given)
}

/// Its older passwords, each only once.
fn earlier(vault: &Vault, item: &Item) -> Value {
    let now = vault.fields(&item.id).and_then(|mut fields| fields.remove(PASSWORD)).map(Field::into_words).unwrap_or_default();
    let mut known = vec![Zeroizing::new(now)];
    let mut all = vec![];
    for (when, mut fields) in vault.earlier(&item.id) {
        let password = Zeroizing::new(fields.remove(PASSWORD).map(Field::into_words).unwrap_or_default());
        if !password.is_empty() && !known.contains(&password) {
            all.push(json!({ "lastUsedDate": time::to_words(when), "password": *password }));
            known.push(password);
        }
    }
    if all.is_empty() {
        Value::Null
    } else {
        all.into()
    }
}

/// `0123…` with the lines between its parts that such numbers have elsewhere.
fn number(id: &str) -> String {
    [(0, 8), (8, 12), (12, 16), (16, 20), (20, 32)].iter().filter_map(|&(from, to)| id.get(from..to)).collect::<Vec<_>>().join("-")
}

fn brand_of(kind: &str) -> &'static str {
    match kind {
        "amex" => "Amex",
        "diners" => "Diners Club",
        "discover" => "Discover",
        "jcb" => "JCB",
        "mastercard" => "Mastercard",
        "unionpay" => "UnionPay",
        "visa" => "Visa",
        _ => "Other",
    }
}

/// Only these things, in a file of their own for somebody else. They get what is needed to use them now: no older passwords, no yes that somebody has
/// given to a program here, and no passkey, because a site knows only one person by that.
pub fn some(vault: &Vault, ids: &[Id], name: &str) -> (Vault, Given) {
    let mut new = Vault::new(name);
    let mut given = Given::default();
    for item in vault.items().into_iter().filter(|item| ids.contains(&item.id)) {
        let Some(entry) = vault.entry(&item.id) else { continue };
        given.things += 1;
        given.passkeys += usize::from(has_passkey(entry));
        let mut one = entry.clone();
        let is_starred = ours_of(&one).is_some();
        one.take(|part| part.name == "History" || part.name == "CustomData" || part.name == "String" && passkey::is_of_passkey(&part.words("Key")));
        if is_starred {
            set_ours(&mut one, &Ours { kind: item.kind, ..Default::default() });
        }
        for binary in one.elements_mut().filter(|part| part.name == "Binary") {
            let value = binary.child_mut("Value");
            if let Some(bytes) = value.attribute("Ref").and_then(|at| at.parse::<usize>().ok()).and_then(|at| vault.file.binaries.get(at)).map(|one| one.bytes.clone()) {
                let at = lay(&mut new.file.binaries, &bytes);
                value.set_attribute("Ref", &at.to_string());
            }
        }
        put_before(&["Group"], new.root_mut(), one);
    }
    (new, given)
}

/// How many things of each kind there are, before somebody takes them anywhere.
pub fn count(vault: &Vault) -> BTreeMap<String, usize> {
    let mut all = BTreeMap::new();
    for item in vault.items().into_iter().filter(|item| !item.is_gone) {
        let kind = serde_json::to_value(item.kind).ok().and_then(|kind| kind.as_str().map(String::from)).unwrap_or_default();
        *all.entry(kind).or_insert(0) += 1;
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::key::make;
    use crate::ssh::things::thing;
    use crate::vault::Change;

    fn change(kind: Kind, sites: &[&str], fields: &[(&str, &str)]) -> Change {
        let is_secret = |name: &str| [PASSWORD, CODES, NUMBER, CVV, "Secret"].contains(&name);
        Change {
            fields: fields.iter().map(|(name, value)| (name.to_string(), Field { value: value.to_string(), is_secret: is_secret(name) })).collect(),
            sites: Some(sites.iter().map(|site| site.to_string()).collect()),
            ours: Some(Ours { kind, programs: vec![json!({ "file": "steam.exe" })], ..Default::default() }),
            ..Default::default()
        }
    }

    fn full() -> (Vault, Vec<Id>) {
        let mut vault = Vault::new("a");
        let ids = vec![
            vault.add(&change(Kind::Login, &["https://shop.test", "https://shop.example"], &[(TITLE, "Shop, \"big\""), (USER, "μαρία"), (PASSWORD, "a,b\"c"), (NOTES, "one\ntwo"), (CODES, "JBSWY3DPEHPK3PXP"), ("Secret", "s3"), ("Branch", "Athens")])),
            vault.add(&change(Kind::Card, &[], &[(TITLE, "Visa"), (USER, "Maria P."), (NUMBER, "4111 1111 1111 1111"), (EXPIRY, "07/29"), (CVV, "123"), ("PIN", "9999")])),
            vault.add(&change(Kind::Address, &[], &[(TITLE, "Home"), (USER, "Maria Eleni Papadopoulou"), ("Street", "Ermou 1\n2nd floor"), ("City", "Athens"), ("PostalCode", "10563"), ("Country", "GR"), ("Phone", "+302100000000")])),
            vault.add(&change(Kind::Note, &[], &[(TITLE, "Alarm"), (NOTES, "1234")])),
        ];
        vault.take_in(&[thing(&make("maria"), "Server")]);
        vault.change(&ids[0], &Change { fields: [(PASSWORD.to_string(), Field { value: "newer".into(), is_secret: true })].into(), ..Default::default() });
        vault.attach(&ids[0], "codes.txt", b"1 2 3");
        let gone = vault.add(&change(Kind::Login, &["https://gone.test"], &[(PASSWORD, "gone-with-it")]));
        vault.remove(&gone, "Bin");
        (vault, ids)
    }

    #[test]
    fn a_table_has_a_line_for_each_site_and_only_passwords() {
        let (vault, _) = full();
        let (words, given) = table(&vault);
        let expected = "name,url,username,password,note,otpauth\r\n\
            \"Shop, \"\"big\"\"\",https://shop.test,μαρία,newer,\"one\ntwo\",JBSWY3DPEHPK3PXP\r\n\
            \"Shop, \"\"big\"\"\",https://shop.example,μαρία,newer,\"one\ntwo\",JBSWY3DPEHPK3PXP\r\n";
        assert_eq!(*words, expected);
        assert_eq!(given, Given { things: 1, others: 4, files: 1, passkeys: 0 });
    }

    #[test]
    fn the_list_holds_all_kinds() {
        let (vault, ids) = full();
        let (words, given) = list(&vault);
        assert_eq!(given, Given { things: 5, others: 0, files: 1, passkeys: 0 });
        let all: Value = serde_json::from_str(&words).unwrap();
        let of = |name: &str| all["items"].as_array().unwrap().iter().find(|one| one["name"] == name).unwrap().clone();
        let shop = of("Shop, \"big\"");
        assert_eq!((shop["type"].as_u64(), shop["login"]["password"].as_str(), shop["login"]["uris"][1]["uri"].as_str()), (Some(1), Some("newer"), Some("https://shop.example")));
        assert_eq!(shop["passwordHistory"][0]["password"], "a,b\"c");
        assert_eq!(shop["id"].as_str().unwrap().replace('-', ""), ids[0]);
        assert_eq!(shop["fields"], json!([{ "name": "Branch", "value": "Athens", "type": 0, "linkedId": null }, { "name": "Secret", "value": "s3", "type": 1, "linkedId": null }]));
        assert_eq!(of("Visa")["card"], json!({ "cardholderName": "Maria P.", "brand": "Visa", "number": "4111111111111111", "expMonth": "7", "expYear": "2029", "code": "123" }));
        assert_eq!(of("Visa")["fields"][0]["name"], "PIN");
        let home = &of("Home")["identity"];
        assert_eq!([&home["firstName"], &home["middleName"], &home["lastName"], &home["address2"], &home["country"]], ["Maria", "Eleni", "Papadopoulou", "2nd floor", "GR"]);
        assert_eq!(of("Alarm")["notes"], "1234");
        let key = &of("Server")["sshKey"];
        assert!(key["privateKey"].as_str().unwrap().contains("BEGIN OPENSSH") && key["keyFingerprint"].as_str().unwrap().starts_with("SHA256:"));
        assert!(!words.contains("gone-with-it") && !words.contains("steam.exe"));
        assert!(shop["creationDate"].as_str().unwrap().ends_with('Z'));
    }

    #[test]
    fn whoever_gets_some_of_it_gets_nothing_about_the_past() {
        let (mut vault, ids) = full();
        vault.change(&ids[0], &Change { fields: [("KPEX_PASSKEY_PRIVATE_KEY_PEM".to_string(), Field { value: "key".into(), is_secret: true })].into(), ..Default::default() });
        let (new, given) = some(&vault, &ids[..2], "For Nikos");
        assert_eq!((given.things, given.passkeys), (2, 1));
        let items = new.items();
        assert_eq!(items.iter().map(|item| item.kind).collect::<Vec<_>>(), [Kind::Login, Kind::Card]);
        assert!(items.iter().all(|item| item.ours.programs.is_empty()));
        let fields = new.fields(&ids[0]).unwrap();
        assert_eq!(fields[PASSWORD].value, "newer");
        assert!(!fields.contains_key("KPEX_PASSKEY_PRIVATE_KEY_PEM") && new.earlier(&ids[0]).is_empty());
        assert_eq!(*new.attachment(&ids[0], "codes.txt").unwrap(), *b"1 2 3");
        assert_eq!(count(&new), [("card".to_string(), 1), ("login".to_string(), 1)].into());
    }

    #[test]
    fn a_month_and_a_year_are_read_in_every_way() {
        for (words, found) in [("07/29", Some((7, 2029))), ("07/2029", Some((7, 2029))), ("2029-07", Some((7, 2029))), ("0729", Some((7, 2029))), ("7 / 29", Some((7, 2029))), ("072029", Some((7, 2029))), ("13/29", None), ("soon", None), ("", None)] {
            assert_eq!(expiry(words), found, "{words}");
        }
    }
}
