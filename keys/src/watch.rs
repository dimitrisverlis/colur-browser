//! Which passwords want a look: the same one in several places, and those that somebody would guess. No password leaves the program for that.

use crate::programs::plainly;
use crate::vault::{field, ours_of, Change, Id, Kind, Ours, Vault, PASSWORD};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;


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

/// Whoever has one that is as long as this did not think of it by themselves. To look at every letter of it would take long.
const LONG: usize = 128;

/// Whether a program that tries passwords would have it after a short time.
pub fn is_weak(password: &str, user: &str, sites: &[String], title: &str) -> bool {
    if password.chars().nth(LONG).is_some() {
        return false;
    }
    // Only the beginning of each: a file from somebody else can bring a name of millions of letters along.
    let short = |words: &'_ str| words.char_indices().nth(200).map_or(words.len(), |(at, _)| at);
    let known: Vec<String> = [user, title]
        .into_iter()
        .chain(sites.iter().take(20).map(String::as_str))
        .map(|words| &words[..short(words)])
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

/// What stands in the place of a password for `Ours::quiet`. Another one for each thing, so that nobody can see from it who has the same.
fn mark(id: &str, password: &str) -> String {
    Sha256::digest([id.as_bytes(), b" ", password.as_bytes()].concat())[..12].iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Nobody hears any more that this one wants a look, until it is another one.
pub fn keep_quiet(vault: &mut Vault, id: &str) -> bool {
    let Some(password) = vault.fields(id).and_then(|mut fields| fields.remove(PASSWORD)) else { return false };
    let Some(ours) = vault.ours(id) else { return false };
    vault.change(id, &Change { ours: Some(Ours { quiet: Some(mark(id, &password.value)), ..ours }), ..Default::default() })
}

/// Everything that wants a look, and all about which somebody does not want to hear.
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
pub struct Look {
    /// Those with the same password stand together, each group with two or more.
    pub same: Vec<Vec<Id>>,
    pub weak: Vec<Id>,
    pub quiet: Vec<Id>,
}

/// Only what somebody signs in with. The number of a card and its PIN are given by a bank.
pub fn look_over(vault: &Vault) -> Look {
    let mut look = Look::default();
    let mut by: HashMap<[u8; 32], Vec<Id>> = HashMap::new();
    vault.each(|item, entry| {
        let Some(password) = field(entry, PASSWORD).map(zeroize::Zeroizing::new).filter(|_| item.kind == Kind::Login && !item.is_gone) else { return };
        by.entry(Sha256::digest(password.as_bytes()).into()).or_default().push(item.id.clone());
        if ours_of(entry).and_then(|ours| ours.quiet).is_some_and(|quiet| quiet == mark(&item.id, &password)) {
            look.quiet.push(item.id);
        } else if is_weak(&password, &item.user, &item.sites, &item.title) {
            look.weak.push(item.id);
        }
    });
    look.same = by.into_values().filter(|group| group.len() > 1).collect();
    look.same.sort();
    look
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
        let mut both = vec![one.clone(), two.clone()];
        let look = look_over(&vault);
        both.sort();
        assert_eq!((look.same.iter().map(|group| { let mut group = group.clone(); group.sort(); group }).collect::<Vec<_>>(), look.weak, look.quiet), (vec![both], vec![], vec![]));
        // Until it is another password. The browser hears nothing of how that is written down, and takes nothing away with a change of its own.
        assert!(keep_quiet(&mut vault, &one));
        let item = vault.items().into_iter().find(|item| item.id == one).unwrap();
        assert_eq!(item.ours.quiet, None);
        vault.change(&one, &Change { ours: Some(Ours { programs: vec![serde_json::json!({})], ..item.ours }), ..Default::default() });
        assert_eq!((look_over(&vault).quiet, look_over(&vault).same.len()), (vec![one.clone()], 1));
        vault.change(&one, &Change { fields: [(PASSWORD.into(), Field { value: "123456".into(), is_secret: true })].into(), ..Default::default() });
        assert_eq!(look_over(&vault), Look { same: vec![], weak: vec![one], quiet: vec![] });
    }

    #[test]
    fn a_file_that_was_made_for_it_does_not_keep_us_busy() {
        let mut vault = Vault::new("a");
        let field = |value: String| Field { value, is_secret: false };
        let same = "the same everywhere".to_string();
        for at in 0..3000 {
            vault.add(&Change { fields: [(TITLE.into(), field(format!("{at}"))), (PASSWORD.into(), field(same.clone()))].into(), ..Default::default() });
        }
        vault.add(&Change { fields: [(PASSWORD.into(), field("a1".repeat(1_000_000)))].into(), ..Default::default() });
        let begin = std::time::Instant::now();
        let look = look_over(&vault);
        assert_eq!((look.same.len(), look.same[0].len(), look.weak.len()), (1, 3000, 0));
        assert!(begin.elapsed() < std::time::Duration::from_secs(1), "{:?}", begin.elapsed());
    }
}
