//! Ctrl Shift Space, from anywhere: a small window with everything that somebody keeps, what goes with the program in front first. Enter types it
//! there. The first time it asks whether it is really for this program, because a window can look like any other one.

use super::front::Front;
use super::look::Look;
use super::panel::{self, About, Button, Event, How, Next, Part, Row};
use super::typing::{self, Stopped};
use crate::programs::{self, Program};
use crate::room::Room;
use crate::vault::{Change, Id, Item, Kind, PASSWORD, USER};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::time::Duration;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation};
use zeroize::Zeroizing;

pub struct Words {
    pub title: &'static str,
    search: &'static str,
    nothing: &'static str,
    into: fn(&str) -> String,
    how: &'static str,
    unnamed: &'static str,
    pub locked: [&'static str; 2],
    pub field: &'static str,
    pub unlock: &'static str,
    pub hello: &'static str,
    pub wrong: &'static str,
    /// The browser asks more about it than fits here.
    other: &'static str,
    pub failed: &'static str,
    sure: fn(&str) -> String,
    first_time: fn(&str, &Program) -> String,
    no: &'static str,
    yes: &'static str,
    above: fn(&str) -> [String; 2],
    copy: &'static str,
    /// The last row beside a field (beside.rs).
    pub others: &'static str,
}

const GREEK: Words = Words {
    title: "Κωδικοί",
    search: "Αναζήτηση στους κωδικούς",
    nothing: "Δεν βρέθηκε τίποτα",
    into: |name| format!("Θα γραφτεί στο «{name}»."),
    how: "Enter: όνομα και κωδικός.  Shift Enter: μόνο ο κωδικός.  Ctrl C: αντιγραφή.",
    unnamed: "Χωρίς όνομα",
    locked: ["Οι κωδικοί σας είναι κλειδωμένοι", "Γράψτε τον κύριο κωδικό σας."],
    field: "Κύριος κωδικός",
    unlock: "Ξεκλείδωμα",
    hello: "Με δάχτυλο ή PIN",
    wrong: "Δεν είναι αυτός ο κωδικός.",
    other: "Ο κύριος κωδικός του αρχείου έχει αλλάξει. Ξεκλειδώστε το μία φορά από τον browser.",
    failed: "Δεν έγινε. Δοκιμάστε ξανά.",
    sure: |name| format!("Να γραφτεί στο «{name}»;"),
    first_time: |title, program| {
        let whose = program.publisher.as_ref().map_or_else(|| format!("Κανείς δεν έχει υπογράψει το πρόγραμμα: {}", program.path), |one| format!("Το πρόγραμμα το έχει υπογράψει: {one}."));
        format!("Το «{title}» δεν έχει γραφτεί ξανά εκεί. {whose}")
    },
    no: "Όχι",
    yes: "Ναι, γράψτε το",
    above: |name| [format!("Στο «{name}» δεν μπορούμε να γράψουμε"), "Τρέχει ως διαχειριστής, και τα Windows δεν το επιτρέπουν. Αντιγράψτε τον κωδικό και πατήστε εκεί Ctrl V.".into()],
    copy: "Αντιγραφή",
    others: "Άλλος κωδικός…",
};

const ENGLISH: Words = Words {
    title: "Passwords",
    search: "Search your passwords",
    nothing: "Nothing was found",
    into: |name| format!("It will be typed into “{name}”."),
    how: "Enter: name and password.  Shift Enter: only the password.  Ctrl C: copy.",
    unnamed: "Without a name",
    locked: ["Your passwords are locked", "Type your main password."],
    field: "Main password",
    unlock: "Unlock",
    hello: "With a finger or a PIN",
    wrong: "This is not the password.",
    other: "The main password of the file is another one now. Unlock it once in the browser.",
    failed: "That did not work. Please try again.",
    sure: |name| format!("Type it into “{name}”?"),
    first_time: |title, program| {
        let whose = program.publisher.as_ref().map_or_else(|| format!("Nobody has signed this program: {}", program.path), |one| format!("The program is signed by {one}."));
        format!("“{title}” has never been typed there. {whose}")
    },
    no: "No",
    yes: "Yes, type it",
    above: |name| [format!("We cannot type into “{name}”"), "It runs as an administrator, and Windows does not allow that. Copy the password and press Ctrl V there.".into()],
    copy: "Copy",
    others: "Another password…",
};

pub fn words(room: &Room) -> &'static Words {
    if room.desk().keeper.settings.language.starts_with("el") {
        &GREEK
    } else {
        &ENGLISH
    }
}

/// The numbers of the pictures (scripts/keys.mjs).
pub mod picture {
    pub const KEY: usize = 101;
    pub const LOCK: usize = 102;
    pub const CARD: usize = 103;
    pub const PROGRAM: usize = 104;
    pub const WARNING: usize = 105;
    pub const SSH: usize = 106;
}

const NO: u32 = 1;
const YES: u32 = 2;
const HELLO: u32 = 3;

