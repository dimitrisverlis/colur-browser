//! New passwords: letters and signs for a site, or words that somebody can remember for the file itself.

use serde::Deserialize;

/// A number from 0 to just below this one, each as likely as the others.
fn below(count: usize) -> usize {
    let count = count as u32;
    let most = u32::MAX - u32::MAX % count;
    loop {
        let mut bytes = [0; 4];
        getrandom::fill(&mut bytes).expect("Windows gives no random numbers");
        let number = u32::from_le_bytes(bytes);
        if number < most {
            return (number % count) as usize;
        }
    }
}

const SMALL: &str = "abcdefghijkmnopqrstuvwxyz";
const LARGE: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS: &str = "23456789";
/// Those that hardly any site refuses.
const SIGNS: &str = "!#$%&*+-=?@_";

/// Letters that look like others, such as l, I and 1, never stand in it.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Wish {
    pub length: usize,
    pub has_digits: bool,
    pub has_signs: bool,
    /// So many words instead, in this language.
    pub words: usize,
    pub language: String,
}

impl Default for Wish {
    fn default() -> Self {
        Wish { length: 20, has_digits: true, has_signs: true, words: 0, language: "en".into() }
    }
}

const GREEK: &str = include_str!("words.el.txt");
const ENGLISH: &str = include_str!("words.en.txt");

pub fn list(language: &str) -> Vec<&'static str> {
    if language == "el" { GREEK } else { ENGLISH }.split_whitespace().collect()
}

pub fn password(wish: &Wish) -> String {
    if wish.words > 0 {
        let all = list(&wish.language);
        return (0..wish.words.min(12)).map(|_| all[below(all.len())]).collect::<Vec<_>>().join(" ");
    }
    let mut kinds = vec![SMALL, LARGE];
    kinds.extend(wish.has_digits.then_some(DIGITS));
    kinds.extend(wish.has_signs.then_some(SIGNS));
    let every: Vec<char> = kinds.concat().chars().collect();
    loop {
        let words: String = (0..wish.length.clamp(8, 128)).map(|_| every[below(every.len())]).collect();
        // A site can want one of each. To put them in on purpose would make some places easier to guess.
        if kinds.iter().all(|kind| words.contains(|letter| kind.contains(letter))) {
            return words;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn each_has_what_was_wished_and_none_comes_twice() {
        let all: HashSet<String> = (0..500).map(|_| password(&Wish::default())).collect();
        assert_eq!(all.len(), 500);
        assert!(all.iter().all(|one| one.chars().count() == 20
            && one.contains(|letter: char| letter.is_ascii_digit())
            && one.contains(|letter| SIGNS.contains(letter))
            && !one.contains(['l', 'I', '1', 'O', '0'])));
        let plain = password(&Wish { length: 2, has_digits: false, has_signs: false, ..Wish::default() });
        assert!(plain.len() == 8 && plain.chars().all(|letter| letter.is_ascii_alphabetic()));
    }

    #[test]
    fn words_are_plain_and_enough_to_choose_from() {
        for language in ["el", "en"] {
            let all = list(language);
            assert_eq!(all.len(), 1296, "{language}");
            assert_eq!(all.iter().collect::<HashSet<_>>().len(), all.len());
            // Whoever types one of them never has to think about accents or large letters.
            let is_plain = |letter: char| if language == "el" { ('α'..='ω').contains(&letter) } else { letter.is_ascii_lowercase() };
            assert!(all.iter().all(|word| (3..=9).contains(&word.chars().count()) && word.chars().all(is_plain)), "{language}");
            assert_eq!(password(&Wish { words: 6, language: language.into(), ..Wish::default() }).split(' ').count(), 6);
        }
    }
}
