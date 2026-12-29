//! What the browser and other parts can ask, and the answers, as lines of JSON. `{"n": 1, "do": "fields", "id": "…"}` gets `{"n": 1, "is": …}`, or
//! `{"n": 1, "wrong": "locked"}` when it cannot be done. Everything that is not about passwords, such as Windows Hello, comes from the machine.

use crate::cards::{cards, with_number};
use crate::give;
use crate::kdbx::Composite;
use crate::keeper::{read_file, Hello, Keeper, Keys, Settings, Trouble};
use crate::make::{self, Wish};
use crate::merge::{merge, only_new, By};
use crate::passkey::{self, Letters, Wanted};
use crate::past;
use crate::ssh::key;
use crate::ssh::things::{shown, thing, Shown};
use crate::otp::Codes;
use crate::time;
use crate::vault::{Came, Change, Coming, Field, Kind, Vault, CODES, PASSWORD, USER};
use crate::watch::{is_weak, keep_quiet, look_over};
use base64::prelude::*;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

/// What only the computer itself can do.
pub trait Machine: Send {
    /// Whether somebody can show here with a finger, a face or a PIN that it is them.
    fn can_hello(&self) -> bool {
        false
    }
    /// The same bytes for the same question each time, after the person has shown that. With `is_new` it begins with a new key.
    fn hello(&self, _question: &[u8], _is_new: bool) -> Option<Zeroizing<[u8; 32]>> {
        None
    }
    /// Nobody needs that key any more.
    fn forget_hello(&self) {}
    /// Whether another program has our keys already.
    fn are_keys_taken(&self) -> bool {
        false
    }
    /// Whether they lead here, and not to the passwords of somebody else who uses this browser.
    fn has_keys(&self) -> bool {
        false
    }
    /// Where ssh finds the keys, as long as somebody listens there.
    fn ssh_pipe(&self) -> Option<String> {
        None
    }
    /// Whether another program answers to ssh already.
    fn is_ssh_taken(&self) -> bool {
        false
    }
    /// Puts something secret on the clipboard, from where it goes again by itself.
    fn copy(&self, _words: &str) -> bool {
        false
    }
    /// Whether whoever asks gets the words and does that themselves.
    fn leaves_copying(&self) -> bool {
        false
    }
}

/// Without any of that.
pub struct Bare;

impl Machine for Bare {}

pub struct Desk {
    pub keeper: Keeper,
    machine: Box<dyn Machine>,
    /// The way back for the passkey that was made last, as long as the file stays open.
    made: Option<(String, passkey::Undo)>,
    /// Somebody who does not remember the main password has shown with a finger that it is them, and may choose another one for a while.
    renewal: Option<(Composite, Instant)>,
}

/// So long somebody has to think of another main password.
const RENEWAL: Duration = Duration::from_secs(5 * 60);

type Answer = Result<Value, Trouble>;

/// After these nothing is different, and nobody has to look again.
const ONLY_LOOKS: [&str; 33] = [
    "state", "sum", "check", "judge", "renewBegin", "isProved", "prove", "unprove", "lookOver", "passkeys", "passkeyPlace", "passkeySign", "passkeysBefore", "items", "fields",
    "passwords", "speak", "earlier", "file", "code", "password", "copies", "copyBefore", "copyLook", "copy", "cards", "cardWith", "addresses", "search", "count", "export", "share", "twinsLook",
];

/// Whoever wants more of it at once for somebody else has to export it, and that wants the main password.
const MOST_SHARED: usize = 20;

/// One that is larger can only be taken out with another program. As letters it is a third longer, and has to fit into one line (main.rs).
const LARGEST_FILE: usize = 128 << 20;

/// The part of a question that belongs to one kind of it.
fn part<T: DeserializeOwned>(ask: &Value, name: &str) -> Result<T, Trouble> {
    serde_json::from_value(ask.get(name).cloned().unwrap_or(Value::Null)).map_err(|_| Trouble::Unknown)
}

fn words(ask: &Value, name: &str) -> Result<Zeroizing<String>, Trouble> {
    part::<String>(ask, name).map(Zeroizing::new)
}

/// The key that somebody has typed for something else than the file itself, if they have.
fn typed(ask: &Value) -> Result<Option<Composite>, Trouble> {
    Ok(part::<Option<String>>(ask, "password")?.map(Zeroizing::new).map(|words| Composite::from_password(&words)))
}

