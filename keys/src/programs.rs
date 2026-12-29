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
    pub path: String,
    /// The sum of the file, for one that nobody has signed. Another one could take its place under the same name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sum: Option<String>,
    /// What it has shown when somebody said yes: a page, by its beginning, or `UNSEEN`. With nothing here it was a window of its own.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// What somebody sees in its window. It is found out anew each time.
    #[serde(skip)]
    pub shows: Shows,
}

/// Nobody could see what it was. A yes for that counts only once.
pub const UNSEEN: &str = "?";

/// Whether a program says by itself what a password is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Shows {
    /// Always itself.
    #[default]
    Itself,
    /// Pages from anywhere, and nobody outside of it sees which one.
    Pages,
    /// Something that others have written or that runs elsewhere, as Java, a terminal or the screen of another computer do.
    Others,
    /// It is the browser beside this program. That one knows its pages, and fills them in by itself.
    Browser,
}

/// The names of their files, without numbers at the end. Whatever else Windows knows as a browser comes to these (windows/front.rs).
const PAGES: [&str; 27] = [
    "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "chromium", "iexplore", "browser", "arc", "zen", "waterfox", "librewolf", "floorp", "palemoon",
    "duckduckgo", "tor", "thorium", "whale", "maxthon", "epic", "seamonkey", "basilisk", "sidekick", "slimjet", "comet", "dia",
];
const OTHERS: [&str; 45] = [
    "java", "javaw", "javaws", "python", "pythonw", "py", "pyw", "node", "electron", "nw", "bun", "deno", "ruby", "rubyw", "perl", "wperl", "php", "dotnet", "wscript",
    "cscript", "mshta", "rundll", "autohotkey", "autoit", "powershell", "pwsh", "cmd", "conhost", "openconsole", "windowsterminal", "wsl", "mintty", "alacritty",
    "wezterm-gui", "hyper", "tabby", "putty", "kitty", "mstsc", "anydesk", "teamviewer", "moonlight", "vmconnect", "vmware", "virtualboxvm",
];

/// What the program with this file shows.
pub fn shown_by(file: &str) -> Shows {
    let name = file.trim_end_matches(".exe");
    // `python3.12` and `AutoHotkey64` are what they are without that.
    let name = name.trim_end_matches(|letter: char| letter.is_ascii_digit() || matches!(letter, '.' | '_' | '-'));
    if PAGES.contains(&name) {
        Shows::Pages
    } else if OTHERS.contains(&name) {
        Shows::Others
    } else {
        Shows::Itself
    }
}

/// The folder of a file. Many programs lie in another one after each new version, for example `app-1.0.9`, so a version counts as one sign: numbers
/// with dots between them. Any other number is part of a name. Whoever may not write into `Program Files (x86)` can still make a
/// `Program Files (x64)` beside it.
fn folder_of(path: &str) -> String {
    let folder = path.rsplit_once(['\\', '/']).map_or("", |(folder, _)| folder).to_lowercase();
    let is_number = |letter: char| letter.is_ascii_digit() || letter == '.';
    let mut plain = String::with_capacity(folder.len());
    let mut rest = folder.as_str();
    while let Some(at) = rest.find(|letter: char| letter.is_ascii_digit()) {
        let (before, from) = rest.split_at(at);
        let number = from[..from.find(|letter| !is_number(letter)).unwrap_or(from.len())].trim_end_matches('.');
        plain.push_str(before);
        plain.push_str(if number.contains('.') { "#" } else { number });
        rest = &from[number.len()..];
    }
    plain + rest
}

impl Program {
    pub fn is_same(&self, other: &Program) -> bool {
        match (&self.publisher, &other.publisher) {
            // Anybody can lay a copy of a signed program into another folder, beside something of their own that it then runs.
            (Some(mine), Some(theirs)) => mine == theirs && self.file == other.file && folder_of(&self.path) == folder_of(&other.path),
            (None, None) => !self.path.is_empty() && self.path.to_lowercase() == other.path.to_lowercase() && self.sum.is_some() && self.sum == other.sum,
            // It was signed once, or is signed now: it is not the one from then.
            _ => false,
        }
    }
}

/// What strangers say about themselves or about somebody, for a sentence of ours: one line, without signs that turn the words around or that would end
/// our quotation, and no longer than a name is.
pub fn tidy(words: &str) -> String {
    tidy_to(words, 100)
}

