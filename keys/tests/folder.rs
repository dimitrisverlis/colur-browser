//! Two computers with the file in a folder that a program such as Dropbox keeps up to date, and a phone. That program knows nothing of passwords: when
//! both sides have written it puts the state from there into the place of ours, and nobody hears of it. Somebody uses all of them, chooses another main
//! password from time to time, and answers each question truly. Nothing that they have written gets lost, and in the end the main password that they have
//! chosen last counts everywhere.

use keys::kdbx::{Composite, Kdf};
use keys::keeper::{Keeper, Trouble, Whose};
use keys::time;
use keys::vault::{Change, Field, Vault, PASSWORD, TITLE};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

struct Dice(u64);

impl Dice {
    fn next(&mut self, most: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % most as u64) as usize
    }
}

fn secret(value: &str) -> Change {
    Change {
        fields: [(TITLE, false), (PASSWORD, true)].map(|(name, is_secret)| (name.to_string(), Field { value: value.into(), is_secret })).into(),
        ..Change::default()
    }
}

fn key(words: &str) -> Composite {
    Composite::from_password(words)
}

fn sum_of(bytes: &[u8]) -> Vec<u8> {
    Sha256::digest(bytes).to_vec()
}

/// What lies at Dropbox, and how often it was written.
struct Server {
    state: Vec<u8>,
    count: u64,
}

struct Computer {
    keeper: Keeper,
    file: PathBuf,
    /// Which state from there this one has got last, and with which sum.
    count: u64,
    sum: Vec<u8>,
    is_online: bool,
    /// All questions, for whoever looks why something went wrong.
    heard: Vec<String>,
}

impl Computer {
    fn new(folder: &Path, name: &str, bytes: &[u8]) -> Computer {
        let file = folder.join(format!("{name}.kdbx"));
        std::fs::write(&file, bytes).unwrap();
        let mut keeper = Keeper::new(&folder.join(format!("home of {name}")));
        keeper.take(&file, key("0")).unwrap();
        Computer { keeper, file, count: 1, sum: sum_of(bytes), is_online: true, heard: vec![] }
    }

    /// The program for the folder: what is new here goes there, unless something new has come there. Then that one counts.
    fn carry(&mut self, server: &mut Server) {
        if !self.is_online {
            return;
        }
        let mine = std::fs::read(&self.file).ok();
        if server.count != self.count {
            std::fs::write(&self.file, &server.state).unwrap();
        } else if let Some(mine) = mine.filter(|mine| sum_of(mine) != self.sum) {
            (server.state, server.count) = (mine, server.count + 1);
        } else {
            return;
        }
        (self.count, self.sum) = (server.count, sum_of(&server.state));
    }

    /// Somebody types the main password that they have chosen last, and when that is not right the ones from before. They know which was which.
    fn unlock(&mut self, chosen: &[String]) {
        if self.keeper.is_open() {
            return;
        }
        for (at, words) in chosen.iter().rev().enumerate() {
            match self.keeper.unlock(key(words), None, None) {
                Ok(_) => return,
                Err(Trouble::OtherPassword) if at == 0 => return self.restore(Some(key(words)), chosen),
                Err(Trouble::OtherPassword | Trouble::Password) => {}
                Err(Trouble::Stranger) => {
                    self.heard.push("I have changed it".into());
                    let is_open = chosen.iter().rev().any(|before| self.keeper.unlock(key(words), Some(Whose::Theirs), Some(&key(before))).is_ok());
                    assert!(is_open, "{:?}", self.heard);
                    return;
                }
                Err(trouble) => panic!("{trouble:?} {:?}", self.heard),
            }
        }
        panic!("locked out: {:?}", self.heard);
    }

    /// «I have not changed it», or «Put it back». Then they look into the file that lay there, and bring what is in it: only they know with which of their
    /// passwords from before it opens.
    fn restore(&mut self, with: Option<Composite>, chosen: &[String]) {
        self.heard.push("I have not changed it".into());
        let Some(other) = self.keeper.restore(with, None).unwrap() else { return };
        let bytes = std::fs::read(other).unwrap();
        assert!(chosen.iter().any(|words| self.keeper.meet(&bytes, Some(&key(words)), None).is_ok()), "{:?}", self.heard);
    }

    /// What the window with the passwords says.
    fn answer(&mut self, chosen: &[String]) {
        match self.keeper.trouble().cloned() {
            Some(Trouble::OtherPassword) => {
                self.keeper.lock();
                self.unlock(chosen);
            }
            Some(trouble) => {
                self.heard.push(format!("{trouble:?}"));
                self.restore(None, chosen);
            }
            None => {}
        }
    }