/// What leaves the program of a thing. The keys of passkeys sign here, and nobody outside has to see them.
fn without_inner(mut fields: BTreeMap<String, Field>) -> BTreeMap<String, Field> {
    fields.retain(|name, _| !passkey::is_inner(name));
    fields
}

impl Desk {
    pub fn new(keeper: Keeper, machine: Box<dyn Machine>) -> Desk {
        Desk { keeper, machine, made: None, renewal: None }
    }

    /// How everything is, for whoever shows it. Nothing in it is secret.
    pub fn state(&self) -> Value {
        let settings = &self.keeper.settings;
        json!({
            "hasFile": self.keeper.has_file(),
            "isOpen": self.keeper.is_open(),
            "file": settings.file,
            // Another word after each opening, whether a damaged file was mended since then, and whether most phones cannot open it.
            "opening": self.keeper.opening(),
            "isMended": self.keeper.is_mended(),
            // What is wrong with the place of the file. Whatever is new stays here until that is over.
            "trouble": self.keeper.trouble().map(|trouble| wrong(trouble)["wrong"].clone()),
            "isHeavy": self.keeper.is_heavy(),
            // Second files that a program of a cloud has kept beside ours, out of which something has come.
            "twins": self.keeper.twins(),
            // Of how many things a later state was in them that went only into the history here.
            "twinsLeft": self.keeper.left(),
            "lockAfter": settings.lock_after,
            "hello": { "can": self.machine.can_hello(), "on": settings.hello.is_some() },
            // When somebody has chosen another main password with nothing but a finger or a PIN. It can have been somebody else who knows the PIN.
            "renewed": self.keeper.renewed(),
            "hasCopyBefore": self.keeper.copy_before().is_some(),
            "keys": { "on": settings.has_keys, "which": settings.which_keys.unwrap_or(Keys::USUAL), "areTaken": self.machine.are_keys_taken(), "areHere": self.machine.has_keys() },
            "begins": settings.begins,
            "beside": settings.has_beside,
            "ssh": { "on": settings.has_ssh, "isTaken": self.machine.is_ssh_taken(), "count": settings.ssh.len(), "pipe": self.machine.ssh_pipe() },
        })
    }

    /// Nothing of what was open stays, and neither does the passkey from before that somebody could have wanted back.
    pub fn lock(&mut self) {
        self.keeper.lock();
        (self.made, self.renewal) = (None, None);
    }

    /// The keys that others may ask for. While the file is open it says which ones there are, and that is remembered for later.
    pub fn ssh_keys(&mut self) -> Vec<Shown> {
        if let Ok(vault) = self.keeper.vault() {
            let now = shown(vault);
            if now != self.keeper.settings.ssh {
                self.keeper.settings.ssh = now;
                let _ = self.keeper.keep_settings();
            }
        }
        self.keeper.settings.ssh.clone()
    }

    /// Answers one line. The second one says whether something is different now, so that others look again.
    pub fn answer(&mut self, line: &str) -> (Value, bool) {
        let ask: Value = serde_json::from_str(line).unwrap_or(Value::Null);
        let what = ask.get("do").and_then(Value::as_str).unwrap_or_default().to_string();
        let result = self.work(&what, &ask);
        let is_new = result.is_ok()
            && !ONLY_LOOKS.contains(&what.as_str())
            && !(what == "look" && result == Ok(json!(false)))
            && !(what == "meet" && result.as_ref().is_ok_and(|looked| looked["isNew"] == false));
        if is_new {
            self.ssh_keys();
        }
        let mut answer = match result {
            Ok(value) => json!({ "is": value }),
            Err(trouble) => wrong(&trouble),
        };
        answer["n"] = ask.get("n").cloned().unwrap_or(Value::Null);
        (answer, is_new)
    }