/// Asks the desk as the browser does, so that everybody else hears of it too.
fn ask(room: &Room, question: &Value) -> Result<Value, String> {
    let line = Zeroizing::new(question.to_string());
    let mut answer: Value = serde_json::from_str(&room.answer(&line)).unwrap_or_default();
    match answer.get("wrong").and_then(Value::as_str) {
        Some(wrong) => Err(wrong.to_string()),
        None => Ok(answer["is"].take()),
    }
}

/// Whose passwords these are, when several people use this browser.
fn whose(room: &Room) -> String {
    let name = room.desk().keeper.settings.name.clone();
    if name.is_empty() {
        name
    } else {
        format!(" ({name})")
    }
}

/// The parts of the question for the main password, for whoever needs the file open.
pub fn lock_parts(room: &Room, note: [&str; 2], wrong: &str) -> Vec<Part> {
    let words = words(room);
    let state = room.desk().state();
    let mut buttons = vec![Button { id: YES, words: words.unlock.into() }];
    if state["hello"]["on"] == true {
        buttons.insert(0, Button { id: HELLO, words: words.hello.into() });
    }
    vec![
        Part::Head { picture: picture::LOCK, title: format!("{}{}", note[0], whose(room)), note: note[1].into() },
        Part::Field { hint: words.field.into(), words: String::new(), is_secret: true },
        Part::Note { words: wrong.into(), is_wrong: true },
        Part::Buttons(buttons),
    ]
}

/// What a press there does. `typed` is what stands in the field. Gives back why it is still locked.
pub fn unlock(room: &Room, button: u32, typed: &str) -> Result<(), String> {
    let words = words(room);
    let say = |wrong: String| {
        match wrong.as_str() {
            "password" => words.wrong,
            "otherPassword" | "stranger" => words.other,
            _ => words.failed,
        }
        .to_string()
    };
    if button == HELLO {
        return ask(room, &json!({ "do": "hello" })).map(drop).map_err(say);
    }
    let open = |password: &str| ask(room, &json!({ "do": "unlock", "password": password }));
    // The six words have no accents, and somebody can type them with some.
    let plain = Zeroizing::new(programs::plainly(typed).split_whitespace().collect::<Vec<_>>().join(" "));
    open(typed).or_else(|wrong| if wrong == "password" && *plain != typed { open(&plain) } else { Err(wrong) }).map(drop).map_err(say)
}

enum State {
    Locked { typed: Zeroizing<String>, wrong: String },
    List { words: String, chosen: usize },
    Sure { item: Box<Item>, how: How },
}

/// What is to be done once the window is gone.
struct Task {
    item: Item,
    how: How,
    is_new: bool,
}

static IS_OPEN: AtomicBool = AtomicBool::new(false);

/// Shows the window for the program that was in front, and does what somebody has chosen. There is never more than one.
pub fn pick(room: &Room, front: Option<Front>) {
    if IS_OPEN.swap(true, Ordering::SeqCst) {
        return;
    }
    let task = choose(room, front.as_ref());
    IS_OPEN.store(false, Ordering::SeqCst);
    if let Some(task) = task {
        carry_out(room, front.as_ref(), task);
    }
}

fn items(room: &Room) -> Vec<Item> {
    room.desk().keeper.vault().map(|vault| vault.items()).unwrap_or_default()
}