    /// Everything that somebody has written, also what a thing was before.
    fn all(&self) -> Vec<String> {
        let vault = self.keeper.vault().unwrap();
        let of = |fields: std::collections::BTreeMap<String, Field>| fields.get(PASSWORD).map(|field| field.value.clone()).unwrap_or_default();
        vault.items().into_iter().flat_map(|item| vault.earlier(&item.id).into_iter().map(|(_, fields)| fields).chain(vault.fields(&item.id)).map(of).collect::<Vec<_>>()).collect()
    }
}

fn story(seed: u64, has_phone: bool) {
    let folder = std::env::temp_dir().join(format!("folder-{seed}-{has_phone}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut now = 1_800_000_000;
    time::stop_at(Some(now));
    let mut first = Vault::new("Passwords");
    first.file.kdf = Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] };
    first.file.tree.child_mut("Meta").set("HistoryMaxItems", "-1");
    let bytes = first.file.write(&key("0")).unwrap();
    let mut chosen = vec!["0".to_string()];
    let mut computers = ["one", "other"].map(|name| Computer::new(&folder, name, &bytes));
    let mut server = Server { state: bytes, count: 1 };
    let mut written = vec![];
    for step in 0..40 {
        now += dice.next(4) as i64;
        time::stop_at(Some(now));
        let words = format!("{seed}-{step}");
        let computer = &mut computers[dice.next(2)];
        match dice.next(16) {
            0..=3 => {
                computer.unlock(&chosen);
                let ids: Vec<String> = computer.keeper.vault().unwrap().items().into_iter().map(|item| item.id).collect();
                let id = ids.get(dice.next(ids.len() + 1)).cloned();
                computer.keeper.change(|vault| id.is_some_and(|id| vault.change(&id, &secret(&words))) || !vault.add(&secret(&words)).is_empty()).unwrap();
                written.push(words);
            }
            4 => computer.keeper.lock(),
            5 => computer.unlock(&chosen),
            6 | 7 => drop(computer.keeper.look(None).unwrap()),
            8 => computer.is_online ^= true,
            9 if dice.next(3) == 0 && chosen.len() < 4 => {
                computer.unlock(&chosen);
                let next = chosen.len().to_string();
                // Only where the last one counts already, and when nothing is in the way.
                if computer.keeper.change_password(chosen.last().unwrap(), &next).is_ok() {
                    chosen.push(next);
                }
            }
            // It opens what lies there with whatever password that has, adds something, and sends it back.
            10 if has_phone => {
                let opened = chosen.iter().find_map(|words| Vault::open(&server.state, &key(words)).ok().map(|vault| (vault, key(words))));
                let (mut vault, with) = opened.unwrap();
                vault.add(&secret(&words));
                written.push(words);
                server = Server { state: vault.file.write(&with).unwrap(), count: server.count + 1 };
            }
            11 if dice.next(4) == 0 => {
                now += 13;
                time::stop_at(Some(now));
                let _ = computer.keeper.look(None);
                computer.answer(&chosen);
            }
            _ => computer.carry(&mut server),
        }
    }
    let mut quiet = 0;
    for round in 0.. {
        assert!(round < 60, "story {seed}: it never ends");
        now += 14;
        time::stop_at(Some(now));
        let before = server.count;
        for computer in &mut computers {
            computer.is_online = true;
            computer.carry(&mut server);
            computer.unlock(&chosen);
            computer.keeper.look(None).unwrap();
            computer.answer(&chosen);
            computer.carry(&mut server);
        }
        quiet = if server.count == before { quiet + 1 } else { 0 };
        if quiet > 3 {
            break;
        }
    }
    let heard: Vec<_> = computers.iter().map(|computer| &computer.heard).collect();
    for computer in &computers {
        let all = computer.all();
        let lost: Vec<_> = written.iter().filter(|words| !all.contains(words)).collect();
        assert!(lost.is_empty(), "story {seed}: lost {lost:?} after {heard:?}, main passwords: {chosen:?}");
        assert!(computer.keeper.key().unwrap().is(&key(chosen.last().unwrap())), "story {seed}: another main password counts after {heard:?}");
    }
    time::stop_at(None);
    let _ = std::fs::remove_dir_all(&folder);
}

fn stories(has_phone: bool) {
    let count: u64 = std::env::var("STORIES").ok().and_then(|words| words.parse().ok()).unwrap_or(120);
    std::thread::scope(|all| (0..4).for_each(|thread| drop(all.spawn(move || (1..=count).filter(|number| number % 4 == thread).for_each(|seed| story(seed, has_phone))))));
}

#[test]
fn two_computers_lose_nothing() {
    stories(false);
}

#[test]
fn and_neither_does_a_phone() {
    stories(true);
}