    fn work(&mut self, what: &str, ask: &Value) -> Answer {
        let keeper = &mut self.keeper;
        let id = || part::<String>(ask, "id");
        let ids = || part::<Vec<String>>(ask, "ids");
        match what {
            "state" => Ok(self.state()),
            "create" => {
                keeper.create(&part::<PathBuf>(ask, "file")?, &words(ask, "password")?, &words(ask, "name")?)?;
                Ok(json!(true))
            }
            // A file that is there already, for example from another computer.
            "take" => {
                let free = part::<Option<PathBuf>>(ask, "free")?;
                keeper.take_out(&part::<PathBuf>(ask, "file")?, Composite::from_password(&words(ask, "password")?), free.as_deref())?;
                Ok(json!(true))
            }
            // Before it goes to where a phone fetches it.
            "lighten" => Ok(json!(keeper.lighten()?)),
            "move" => {
                keeper.move_to(&part::<PathBuf>(ask, "file")?)?;
                Ok(json!(true))
            }
            "unlock" => {
                let before = part::<Option<String>>(ask, "before")?.map(Zeroizing::new).map(|words| Composite::from_password(&words));
                Ok(json!(keeper.unlock(Composite::from_password(&words(ask, "password")?), part(ask, "whose")?, before.as_ref())?))
            }
            // Something else lies in the place of theirs. They get back what was here last, with the password from before, or with Windows Hello, or because
            // it is open.
            "restore" => {
                let key = match part::<Option<String>>(ask, "password")?.map(Zeroizing::new) {
                    Some(words) => Some(Composite::from_password(&words)),
                    None if keeper.is_open() => None,
                    None => Some(self.key_from_hello()?),
                };
                let typed = part::<Option<String>>(ask, "typed")?.map(Zeroizing::new).map(|words| Composite::from_password(&words));
                // Somebody can want to look into the one that lay there.
                Ok(json!({ "other": self.keeper.restore(key, typed.as_ref())? }))
            }
            // The same file lies somewhere else now.
            "followTo" => {
                let key = part::<Option<String>>(ask, "password")?.map(Zeroizing::new).map(|words| Composite::from_password(&words));
                keeper.follow_to(&part::<PathBuf>(ask, "file")?, key.as_ref())?;
                Ok(json!(true))
            }
            "hello" => {
                let key = self.key_from_hello()?;
                let is_new = self.keeper.unlock_with_hello(key.clone())?;
                // Whoever opens it only to choose another main password has just shown their finger, and is not asked twice.
                if part::<Option<bool>>(ask, "renews")? == Some(true) {
                    self.renewal = Some((key, Instant::now()));
                }
                Ok(json!(is_new))
            }
            "helloOn" => {
                let key = keeper.key()?.clone();
                if !key.is(&Composite::from_password(&words(ask, "password")?)) {
                    return Err(Trouble::Password);
                }
                self.keep_for_hello(&key)?;
                Ok(json!(true))
            }
            // From then on only the main password opens it, so it wants that: whoever knows only their finger would never come in again.
            "helloOff" => {
                if !keeper.key()?.is(&Composite::from_password(&words(ask, "password")?)) {
                    return Err(Trouble::Password);
                }
                keeper.settings.hello = None;
                keeper.keep_settings()?;
                self.machine.forget_hello();
                Ok(json!(true))
            }
            // Whoever wants to print it, or to do something that cannot be undone, has to know it.
            "check" => {
                if !keeper.key()?.is(&Composite::from_password(&words(ask, "password")?)) {
                    return Err(Trouble::Password);
                }
                keeper.prove(true);
                Ok(json!(true))
            }
            // Some sites want to know that it is really this person at this moment (passkey.rs). Without a password Windows Hello is asked.
            "isProved" => Ok(json!(keeper.is_proved())),
            "prove" => {
                let key = keeper.key()?.clone();
                let hello = keeper.settings.hello.clone().ok_or(Trouble::Unknown)?;
                if !key.is(&self.open_with_hello(&hello)?) {
                    return Err(Trouble::Password);
                }
                self.keeper.prove(true);
                Ok(json!(true))
            }
            "unprove" => {
                keeper.prove(false);
                Ok(json!(true))
            }
            "lock" => {
                self.lock();
                Ok(json!(true))
            }
            "lockAfter" => {
                keeper.settings.lock_after = part(ask, "minutes")?;
                keeper.keep_settings()?;
                Ok(json!(true))
            }
            // A new key for signing in to servers. Gives back its number and the part that these need.
            "sshNew" => {
                let title = part::<String>(ask, "title")?;
                let key = key::make(&title);
                let came = keeper.change(|vault| vault.take_in(&[thing(&key, &title)]))?;
                Ok(json!({ "id": came.added.first(), "public": key::public(&key) }))
            }
            // Out of a file, or out of words that somebody has pasted. One that is there already does not come twice.
            "sshRead" => {
                let words = match part::<Option<PathBuf>>(ask, "file")? {
                    Some(path) => Zeroizing::new(String::from_utf8_lossy(&read_file(&path)?).into_owned()),
                    None => words(ask, "words")?,
                };
                let password = part::<Option<String>>(ask, "password")?.map(Zeroizing::new);
                let key = key::read(&words, password.as_ref().map(|words| words.as_str())).map_err(|wrong| match wrong {
                    key::Wrong::Locked => Trouble::Locked,
                    key::Wrong::Password => Trouble::Password,
                    key::Wrong::Old => Trouble::Damaged("old".into()),
                    key::Wrong::Unknown => Trouble::Damaged("unknown".into()),
                })?;
                let came = keeper.change(|vault| vault.take_in(&[thing(&key, &part::<String>(ask, "title").unwrap_or_default())]))?;
                Ok(json!({ "id": came.added.first(), "public": key::public(&key) }))
            }
            "changePassword" => {
                keeper.change_password(&words(ask, "old")?, &words(ask, "new")?)?;
                Ok(json!(true))
            }
            // Nobody remembers the old one any more. That it is open is not enough: somebody else could be sitting there, so a finger has to say at this
            // moment that it is really this person. That comes first. Otherwise somebody could type a new one, go away, and leave the question of Windows
            // for the owner, who answers it as on any other day.
            "renewBegin" => {
                keeper.key()?;
                let old = self.key_from_hello()?;
                self.renewal = Some((old, Instant::now()));
                Ok(json!(true))
            }
            "renewPassword" => {
                let new = words(ask, "new")?;
                let (old, _) = self.renewal.as_ref().filter(|(_, when)| when.elapsed() < RENEWAL).ok_or(Trouble::Locked)?;
                // When it cannot be written now, they can try once more.
                keeper.renew(old, &new)?;
                self.renewal = None;
                Ok(json!(true))
            }
            // What somebody wants to see who has not done that.
            "copyBefore" => Ok(json!(keeper.copy_before())),
            // Whether somebody could guess what shall be the main password.
            "judge" => Ok(json!(is_weak(&words(ask, "password")?, "", &[], ""))),
            // What it does without the browser. The picture beside the clock hears of it and sees to it (windows/tray.rs).
            "alone" => {
                let part = |name: &str, now: bool| part::<Option<bool>>(ask, name).map(|wanted| wanted.unwrap_or(now));
                let now = &keeper.settings;
                let (keys, begins, beside, ssh) =
                    (part("keys", now.has_keys)?, part("begins", now.begins)?, part("beside", now.has_beside)?, part("ssh", now.has_ssh)?);
                let which = match self::part::<Option<Keys>>(ask, "which")? {
                    Some(which) if !which.is_fine() => return Err(Trouble::Unknown),
                    Some(Keys::USUAL) => None,
                    Some(which) => Some(which),
                    None => now.which_keys,
                };
                keeper.settings = Settings { has_keys: keys, which_keys: which, begins, has_beside: beside, has_ssh: ssh, ..now.clone() };
                keeper.keep_settings()?;
                Ok(json!(true))
            }
            // Whose browser this is.
            "speak" => {
                let settings = Settings {
                    language: part(ask, "language")?,
                    name: part::<Option<String>>(ask, "name")?.unwrap_or_default(),
                    profile: part(ask, "profile")?,
                    ..keeper.settings.clone()
                };
                if keeper.settings != settings {
                    keeper.settings = settings;
                    keeper.keep_settings()?;
                }
                Ok(json!(true))
            }
            // Nothing is there any more to look into, and the file stays where it is.
            "forget" => {
                self.lock();
                self.keeper.forget()?;
                self.machine.forget_hello();
                Ok(json!(true))
            }
            "look" => {
                let is_new = keeper.look(part(ask, "whose")?)?;
                // Whatever is wrong with a second file, what was new in ours has come in.
                Ok(json!(keeper.look_beside().unwrap_or(false) || is_new))
            }
            // The same passwords as they lie at Google or elsewhere. The browser has fetched the file, and it is as locked as ours.
            "meet" => {
                let password = part::<Option<String>>(ask, "password")?.map(Zeroizing::new);
                let key = password.map(|words| Composite::from_password(&words));
                let looked = keeper.meet(&read_file(&part::<PathBuf>(ask, "file")?)?, key.as_ref(), part(ask, "whose")?)?;
                Ok(json!({ "isNew": looked.is_new, "isMore": looked.is_more, "sum": keeper.sum()? }))
            }
            // Only a file with this sum is one of which everything is here. Whoever sends it anywhere looks at that first.
            "sum" => Ok(json!(keeper.sum()?)),
            "copies" => Ok(json!(keeper.copies().into_iter().map(|(when, path)| json!({ "when": when, "path": path })).collect::<Vec<_>>())),
            // What was in one of them and is not here any more, or not like that, without anything secret. One from before the main password was changed opens
            // only with that one.
            "copyLook" => {
                let then = keeper.copy_at(part(ask, "when")?, typed(ask)?.as_ref())?;
                Ok(json!(past::compare(keeper.vault()?, &then)))
            }
            "copyBring" => {
                let (then, ids) = (keeper.copy_at(part(ask, "when")?, typed(ask)?.as_ref())?, ids()?);
                keeper.change(|vault| json!(past::bring(vault, &then, &ids)))
            }
            // Second files that a cloud has kept: everything in them is here now.
            "twinsLook" => Ok(json!(keeper.twins())),
            "twinsEnd" => Ok(json!(keeper.end_twins(part(ask, "unwanted")?)?)),

            "items" => Ok(json!(keeper.vault()?.items())),
            // Also in notes and in fields of somebody's own. Only the numbers of what was found leave the program.
            "search" => Ok(json!(keeper.vault()?.search(&part::<String>(ask, "words")?))),
            // For the forms of pages. Of a card only what may stand in a list, and the rest once somebody has chosen it (`fields`).
            "cards" => Ok(json!(cards(keeper.vault()?))),
            // Which ones have this number, however it is written there.
            "cardWith" => Ok(json!(with_number(keeper.vault()?, &words(ask, "number")?))),
            "addresses" => {
                let vault = keeper.vault()?;
                let all = vault.items().into_iter().filter(|item| item.kind == Kind::Address && !item.is_gone);
                Ok(json!(all
                    .map(|item| {
                        let fields = vault.fields(&item.id).unwrap_or_default();
                        let open: BTreeMap<_, _> = fields.iter().filter(|(_, field)| !field.is_secret && !field.value.is_empty()).map(|(name, field)| (name.as_str(), field.value.as_str())).collect();
                        json!({ "id": item.id, "title": item.title, "changed": item.changed, "created": item.created, "fields": open })
                    })
                    .collect::<Vec<_>>()))
            }
            "count" => Ok(json!(give::count(keeper.vault()?))),
            // All of it for another program, or as a second locked file. Somebody who only sits down here for a moment shall not carry everything away.
            "export" => {
                let (path, password) = (part::<PathBuf>(ask, "file")?, words(ask, "password")?);
                if !keeper.key()?.is(&Composite::from_password(&password)) {
                    return Err(Trouble::Password);
                }
                let Some(form) = part::<Option<give::Form>>(ask, "form")? else {
                    keeper.write_to(&path, None)?;
                    return Ok(json!({ "things": keeper.vault()?.items().iter().filter(|item| !item.is_gone).count() }));
                };
                let (words, given) = match form {
                    give::Form::Table => give::table(keeper.vault()?),
                    give::Form::List => give::list(keeper.vault()?),
                };
                keeper.write_open(&path, &words)?;
                Ok(json!(given))
            }
            // A few things in a small locked file of their own, for somebody else.
            "share" => {
                let ids = ids()?;
                if ids.is_empty() || ids.len() > MOST_SHARED {
                    return Err(Trouble::Unknown);
                }
                let (vault, given) = give::some(keeper.vault()?, &ids, &part::<String>(ask, "name")?);
                keeper.write_to(&part::<PathBuf>(ask, "file")?, Some((&vault, &Composite::from_password(&words(ask, "password")?))))?;
                Ok(json!(given))
            }
            // Which passwords want a look, without saying any of them.
            "lookOver" => Ok(json!(look_over(keeper.vault()?))),
            "keepQuiet" => {
                let id = id()?;
                keeper.change(|vault| json!(keep_quiet(vault, &id)))
            }
            // Which passkeys somebody has for a site, of those that it takes.
            "passkeys" => Ok(json!(passkey::list(keeper.vault()?, &part::<String>(ask, "site")?, &part::<Vec<Letters>>(ask, "only")?))),
            // Only what is in the file already is shown to the site: otherwise it could wait for a key that nobody has.
            "passkeyMake" => {
                let wanted = part::<Wanted>(ask, "wanted")?;
                passkey::can_make(keeper.vault()?, &wanted).map_err(|wrong| match wrong {
                    passkey::Wrong::Exists => Trouble::Exists,
                    passkey::Wrong::Kind => Trouble::Damaged("kind".into()),
                })?;
                let is_proved = keeper.is_proved();
                let (made, undo) = keeper.change(|vault| passkey::make(vault, &wanted, is_proved))?;
                // Something from elsewhere can have come in with the same step, and when the clock there is ahead that one is taken for the later one
                // (merge.rs). The site knows only this one from now on.
                if !passkey::counts(keeper.vault()?, &made.id, &made.credential) {
                    keeper.change(|vault| passkey::bring_back(vault, &made.id, &made.credential))?;
                }
                self.made = Some((self.keeper.opening().into(), undo));
                Ok(json!(made))
            }
            // Whether one that somebody has now would go for it.
            "passkeyPlace" => Ok(json!(passkey::takes_place(keeper.vault()?, &part::<Wanted>(ask, "wanted")?))),
            "passkeyTakeBack" => {
                let (id, credential) = (id()?, part::<Letters>(ask, "credential")?);
                let undo = self.made.take().filter(|(opening, undo)| opening == keeper.opening() && undo.is_for(&id, &credential));
                let (_, undo) = undo.ok_or(Trouble::Unknown)?;
                keeper.change(|vault| json!(passkey::take_back(vault, &undo)))
            }
            "passkeysBefore" => Ok(json!(passkey::before(keeper.vault()?, &id()?))),
            "passkeyBack" => {
                let (id, credential) = (id()?, part::<Letters>(ask, "credential")?);
                keeper.change(|vault| json!(passkey::bring_back(vault, &id, &credential)))
            }
            "passkeySign" => {
                let (site, credential, sum) = (part::<String>(ask, "site")?, part::<Letters>(ask, "credential")?, part::<Letters>(ask, "sum")?);
                let is_proved = keeper.is_proved();
                Ok(json!(passkey::answer(keeper.vault()?, &site, &credential, &sum.0, &part(ask, "more")?, is_proved).ok_or(Trouble::Unknown)?))
            }
            "passkeyRemove" => {
                let (id, bin) = (id()?, part::<String>(ask, "bin")?);
                keeper.change(|vault| json!(passkey::remove(vault, &id, &bin)))
            }
            "fields" => Ok(json!(without_inner(keeper.vault()?.fields(&id()?).ok_or(Trouble::Unknown)?))),
            // Of several at once, for the browser.
            "passwords" => {
                let vault = keeper.vault()?;
                Ok(json!(ids()?
                    .iter()
                    .map(|id| {
                        let fields = vault.fields(id).unwrap_or_default();
                        let value = |name: &str| fields.get(name).map_or(String::new(), |field| field.value.clone());
                        json!({ "user": value(USER), "password": value(PASSWORD) })
                    })
                    .collect::<Vec<_>>()))
            }
            "earlier" => {
                Ok(json!(keeper.vault()?.earlier(&id()?).into_iter().map(|(when, fields)| json!({ "when": when, "fields": without_inner(fields) })).collect::<Vec<_>>()))
            }
            "file" => {
                let bytes = keeper.vault()?.attachment(&id()?, &words(ask, "name")?).ok_or(Trouble::Unknown)?;
                if bytes.len() > LARGEST_FILE {
                    return Err(Trouble::TooLarge);
                }
                Ok(json!(BASE64_STANDARD.encode(&*bytes)))
            }
            "code" => {
                let fields = keeper.vault()?.fields(&id()?).ok_or(Trouble::Unknown)?;
                let codes = fields.get(CODES).and_then(|field| Codes::read(&field.value)).ok_or(Trouble::Unknown)?;
                let (code, left) = codes.at(time::now());
                Ok(json!({ "code": code, "left": left }))
            }
            // The browser never sees it on the way.
            "copy" => {
                let value = Zeroizing::new(match part::<String>(ask, "field")?.as_str() {
                    CODES => {
                        let fields = keeper.vault()?.fields(&id()?).ok_or(Trouble::Unknown)?;
                        fields.get(CODES).and_then(|field| Codes::read(&field.value)).ok_or(Trouble::Unknown)?.at(time::now()).0
                    }
                    name if passkey::is_inner(name) => return Err(Trouble::Unknown),
                    // With `at` one of those before, by its place in the answer to "earlier" and its time. Something can have changed since that answer.
                    name => match part::<Option<usize>>(ask, "at")? {
                        None => keeper.vault()?.fields(&id()?),
                        Some(at) => {
                            let when = part::<i64>(ask, "when")?;
                            keeper.vault()?.earlier(&id()?).into_iter().nth(at).filter(|(time, _)| *time == when).map(|(_, fields)| fields)
                        }
                    }
                    .and_then(|mut fields| fields.remove(name))
                    .ok_or(Trouble::Unknown)?
                    .into_words(),
                });
                Ok(if self.machine.leaves_copying() { json!({ "words": &*value }) } else { json!(self.machine.copy(&value)) })
            }
            "password" => Ok(json!(make::password(&serde_json::from_value::<Wish>(ask.clone()).map_err(|_| Trouble::Unknown)?))),

            "add" => {
                let all = part::<Vec<Change>>(ask, "all")?;
                keeper.change(|vault| json!(all.iter().map(|one| vault.add(one)).collect::<Vec<_>>()))
            }
            // From another program: whatever is here already does not come twice.
            "takeIn" => {
                let all = part::<Vec<Coming>>(ask, "all")?;
                keeper.change(|vault| json!(vault.take_in(&all)))
            }
            "change" => {
                let all = part::<Vec<(String, Change)>>(ask, "all")?;
                keeper.change(|vault| json!(all.iter().filter(|(id, change)| vault.change(id, change)).count()))
            }
            "remove" => {
                let (ids, bin) = (ids()?, part::<String>(ask, "bin")?);
                keeper.change(|vault| json!(ids.iter().filter(|id| vault.remove(id, &bin)).count()))
            }
            "bringBack" => {
                let ids = ids()?;
                keeper.change(|vault| json!(ids.iter().filter(|id| vault.bring_back(id)).count()))
            }
            "erase" => {
                let ids = ids()?;
                keeper.change(|vault| json!(ids.iter().filter(|id| vault.erase(id)).count()))
            }
            "attach" => {
                let (id, name) = (id()?, words(ask, "name")?);
                let bytes = Zeroizing::new(BASE64_STANDARD.decode(words(ask, "bytes")?.as_bytes()).map_err(|_| Trouble::Unknown)?);
                keeper.change(|vault| json!(vault.attach(&id, &name, &bytes)))
            }
            "detach" => {
                let (id, name) = (id()?, words(ask, "name")?);
                keeper.change(|vault| json!(vault.detach(&id, &name)))
            }
            // Everything out of another file of KeePass, with its folders and its history. What has come once does not come twice.
            "bring" => {
                let password = part::<Option<String>>(ask, "password")?.map(Zeroizing::new);
                let key_file = part::<Option<PathBuf>>(ask, "keyFile")?.map(|path| read_file(&path)).transpose()?;
                let key = Composite::from_parts(password.as_ref().map(|words| words.as_str()), key_file.as_deref());
                let mut theirs = Vault::open(&read_file(&part::<PathBuf>(ask, "file")?)?, &key)?;
                let before: HashSet<_> = keeper.vault()?.items().into_iter().map(|item| item.id).collect();
                keeper.change(|vault| {
                    let same = only_new(&vault.file, &mut theirs.file, By::Somebody);
                    merge(&mut vault.file, &theirs.file);
                    let more = vault.fold(&before);
                    let added = vault.items().into_iter().filter(|item| !item.is_gone && !before.contains(&item.id)).map(|item| item.id).collect();
                    json!(Came { added, more, same })
                })
            }
            _ => Err(Trouble::Unknown),
        }
    }

