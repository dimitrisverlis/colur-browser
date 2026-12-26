//! With which programs of the computer a thing goes, and what comes first for the one that is in front.

use crate::vault::{Item, Kind};
use serde::{Deserialize, Serialize};

/// A program as it can be known again. Its window can say any title, so that counts for nothing here.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Program {
    /// What people call it.
    pub name: String,
    /// The name of its file, in small letters.
    pub file: String,
    /// Who has signed it. Nobody else can write that.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    /// Where it lies. Counts only for one that nobody has signed.
    pub path: String,
}

impl Program {
    pub fn is_same(&self, other: &Program) -> bool {
        match (&self.publisher, &other.publisher) {
            (Some(mine), Some(theirs)) => mine == theirs && self.file == other.file,
            (None, None) => !self.path.is_empty() && self.path.to_lowercase() == other.path.to_lowercase(),
            // It was signed once, or is signed now: it is not the one from then.
            _ => false,
        }
    }
}

/// In small letters and without accents, as people type when they look for something.
pub fn plainly(words: &str) -> String {
    let plain = |letter: char| match letter {
        'ά' => 'α',
        'έ' => 'ε',
        'ή' => 'η',
        'ί' | 'ϊ' | 'ΐ' => 'ι',
        'ό' => 'ο',
        'ύ' | 'ϋ' | 'ΰ' => 'υ',
        'ώ' => 'ω',
        'ς' => 'σ',
        'à'..='å' => 'a',
        'è'..='ë' => 'e',
        'ì'..='ï' => 'i',
        'ò'..='ö' => 'o',
        'ù'..='ü' => 'u',
        'ç' => 'c',
        'ñ' => 'n',
        other => other,
    };
    words.chars().flat_map(char::to_lowercase).map(plain).collect()
}

fn programs(item: &Item) -> impl Iterator<Item = Program> + '_ {
    item.ours.programs.iter().filter_map(|one| serde_json::from_value(one.clone()).ok())
}

/// Whether somebody has said before that this one is for it.
pub fn is_for(item: &Item, program: &Program) -> bool {
    programs(item).any(|known| known.is_same(program))
}

/// Words that stand in the names of many programs and say nothing about them.
const EMPTY: [&str; 14] =
    ["the", "app", "application", "client", "launcher", "desktop", "windows", "microsoft", "host", "webhelper", "helper", "for", "setup", "service"];

/// Whether its name or its site sounds like the program: `store.steampowered.com` for `Steam Client WebHelper`.
fn sounds_like(item: &Item, program: &Program) -> bool {
    let place = plainly(&[&[item.title.clone()], &item.sites[..]].concat().join(" "));
    let name = plainly(&program.name);
    name.split(|letter: char| !letter.is_alphanumeric()).filter(|word| word.chars().count() > 2 && !EMPTY.contains(word)).any(|word| place.contains(word))
}

/// What can be typed into a program.
fn is_of_use(item: &Item) -> bool {
    !item.is_gone && matches!(item.kind, Kind::Login | Kind::Card)
}

/// Everything in which all of these words stand somewhere, what goes with this program first.
pub fn find<'a>(items: &'a [Item], words: &str, program: Option<&Program>) -> Vec<&'a Item> {
    let wanted = plainly(words);
    let wanted: Vec<_> = wanted.split_whitespace().collect();
    let mut all: Vec<_> = items
        .iter()
        .filter(|item| is_of_use(item))
        .filter(|item| {
            let place = plainly(&[&[item.title.clone(), item.user.clone()], &item.sites[..], &item.tags[..]].concat().join(" "));
            wanted.iter().all(|word| place.contains(word))
        })
        .map(|item| {
            let rank = program.map_or(2, |program| if is_for(item, program) { 0 } else { 2 - usize::from(sounds_like(item, program)) });
            (rank, plainly(&item.title), item)
        })
        .collect();
    all.sort_by(|one, other| (one.0, &one.1).cmp(&(other.0, &other.1)));
    all.into_iter().map(|(_, _, item)| item).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::{Change, Field, Ours, Vault};

    fn vault() -> Vec<Item> {
        let mut vault = Vault::new("a");
        for (title, user, site, kind, programs) in [
            ("Τράπεζα", "Μαρία", "https://bank.test", Kind::Login, vec![]),
            ("Παιχνίδια", "maria", "https://store.steampowered.com", Kind::Login, vec![]),
            ("Epic", "maria", "", Kind::Login, vec![serde_json::json!({ "name": "Steam", "file": "steam.exe", "publisher": "Valve Corp." })]),
            ("Steam", "", "", Kind::Note, vec![]),
        ] {
            let field = |value: &str| Field { value: value.into(), is_secret: false };
            vault.add(&Change {
                fields: [("Title".into(), field(title)), ("UserName".into(), field(user))].into(),
                sites: Some(if site.is_empty() { vec![] } else { vec![site.into()] }),
                ours: Some(Ours { kind, programs, ..Default::default() }),
                ..Default::default()
            });
        }
        vault.items()
    }

    fn titles(items: &[Item], words: &str, program: Option<&Program>) -> Vec<String> {
        find(items, words, program).into_iter().map(|item| item.title.clone()).collect()
    }

    #[test]
    fn what_goes_with_the_program_comes_first() {
        let items = vault();
        let steam = Program { name: "Steam Client WebHelper".into(), file: "steam.exe".into(), publisher: Some("Valve Corp.".into()), path: "C:\\Steam\\steam.exe".into() };
        assert_eq!(titles(&items, "", Some(&steam)), ["Epic", "Παιχνίδια", "Τράπεζα"]);
        assert_eq!(titles(&items, "", None), ["Epic", "Παιχνίδια", "Τράπεζα"]);
        assert_eq!(titles(&items, "τραπεζα μαρια", Some(&steam)), ["Τράπεζα"]);
        assert_eq!(titles(&items, "ΜΑΡΊΑ", None), ["Τράπεζα"]);
        assert_eq!(titles(&items, "steam", None), ["Παιχνίδια"]);
        assert!(titles(&items, "nothing", None).is_empty());
    }

    #[test]
    fn a_program_is_known_by_who_has_signed_it() {
        let of = |file: &str, publisher: Option<&str>, path: &str| Program { name: "Steam".into(), file: file.into(), publisher: publisher.map(String::from), path: path.into() };
        let real = of("steam.exe", Some("Valve Corp."), "C:\\Steam\\steam.exe");
        assert!(real.is_same(&of("steam.exe", Some("Valve Corp."), "D:\\Games\\steam.exe")), "it has moved");
        assert!(!real.is_same(&of("steam.exe", None, "C:\\Steam\\steam.exe")), "somebody has put another file there");
        assert!(!real.is_same(&of("steam.exe", Some("Somebody"), "C:\\Steam\\steam.exe")));
        assert!(!real.is_same(&of("other.exe", Some("Valve Corp."), "C:\\Steam\\other.exe")));
        let small = of("tool.exe", None, "C:\\Tools\\tool.exe");
        assert!(small.is_same(&of("tool.exe", None, "c:\\tools\\TOOL.exe")));
        assert!(!small.is_same(&of("tool.exe", None, "C:\\Downloads\\tool.exe")));
        assert!(!of("", None, "").is_same(&of("", None, "")));
    }
}