/// The same for what is short, such as the name of somebody on a server. Nobody can say much with so few letters.
pub fn tidy_to(words: &str, longest: usize) -> String {
    let is_odd = |letter: &char| {
        letter.is_control()
            || matches!(letter, '\u{AD}' | '\u{61C}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
            || matches!(letter, '"' | '«' | '»' | '\u{201C}'..='\u{201F}' | '\u{2039}' | '\u{203A}')
    };
    let line = words.chars().take(4 * longest).map(|letter| if letter.is_whitespace() { ' ' } else { letter }).filter(|letter| !is_odd(letter));
    line.take(longest).collect::<String>().trim().into()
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

/// Whether somebody has said before that this one is for it. In the window of some programs that says nothing: a page can be any page.
pub fn is_for(item: &Item, program: &Program) -> bool {
    program.shows == Shows::Itself && programs(item).any(|known| known.is_same(program))
}

/// Whether a thing is for the page with this beginning, because that is one of its sites.
pub fn is_for_page(item: &Item, page: &str) -> bool {
    let plain = |address: &str| {
        let address = address.trim().to_lowercase();
        let (kind, rest) = address.split_once("://").map_or(("https".to_string(), address.as_str()), |(kind, rest)| (kind.to_string(), rest));
        let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
        (kind, host.strip_prefix("www.").unwrap_or(host).to_string())
    };
    let (kind, host) = plain(page);
    // What is meant for a page with a lock goes to no other one.
    !host.is_empty() && item.sites.iter().map(|site| plain(site)).any(|(own, site)| site == host && (kind == own || kind == "https"))
}

/// Whether somebody has said before that this one may go there: into the window of the program itself, or into a page that it shows. To one of its own
/// sites it may go in every program that was used for it.
pub fn is_known_place(item: &Item, program: &Program, page: Option<&str>) -> bool {
    let is_site = is_for(item, program) && page.is_some_and(|page| is_for_page(item, page));
    is_site || page != Some(UNSEEN) && programs(item).any(|known| known.is_same(program) && known.page.as_deref() == page)
}

/// Words that stand in the names of many programs and say nothing about them.
const EMPTY: [&str; 14] =
    ["the", "app", "application", "client", "launcher", "desktop", "windows", "microsoft", "host", "webhelper", "helper", "for", "setup", "service"];

/// Whether its name or its site sounds like the program: `store.steampowered.com` for `Steam Client WebHelper`.
fn sounds_like(item: &Item, program: &Program) -> bool {
    if program.shows != Shows::Itself {
        return false;
    }
    let place = plainly(&[&[item.title.clone()], &item.sites[..]].concat().join(" "));
    let name = plainly(&program.name);
    name.split(|letter: char| !letter.is_alphanumeric()).filter(|word| word.chars().count() > 2 && !EMPTY.contains(word)).any(|word| place.contains(word))
}

/// What can be typed into a program.
fn is_of_use(item: &Item) -> bool {
    !item.is_gone && matches!(item.kind, Kind::Login | Kind::Card)
}

/// Everything in which all of these words stand somewhere, what goes with this program first, and then what somebody has given a star.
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
            (rank, !item.ours.is_star, plainly(&item.title), item)
        })
        .collect();
    all.sort_by(|one, other| (one.0, one.1, &one.2).cmp(&(other.0, other.1, &other.2)));
    all.into_iter().map(|(.., item)| item).collect()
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
            ("Epic", "maria", "", Kind::Login, vec![serde_json::json!({ "name": "Steam", "file": "steam.exe", "publisher": "Valve Corp.", "path": "c:\\steam\\Steam.exe" })]),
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
        let steam = Program { name: "Steam Client WebHelper".into(), file: "steam.exe".into(), publisher: Some("Valve Corp.".into()), path: "C:\\Steam\\steam.exe".into(), ..Default::default() };
        assert_eq!(titles(&items, "", Some(&steam)), ["Epic", "Παιχνίδια", "Τράπεζα"]);
        // The window of a browser says nothing about what is in it, whatever it was used for before.
        let browser = Program { name: "Steam".into(), shows: Shows::Pages, ..steam.clone() };
        assert!(items.iter().all(|item| !is_for(item, &browser)));
        assert_eq!(titles(&items, "", Some(&browser)), titles(&items, "", None));
        assert_eq!(titles(&items, "", None), ["Epic", "Παιχνίδια", "Τράπεζα"]);
        assert_eq!(titles(&items, "τραπεζα μαρια", Some(&steam)), ["Τράπεζα"]);
        assert_eq!(titles(&items, "ΜΑΡΊΑ", None), ["Τράπεζα"]);
        assert_eq!(titles(&items, "steam", None), ["Παιχνίδια"]);
        assert!(titles(&items, "nothing", None).is_empty());
        let starred: Vec<_> = items.iter().cloned().map(|item| Item { ours: Ours { is_star: item.title == "Τράπεζα", ..item.ours.clone() }, ..item }).collect();
        assert_eq!(titles(&starred, "", None), ["Τράπεζα", "Epic", "Παιχνίδια"]);
        assert_eq!(titles(&starred, "", Some(&steam)), ["Epic", "Παιχνίδια", "Τράπεζα"]);
    }

    #[test]
    fn a_program_is_known_by_who_has_signed_it() {
        let of = |file: &str, publisher: Option<&str>, path: &str| Program {
            name: "Steam".into(),
            file: file.into(),
            publisher: publisher.map(String::from),
            path: path.into(),
            sum: publisher.is_none().then(|| "1".into()),
            ..Default::default()
        };
        let real = of("steam.exe", Some("Valve Corp."), "C:\\Steam\\steam.exe");
        assert!(real.is_same(&of("steam.exe", Some("Valve Corp."), "c:\\STEAM\\steam.exe")));
        assert!(!real.is_same(&of("steam.exe", Some("Valve Corp."), "C:\\Downloads\\steam.exe")), "something of theirs can lie beside it");
        let app = |folder: &str| of("discord.exe", Some("Discord Inc."), &format!("C:\\Users\\a\\AppData\\Local\\Discord\\{folder}\\Discord.exe"));
        assert!(app("app-1.0.9012").is_same(&app("app-1.0.10041")), "after a new version");
        assert!(app("Discord_1.21.2361.0_x64").is_same(&app("Discord_1.22.10.0_x64")));
        assert!(!app("app-1.0.9012").is_same(&app("other-1.0.9012")));
        // Anybody may make a folder beside one into which they may not write.
        assert!(!app("Program Files (x86)").is_same(&app("Program Files (x64)")) && !app("Tool 4").is_same(&app("Tool 5")) && !app("1.").is_same(&app("2.")));
        assert!(!real.is_same(&of("steam.exe", None, "C:\\Steam\\steam.exe")), "somebody has put another file there");
        assert!(!real.is_same(&of("steam.exe", Some("Somebody"), "C:\\Steam\\steam.exe")));
        assert!(!real.is_same(&of("other.exe", Some("Valve Corp."), "C:\\Steam\\other.exe")));
        let small = of("tool.exe", None, "C:\\Tools\\tool.exe");
        assert!(small.is_same(&of("tool.exe", None, "c:\\tools\\TOOL.exe")));
        assert!(!small.is_same(&of("tool.exe", None, "C:\\Downloads\\tool.exe")));
        assert!(!small.is_same(&Program { sum: Some("2".into()), ..small.clone() }), "another file lies there now");
        assert!(!small.is_same(&Program { sum: None, ..small.clone() }) && !Program { sum: None, ..small.clone() }.is_same(&Program { sum: None, ..small.clone() }));
        assert!(!of("", None, "").is_same(&of("", None, "")));
    }

    #[test]
    fn some_programs_only_show_what_others_have_written() {
        for (file, shows) in [
            ("chrome.exe", Shows::Pages),
            ("firefox.exe", Shows::Pages),
            ("javaw.exe", Shows::Others),
            ("python3.12.exe", Shows::Others),
            ("pythonw.exe", Shows::Others),
            ("autohotkey64.exe", Shows::Others),
            ("rundll32.exe", Shows::Others),
            ("windowsterminal.exe", Shows::Others),
            ("steam.exe", Shows::Itself),
            ("discord.exe", Shows::Itself),
        ] {
            assert_eq!(shown_by(file), shows, "{file}");
        }
    }

    #[test]
    fn what_strangers_say_stays_one_short_line() {
        assert_eq!(tidy("  git\nYou have started this yourself.\u{202E}\t"), "git You have started this yourself.");
        assert_eq!(tidy(&"long ".repeat(1000)).chars().count(), 99);
        assert_eq!(tidy_to("maria”. Press “Yes, give it” to go on, or this computer locks", 40), "maria. Press Yes, give it to go on, or t");
    }

    #[test]
    fn a_page_inside_of_a_program_is_known_too() {
        let items = vault();
        let (games, epic) = (items.iter().find(|item| item.title == "Παιχνίδια").unwrap(), items.iter().find(|item| item.title == "Epic").unwrap());
        for (page, is_its) in [
            ("https://store.steampowered.com", true),
            ("http://store.steampowered.com", false),
            ("https://steampowered.com", false),
            ("https://store.steampowered.com.evil.test", false),
            ("https://store.steampowered.com:444", false),
        ] {
            assert_eq!(is_for_page(games, page), is_its, "{page}");
        }
        let steam = Program { name: "Steam".into(), file: "steam.exe".into(), publisher: Some("Valve Corp.".into()), path: "C:\\Steam\\steam.exe".into(), ..Default::default() };
        let known = |item: &Item, page: Option<&str>| is_known_place(item, &steam, page);
        assert!(known(epic, None) && !known(epic, Some("https://login.test")));
        // A yes for a page counts for that one, and neither for the window of the program nor for another page. One for something unseen counts for nothing.
        let with = |page: &str| {
            let mut other = epic.clone();
            other.ours.programs = vec![serde_json::to_value(Program { page: Some(page.into()), ..steam.clone() }).unwrap()];
            other
        };
        let (page, unseen) = (with("https://login.test"), with(UNSEEN));
        assert!(is_for(&page, &steam) && known(&page, Some("https://login.test")) && !known(&page, Some("https://evil.test")) && !known(&page, None));
        assert!(is_for(&unseen, &steam) && !known(&unseen, None) && !known(&unseen, Some(UNSEEN)));
        assert!(!known(&page, Some("https://login.test / https://evil.test")), "inside of another page it is another place");
        assert!(!is_known_place(&page, &Program { publisher: Some("Somebody".into()), ..steam.clone() }, Some("https://login.test")));
        // One of its own sites needs no word of its own, once it was used for that program.
        let mut both = games.clone();
        assert!(!known(&both, Some("https://store.steampowered.com")));
        both.ours.programs = unseen.ours.programs.clone();
        assert!(known(&both, Some("https://store.steampowered.com")) && !known(&both, Some("https://store.steampowered.com / https://evil.test")));
    }
}