fn choose(room: &Room, front: Option<&Front>) -> Option<Task> {
    let words = words(room);
    let is_open = || room.desk().keeper.is_open();
    let first = || State::List { words: String::new(), chosen: 0 };
    let mut state = if is_open() { first() } else { State::Locked { typed: Zeroizing::default(), wrong: String::new() } };
    let mut all = items(room);
    let mut task = None;

    let found = |all: &[Item], words: &str| programs::find(all, words, front.map(|front| &front.program)).into_iter().cloned().collect::<Vec<_>>();
    let draw = |state: &State, all: &[Item]| match state {
        State::Locked { wrong, .. } => lock_parts(room, words.locked, wrong),
        State::List { words: typed, chosen } => {
            let row = |item: &Item| Row {
                picture: if item.kind == Kind::Card { picture::CARD } else { picture::KEY },
                title: [item.title.as_str(), item.sites.first().map_or("", String::as_str), words.unnamed].into_iter().find(|name| !name.is_empty()).unwrap_or_default().into(),
                note: item.user.clone(),
            };
            let into = front.map_or(String::new(), |front| (words.into)(&front.program.name) + &whose(room) + "\n") + words.how;
            vec![
                Part::Field { hint: words.search.into(), words: typed.clone(), is_secret: false },
                Part::List { rows: found(all, typed).iter().map(row).collect(), chosen: *chosen, none: words.nothing.into() },
                Part::Note { words: into, is_wrong: false },
            ]
        }
        State::Sure { item, .. } => {
            let Some(front) = front else { return vec![] };
            let (head, yes) = if front.is_above {
                let [title, note] = (words.above)(&front.program.name);
                (Part::Head { picture: picture::WARNING, title, note }, words.copy)
            } else {
                let note = (words.first_time)(&item.title, &front.program);
                (Part::Head { picture: picture::PROGRAM, title: (words.sure)(&front.program.name), note }, words.yes)
            };
            vec![head, Part::Buttons(vec![Button { id: NO, words: words.no.into() }, Button { id: YES, words: yes.into() }])]
        }
    };

    let after = |done: Result<(), String>, state: &mut State, all: &mut Vec<Item>| match done {
        Ok(()) => {
            *all = items(room);
            *state = first();
        }
        Err(why) => *state = State::Locked { typed: Zeroizing::default(), wrong: why },
    };

    let look = Look::now();
    let about = About { title: words.title, beside: front.map(Front::window), is_menu: true, look };
    let parts = draw(&state, &all);
    let result = panel::show(&about, parts, |event| {
        match (&mut state, event) {
            (_, Event::Left) | (State::Sure { .. }, Event::Pressed(NO)) => return Next::End,
            (State::Locked { typed, .. }, Event::Typed(words)) => {
                *typed = Zeroizing::new(words);
                return Next::Stay;
            }
            (State::Locked { .. }, Event::Pressed(HELLO)) => return Next::Away(Box::new(|| unlock(room, HELLO, ""))),
            (State::Locked { typed, .. }, Event::Pressed(button)) => {
                let done = unlock(room, button, typed);
                after(done, &mut state, &mut all);
            }
            (State::Locked { .. }, Event::Done(done)) => after(done, &mut state, &mut all),
            (State::List { words, chosen }, Event::Typed(typed)) => {
                *words = typed;
                *chosen = 0;
            }
            (State::List { words, .. }, Event::Taken(at, how)) => {
                let Some(item) = found(&all, words).into_iter().nth(at) else { return Next::Stay };
                let is_known = front.is_some_and(|front| !front.is_above && programs::is_for(&item, &front.program));
                if how == How::Copy || front.is_none() || is_known {
                    let how = if front.is_none() { How::Copy } else { how };
                    task = Some(Task { item, how, is_new: false });
                    return Next::End;
                }
                state = State::Sure { item: Box::new(item), how };
            }
            (State::Sure { item, how }, Event::Pressed(YES)) => {
                let is_above = front.is_some_and(|front| front.is_above);
                task = Some(Task { item: (**item).clone(), how: if is_above { How::Copy } else { *how }, is_new: !is_above });
                return Next::End;
            }
            _ => return Next::Stay,
        }
        Next::Show(draw(&state, &all))
    });
    result.inspect_err(|error| eprintln!("The window for choosing: {error}")).ok()?;
    task
}

/// The field for a card, and for everything else.
fn secret_of(item: &Item) -> &'static str {
    if item.kind == Kind::Card {
        "Number"
    } else {
        PASSWORD
    }
}

/// Types it into a program of which somebody has said before that it is for that one.
pub fn type_known(room: &Room, front: &Front, item: Item) {
    carry_out(room, Some(front), Task { item, how: How::First, is_new: false });
}

fn carry_out(room: &Room, front: Option<&Front>, task: Task) {
    let Task { item, how, is_new } = task;
    let secret = secret_of(&item);
    let Some(front) = front.filter(|_| how != How::Copy) else {
        let _ = ask(room, &json!({ "do": "copy", "id": item.id, "field": secret }));
        return;
    };
    if is_new {
        remember(room, &item.id, &front.program);
    }
    let Some(fields) = room.desk().keeper.vault().ok().and_then(|vault| vault.fields(&item.id)) else { return };
    let value = |name: &str| Zeroizing::new(fields.get(name).map_or(String::new(), |field| field.value.clone()));
    let (user, password) = (value(USER), value(secret));
    let words = match how {
        How::Second => password.clone(),
        _ if item.kind == Kind::Card || user.is_empty() || is_in_password_field() => password.clone(),
        _ => Zeroizing::new(format!("{}\t{}", *user, *password)),
    };
    if let Err(why @ (Stopped::Away | Stopped::Refused)) = typing::write(&words, front) {
        eprintln!("It was not typed to the end: {why:?}");
    }
}

/// From now on nobody is asked again about these two.
fn remember(room: &Room, id: &Id, program: &Program) {
    let Some(mut ours) = items(room).into_iter().find(|item| item.id == *id).map(|item| item.ours) else { return };
    ours.programs.push(serde_json::to_value(program).expect("it is only words"));
    let change = Change { ours: Some(ours), ..Default::default() };
    if room.desk().keeper.change(|vault| vault.change(id, &change)).is_ok() {
        room.tell();
    }
}

/// Whether the keyboard is in a field for a password already, as far as that program says so. One that does not answer at once is not waited for.
fn is_in_password_field() -> bool {
    let (tell, hear) = channel();
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let look = || -> windows::core::Result<bool> {
            let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
            Ok(automation.GetFocusedElement()?.CurrentIsPassword()?.as_bool())
        };
        let _ = tell.send(look().unwrap_or(false));
    });
    hear.recv_timeout(Duration::from_millis(400)).unwrap_or(false)
}
