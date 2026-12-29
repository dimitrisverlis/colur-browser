//! What a page may see of a card before somebody has chosen it: whose it is, how long it counts, what kind it is and its last four digits.

use crate::vault::{field, Id, Kind, Vault, CVV, EXPIRY, NUMBER, USER};
use serde::Serialize;
use zeroize::Zeroizing;

/// Which numbers belong to whom: the kind, by the names that pages use for them, the first digits from and to, and how long such a number is. Of two that fit
/// the one with more digits counts, because Cartes Bancaires has a few out of the range of Visa.
const KINDS: [(&str, u32, u32, usize, usize); 18] = [
    ("amex", 34, 34, 15, 15),
    ("amex", 37, 37, 15, 15),
    ("cartebancaire", 4035, 4035, 16, 16),
    ("cartebancaire", 4360, 4360, 16, 16),
    ("diners", 300, 305, 14, 19),
    ("diners", 3095, 3095, 14, 19),
    ("diners", 36, 36, 14, 19),
    ("diners", 38, 39, 14, 19),
    ("discover", 6011, 6011, 16, 19),
    ("discover", 644, 649, 16, 19),
    ("discover", 65, 65, 16, 19),
    ("jcb", 3528, 3589, 16, 19),
    ("mastercard", 2221, 2720, 16, 16),
    ("mastercard", 51, 55, 16, 16),
    ("mir", 2200, 2204, 16, 19),
    ("unionpay", 62, 62, 16, 19),
    ("unionpay", 81, 81, 16, 19),
    ("visa", 4, 4, 13, 19),
];

/// Of its digits alone, without the spaces between them.
pub fn kind_of(digits: &str) -> Option<&'static str> {
    let length_of = |number: u32| number.to_string().len();
    let fits = |&&(_, from, to, least, most): &&(&str, u32, u32, usize, usize)| {
        (least..=most).contains(&digits.len()) && digits.get(..length_of(from)).and_then(|first| first.parse::<u32>().ok()).is_some_and(|first| (from..=to).contains(&first))
    };
    KINDS.iter().filter(fits).max_by_key(|(_, from, ..)| length_of(*from)).map(|(kind, ..)| *kind)
}

/// Only the digits of a number that somebody has written in any way.
pub fn digits_of(words: &str) -> Zeroizing<String> {
    Zeroizing::new(words.chars().filter(char::is_ascii_digit).collect())
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub id: Id,
    pub title: String,
    pub user: String,
    pub expiry: String,
    pub kind: Option<&'static str>,
    /// The last four digits, and how many there are.
    pub last: String,
    pub length: usize,
    /// Whether it has the three or four digits that stand on its back.
    pub has_code: bool,
    pub changed: i64,
}

/// All that can be used for paying. One without a number is none.
pub fn cards(vault: &Vault) -> Vec<Card> {
    let mut all = vec![];
    vault.each(|item, entry| {
        if item.kind != Kind::Card || item.is_gone {
            return;
        }
        let digits = digits_of(&Zeroizing::new(field(entry, NUMBER).unwrap_or_default()));
        if digits.len() < 12 {
            return;
        }
        all.push(Card {
            title: item.title,
            user: field(entry, USER).unwrap_or_default(),
            expiry: field(entry, EXPIRY).unwrap_or_default(),
            kind: kind_of(&digits),
            last: digits[digits.len() - 4..].into(),
            length: digits.len(),
            has_code: field(entry, CVV).is_some(),
            changed: item.changed,
            id: item.id,
        });
    });
    all
}

/// Those with this very number.
pub fn with_number(vault: &Vault, number: &str) -> Vec<Id> {
    let wanted = digits_of(number);
    let mut all = vec![];
    vault.each(|item, entry| {
        if item.kind == Kind::Card && !item.is_gone && !wanted.is_empty() && digits_of(&Zeroizing::new(field(entry, NUMBER).unwrap_or_default())) == wanted {
            all.push(item.id);
        }
    });
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::{Change, Field, Ours};

    #[test]
    fn kinds_are_told_by_their_first_digits() {
        for (number, kind) in [
            ("4111111111111111", Some("visa")),
            ("4035501000000008", Some("cartebancaire")),
            ("5555555555554444", Some("mastercard")),
            ("2223003122003222", Some("mastercard")),
            ("378282246310005", Some("amex")),
            ("30569309025904", Some("diners")),
            ("6011111111111117", Some("discover")),
            ("3530111333300000", Some("jcb")),
            ("6200000000000005", Some("unionpay")),
            ("2200000000000004", Some("mir")),
            ("9999999999999999", None),
            ("411111", None),
            ("", None),
        ] {
            assert_eq!(kind_of(number), kind, "{number}");
        }
    }

    #[test]
    fn nothing_but_the_last_digits_leaves_the_program() {
        let mut vault = Vault::new("a");
        let field = |value: &str, is_secret: bool| Field { value: value.into(), is_secret };
        let card = |number: &str| Change {
            fields: [("Title", field("My Visa", false)), (USER, field("Maria P.", false)), (NUMBER, field(number, true)), (EXPIRY, field("12/28", false)), (CVV, field("123", true))]
                .into_iter()
                .map(|(name, field)| (name.to_string(), field))
                .collect(),
            ours: Some(Ours { kind: Kind::Card, ..Default::default() }),
            ..Default::default()
        };
        vault.add(&card("4111 1111 1111 1111"));
        vault.add(&card("12"));
        let gone = vault.add(&card("5555 5555 5555 4444"));
        vault.remove(&gone, "Bin");
        let all = cards(&vault);
        assert_eq!(all.len(), 1);
        assert_eq!((all[0].last.as_str(), all[0].length, all[0].kind, all[0].has_code, all[0].expiry.as_str()), ("1111", 16, Some("visa"), true, "12/28"));
        assert_eq!(with_number(&vault, "4111-1111-1111-1111"), [all[0].id.clone()]);
        assert!(with_number(&vault, "5555555555554444").is_empty() && with_number(&vault, "").is_empty());
        let words = serde_json::to_string(&all).unwrap();
        assert!(!words.contains("41111") && !words.contains("123\"") && words.contains("Maria P."), "{words}");
    }
}
