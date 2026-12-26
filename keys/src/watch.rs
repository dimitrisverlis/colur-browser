//! Which passwords want a look: the same one in several places, and those that somebody would guess. No password leaves the program for that.

use crate::programs::plainly;
use crate::vault::{Change, Id, Kind, Ours, Vault, PASSWORD};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Watched {
    pub id: Id,
    /// The others with the same password.
    pub same: Vec<Id>,
    pub is_weak: bool,
}

/// What everybody tries first, and what stands on every keyboard. Greek words too, as people type them with Latin letters.
const FIRST: [&str; 46] = [
    "password", "passwort", "passw0rd", "letmein", "welcome", "admin", "login", "master", "secret", "monkey", "dragon", "football", "baseball", "iloveyou",
    "sunshine", "princess", "shadow", "superman", "batman", "trustno1", "qwerty", "qwertz", "azerty", "asdfgh", "zxcvbn", "1q2w3e", "q1w2e3", "qazwsx",
    "abc123", "abcdef", "changeme", "default", "guest", "root", "test", "kodikos", "kwdikos", "sagapo", "agapi", "panathinaikos", "olympiakos", "paok",
    "ellada", "hellas", "athina", "kalimera",
];

/// How many letters would have to be guessed, when everything that is easy to guess counts as one.
fn letters_to_guess(password: &str, known: &[String]) -> usize {
    let mut rest: Vec<char> = plainly(password).chars().collect();
    let mut count = 0;
    let words: Vec<Vec<char>> =
        FIRST.iter().map(|word| word.to_string()).chain(known.iter().cloned()).map(|word| word.chars().collect()).filter(|word: &Vec<char>| word.len() > 2).collect();
    while let Some(&first) = rest.first() {
        let word = words.iter().filter(|word| rest.starts_with(word)).map(Vec::len).max().unwrap_or(0);
        // One after the other, as in 1234 or dcba, or the same again and again.
        let run = [0, 1, -1]
            .into_iter()
            .map(|step| 1 + rest.windows(2).take_while(|two| two[1] as i64 - two[0] as i64 == step).count())
            .max()
            .unwrap_or(1);
        let is_year = rest.len() >= 4 && rest[..4].iter().all(char::is_ascii_digit) && matches!(first, '1' | '2') && matches!((rest[0], rest[1]), ('1', '9') | ('2', '0'));
        let taken = word.max(if run > 2 { run } else { 0 }).max(if is_year { 4 } else { 0 }).max(1);
        // A word that everybody knows is worth about as much as two letters.
        count += if taken > 1 { 2 } else { 1 };
        rest.drain(..taken);
    }
    count
}

/// Whether a program that tries passwords would have it after a short time.
pub fn is_weak(password: &str, user: &str, sites: &[String], title: &str) -> bool {
    let known: Vec<String> = [user, title]
        .into_iter()
        .chain(sites.iter().map(String::as_str))
        .flat_map(|words| plainly(words).split(|letter: char| !letter.is_alphanumeric()).map(String::from).collect::<Vec<_>>())
        .filter(|word| word.chars().count() > 2)
        .collect();
    let has = |kind: fn(&char) -> bool| password.chars().any(|letter| kind(&letter));
    let kinds = usize::from(has(|letter| letter.is_lowercase()))
        + usize::from(has(|letter| letter.is_uppercase()))
        + usize::from(has(|letter| letter.is_numeric()))
        + usize::from(has(|letter| !letter.is_alphanumeric()));
    // The more kinds of letters there are, the fewer are needed.
    let needed = match kinds {
        0 | 1 => 13,
        2 => 11,
        _ => 9,
    };
    letters_to_guess(password, &known) < needed
}

/// What stands in the place of a password for `Ours::quiet`.
fn mark(password: &str) -> String {
    Sha256::digest(password.as_bytes())[..6].iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Nobody hears any more that this one wants a look, until it is another one.
pub fn keep_quiet(vault: &mut Vault, id: &str) -> bool {
    let Some(password) = vault.fields(id).and_then(|mut fields| fields.remove(PASSWORD)) else { return false };
    let Some(ours) = vault.items().into_iter().find(|item| item.id == id).map(|item| item.ours) else { return false };
    vault.change(id, &Change { ours: Some(Ours { quiet: Some(mark(&password.value)), ..ours }), ..Default::default() })
}

/// Everything that wants a look, and all about which somebody does not want to hear.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Look {
    pub watched: Vec<Watched>,
    pub quiet: Vec<Id>,
}