    /// The key of the file, for opening it. Whoever has made a new PIN gets other answers from Windows, and then nobody can use what was kept.
    fn key_from_hello(&mut self) -> Result<Composite, Trouble> {
        let hello = self.keeper.settings.hello.clone().ok_or(Trouble::Unknown)?;
        let key = self.open_with_hello(&hello);
        if key.as_ref().is_err_and(|trouble| *trouble == Trouble::OtherPassword) {
            self.keeper.settings.hello = None;
            self.keeper.keep_settings()?;
            return Err(Trouble::Unknown);
        }
        key
    }

    /// The key of the file, locked with what only Windows Hello can say.
    fn open_with_hello(&self, hello: &Hello) -> Result<Composite, Trouble> {
        let bytes = |words: &str| BASE64_STANDARD.decode(words).map_err(|_| Trouble::Unknown);
        let (question, locked) = (bytes(&hello.question)?, bytes(&hello.locked)?);
        let said = self.machine.hello(&question, false).ok_or(Trouble::Locked)?;
        seal::open(&said, &locked).map(Composite::from_bytes).ok_or(Trouble::OtherPassword)
    }

    /// Asked twice: only a machine that says the same each time can keep the key.
    fn keep_for_hello(&mut self, key: &Composite) -> Result<(), Trouble> {
        let mut question = [0; 32];
        getrandom::fill(&mut question).map_err(|error| Trouble::Disk(error.to_string()))?;
        let first = self.machine.hello(&question, true).ok_or(Trouble::Locked)?;
        let second = self.machine.hello(&question, false).ok_or(Trouble::Locked)?;
        if *first != *second {
            return Err(Trouble::Unknown);
        }
        let locked = seal::lock(&first, key.bytes());
        self.keeper.settings.hello = Some(Hello { question: BASE64_STANDARD.encode(question), locked: BASE64_STANDARD.encode(locked) });
        self.keeper.keep_settings()
    }
}