/// Only what somebody signs in with. The number of a card and its PIN are given by a bank.
pub fn look_over(vault: &Vault) -> Look {
    let all: Vec<_> = vault
        .items()
        .into_iter()
        .filter(|item| item.kind == Kind::Login && !item.is_gone)
        .filter_map(|item| {
            let password = vault.fields(&item.id)?.remove(PASSWORD).map(|field| zeroize::Zeroizing::new(field.value)).filter(|password| !password.is_empty())?;
            let sum: [u8; 32] = Sha256::digest(password.as_bytes()).into();
            let is_quiet = item.ours.quiet.as_ref() == Some(&mark(&password));
            Some((is_weak(&password, &item.user, &item.sites, &item.title), sum, item.id, is_quiet))
        })
        .collect();
    let mut by: HashMap<[u8; 32], Vec<&Id>> = HashMap::new();
    all.iter().for_each(|(_, sum, id, _)| by.entry(*sum).or_default().push(id));
    let watched = all
        .iter()
        .filter(|(.., is_quiet)| !is_quiet)
        .map(|(is_weak, sum, id, _)| Watched { id: id.clone(), same: by[sum].iter().filter(|other| **other != id).map(|other| (*other).clone()).collect(), is_weak: *is_weak })
        .filter(|one| one.is_weak || !one.same.is_empty())
        .collect();
    Look { watched, quiet: all.iter().filter(|(.., is_quiet)| *is_quiet).map(|(_, _, id, _)| id.clone()).collect() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::make::{password, Wish};
    use crate::vault::{Field, TITLE, USER};

    #[test]
    fn what_anybody_would_guess_is_weak() {
        let weak = |password: &str| is_weak(password, "maria.p", &["https://www.shop.gr/in".into()], "Το μαγαζί");
        for one in ["", "123456", "password", "Password1!", "qwerty123", "maria1954", "Maria2024!", "shop2024", "aaaaaaaaaaaa", "abcdefghijkl", "kodikos1", "Olympiakos7!", "12345678901234", "καλημέρα", "ΜΑΡΊΑ123"] {
            assert!(weak(one), "{one}");
        }
        for one in ["pears on a warm roof", "x7Kp!m2Qz9", "correct horse battery staple", "τετραγωνο τυροπιτα μηνυμα", "9f3kd82mslq0"] {
            assert!(!weak(one), "{one}");
        }
        for _ in 0..200 {
            assert!(!weak(&password(&Wish::default())), "one that we have made ourselves");
        }
    }

    #[test]
    fn the_same_one_twice_is_found() {
        let mut vault = Vault::new("a");
        let mut add = |title: &str, password: &str, kind: Kind| {
            let field = |value: &str| Field { value: value.into(), is_secret: false };
            vault.add(&Change { fields: [(TITLE.into(), field(title)), (USER.into(), field("m")), (PASSWORD.into(), field(password))].into(), ours: Some(Ours { kind, ..Default::default() }), ..Default::default() })
        };
        let one = add("One", "pears on a warm roof", Kind::Login);
        let two = add("Two", "pears on a warm roof", Kind::Login);
        add("Three", "x7Kp!m2Qz9", Kind::Login);
        add("Card", "1234", Kind::Card);
        let gone = add("Gone", "pears on a warm roof", Kind::Login);
        vault.remove(&gone, "Bin");
        let Look { watched, quiet } = look_over(&vault);
        assert!(quiet.is_empty());
        let both = [&one, &two].map(String::clone);
        assert_eq!(watched, [Watched { id: one.clone(), same: vec![two.clone()], is_weak: false }, Watched { id: two, same: vec![one], is_weak: false }]);
        // Until it is another password.
        assert!(keep_quiet(&mut vault, &both[0]));
        let Look { watched, quiet } = look_over(&vault);
        assert_eq!((watched.len(), &watched[0].id, &quiet), (1, &both[1], &vec![both[0].clone()]));
        vault.change(&both[0], &Change { fields: [(PASSWORD.into(), Field { value: "123456".into(), is_secret: true })].into(), ..Default::default() });
        assert_eq!(look_over(&vault).watched, [Watched { id: both[0].clone(), same: vec![], is_weak: true }]);
    }
}