/// The word for it, and what else there is to say.
pub fn wrong(trouble: &Trouble) -> Value {
    let (name, more) = match trouble {
        Trouble::Locked => ("locked", None),
        Trouble::NoFile => ("noFile", None),
        Trouble::Exists => ("exists", None),
        Trouble::Password => ("password", None),
        Trouble::OtherPassword => ("otherPassword", None),
        Trouble::Stranger => ("stranger", None),
        Trouble::Place => ("place", None),
        Trouble::Damaged(why) => ("damaged", Some(why)),
        Trouble::Newer(why) => ("newer", Some(why)),
        Trouble::TooLarge => ("tooLarge", None),
        Trouble::Disk(why) => ("disk", Some(why)),
        Trouble::Unknown => ("unknown", None),
    };
    json!({ "wrong": name, "why": more })
}

/// A lock around one key: a stream of bytes that is used only once, and a seal around it.
mod seal {
    use crate::kdbx::sha256;
    use chacha20::cipher::{KeyIvInit, StreamCipher};
    use hmac::{Hmac, Mac};
    use sha2::Sha256;
    use subtle::ConstantTimeEq;
    use zeroize::Zeroizing;

    fn seal(key: &[u8], bytes: &[u8]) -> Vec<u8> {
        let key = Zeroizing::new(sha256(&[b"seal", key]));
        <Hmac<Sha256> as Mac>::new_from_slice(&key[..]).expect("any length is a key").chain_update(bytes).finalize().into_bytes().to_vec()
    }

    fn turn(key: &[u8], nonce: &[u8], bytes: &mut [u8]) {
        let key = Zeroizing::new(sha256(&[b"lock", key]));
        chacha20::ChaCha20::new_from_slices(&key[..], nonce).expect("both have the right length").apply_keystream(bytes);
    }

    pub fn lock(key: &[u8; 32], open: &[u8; 32]) -> Vec<u8> {
        let mut all = vec![0; 12];
        getrandom::fill(&mut all).expect("Windows gives no random numbers");
        all.extend(open);
        let (nonce, bytes) = all.split_at_mut(12);
        turn(key, nonce, bytes);
        let seal = seal(key, &all);
        all.extend(seal);
        all
    }

    pub fn open(key: &[u8; 32], all: &[u8]) -> Option<[u8; 32]> {
        let (locked, sealed) = all.split_at_checked(44)?;
        if !bool::from(seal(key, locked).ct_eq(sealed)) {
            return None;
        }
        let mut open: [u8; 32] = locked[12..].try_into().ok()?;
        turn(key, &locked[..12], &mut open);
        Some(open)
    }
}
