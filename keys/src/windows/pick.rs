//! Ctrl Shift Space, from anywhere: a small window with everything that somebody keeps, what goes with the program in front first. Enter types it
//! there. The first time it asks whether it is really for this program, because a window can look like any other one.

use super::beside::Typing;
use super::field::{field_of, told_by, Field, Page, INSIDE};
use super::front::Front;
use super::look::Look;
use super::panel::{self, About, Button, Event, How, Next, Part, Row};
use super::typing::{self, Stopped};
use crate::otp::Codes;
use crate::programs::{self, tidy, Program, Shows};
use crate::room::Room;
use crate::time;
use crate::vault::{Change, Item, Kind, CODES, PASSWORD, USER};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

pub struct Words {
    pub title: &'static str,
    search: &'static str,
    nothing: &'static str,
    into: fn(&str) -> String,
    how: &'static str,
    /// As long as one of those that were found has them.
    code: &'static str,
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
    /// The program shows a page, and for this one it is, or it is for another one, or nobody knows.
    page: fn(&str, &str) -> String,
    other_page: fn(&str, &str, &str) -> String,
    some_page: fn(&str, &str) -> String,
    /// It stands inside of another one.
    framed: fn(&str, &str) -> String,
    /// Nobody can see what the program shows.
    unseen: fn(&str, &str) -> String,
    /// Somebody has to look by themselves where it goes.
    pages: fn(&str, &str) -> String,
    others: fn(&str, &str) -> String,
    no: &'static str,
    yes: &'static str,
    above: fn(&str) -> [String; 2],
    browser: fn(&str) -> [String; 2],
    odd: [&'static str; 2],
    copy: &'static str,
    /// The last row beside a field (beside.rs).
    pub another: &'static str,
}

const GREEK: Words = Words {
    title: "Κωδικοί",
    search: "Αναζήτηση στους κωδικούς",
    nothing: "Δεν βρέθηκε τίποτα",
    into: |name| format!("Θα γραφτεί στο «{name}»."),
    how: "Enter: όνομα και κωδικός.  Shift Enter: μόνο ο κωδικός.  Ctrl C: αντιγραφή.",
    code: "  Ctrl Enter: κωδικός μίας χρήσης.",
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
    page: |title, page| format!("Εκεί είναι ανοιχτή η σελίδα {page}, και το «{title}» είναι για αυτήν."),
    other_page: |title, page, site| format!("Εκεί είναι ανοιχτή η σελίδα {page}, αλλά το «{title}» είναι για το {site}. Αν δεν την ξέρετε, πατήστε «Όχι»."),
    some_page: |title, page| format!("Εκεί είναι ανοιχτή η σελίδα {page}. Είναι αυτή για το «{title}»;"),
    framed: |page, around| format!("Εκεί είναι ανοιχτή η σελίδα {page}, αλλά μέσα σε άλλη: {around}. Αυτή μπορεί να πάρει ό,τι γράφεται. Αν δεν τις ξέρετε και τις δύο, πατήστε «Όχι»."),
    unseen: |title, name| format!("Δεν βλέπουμε τι είναι ανοιχτό τώρα στο «{name}». Κοιτάξτε πρώτα αν είναι εκεί που πρέπει να γραφτεί το «{title}»."),
    pages: |title, site| {
        let own = if site.is_empty() { format!("Είναι αυτή για το «{title}»;") } else { format!("Το «{title}» είναι για το {site}.") };
        format!("Δεν βλέπουμε ποια σελίδα είναι ανοιχτή εκεί. Κοιτάξτε πρώτα τη διεύθυνσή της. {own}")
    },
    others: |title, name| format!("Το «{name}» δείχνει προγράμματα άλλων, και δεν βλέπουμε ποιο είναι αυτό τώρα. Είναι σίγουρα εκείνο για το «{title}»;"),
    no: "Όχι",
    yes: "Ναι, γράψτε το",
    above: |name| [format!("Στο «{name}» δεν μπορούμε να γράψουμε"), "Τρέχει ως διαχειριστής, και τα Windows δεν το επιτρέπουν. Αντιγράψτε τον κωδικό και πατήστε εκεί Ctrl V.".into()],
    browser: |name| [format!("Στις σελίδες του {name} γράφει ο ίδιος"), "Πατήστε στο πεδίο της σελίδας, και θα σας προτείνει ό,τι έχετε για αυτήν. Αν δεν προτείνει τίποτα, ίσως δεν είναι η σελίδα που νομίζετε.".into()],
    odd: ["Αυτός δεν μπορεί να γραφτεί εκεί", "Έχει μέσα σημάδια που θα ήταν σαν να πατάτε Enter ή Tab. Μπορείτε όμως να τον αντιγράψετε."],
    copy: "Αντιγραφή",
    another: "Άλλος κωδικός…",
};

const ENGLISH: Words = Words {
    title: "Passwords",
    search: "Search your passwords",
    nothing: "Nothing was found",
    into: |name| format!("It will be typed into “{name}”."),
    how: "Enter: name and password.  Shift Enter: only the password.  Ctrl C: copy.",
    code: "  Ctrl Enter: one-time code.",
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
    page: |title, page| format!("The page {page} is open there, and “{title}” is for that one."),
    other_page: |title, page, site| format!("The page {page} is open there, but “{title}” is for {site}. If you do not know that page, press “No”."),
    some_page: |title, page| format!("The page {page} is open there. Is it the one for “{title}”?"),
    framed: |page, around| format!("The page {page} is open there, but inside of another one: {around}. That one can take whatever is typed. If you do not know both of them, press “No”."),
    unseen: |title, name| format!("We cannot see what is open in “{name}” right now. Look first whether that is where “{title}” belongs."),
    pages: |title, site| {
        let own = if site.is_empty() { format!("Is it the one for “{title}”?") } else { format!("“{title}” is for {site}.") };
        format!("We cannot see which page is open there. Look at its address first. {own}")
    },
    others: |title, name| format!("“{name}” shows programs of others, and we cannot see which one this is now. Are you sure that it is the one for “{title}”?"),
    no: "No",
    yes: "Yes, type it",
    above: |name| [format!("We cannot type into “{name}”"), "It runs as an administrator, and Windows does not allow that. Copy the password and press Ctrl V there.".into()],
    browser: |name| [format!("{name} fills in its pages by itself"), "Press into the field of the page, and it suggests what you have for that one. If it suggests nothing, this may not be the page that you think it is.".into()],
    odd: ["This one cannot be typed there", "There are signs in it that would count as Enter or Tab. But you can copy it."],
    copy: "Copy",
    another: "Another password…",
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
    Sure { item: Box<Item>, how: How, why: Why },
}

/// Why it is not typed at once.
#[derive(Clone, Copy, PartialEq)]
enum Why {
    /// Never before into this program.
    New,
    /// The program is known, but it shows a page for which this one never was, or nobody can see what it shows.
    Page,
    /// It shows any page.
    Pages,
    Others,
    /// It is not typed at all, and can only be copied.
    Above,
    Browser,
    Odd,
}

impl Why {
    fn is_typed(self) -> bool {
        matches!(self, Why::New | Why::Page | Why::Pages | Why::Others)
    }

    /// Whether a yes counts for the next time, too.
    fn is_kept(self) -> bool {
        matches!(self, Why::New | Why::Page)
    }

    fn of(item: &Item, front: &Front, page: &Page, is_odd: bool) -> Option<Why> {
        match front.program.shows {
            _ if front.is_above => Some(Why::Above),
            Shows::Browser => Some(Why::Browser),
            _ if is_odd => Some(Why::Odd),
            Shows::Pages => Some(Why::Pages),
            Shows::Others => Some(Why::Others),
            Shows::Itself if is_known(item, &front.program, page) => None,
            Shows::Itself if *page != Page::Own && programs::is_for(item, &front.program) => Some(Why::Page),
            Shows::Itself => Some(Why::New),
        }
    }
}

/// Whether somebody has said before that this one may go there.
pub fn is_known(item: &Item, program: &Program, page: &Page) -> bool {
    match page {
        Page::Own => programs::is_known_place(item, program, None),
        Page::Of(page) => programs::is_known_place(item, program, Some(page)),
        Page::Unknown => false,
    }
}

/// How a page is called in a question, or several of them. Whose it is stands at the end of its name, so a long one loses its beginning.
fn called(pages: &str) -> String {
    let short = |name: &str| {
        let host = name.trim_start_matches("https://");
        tidy(host.char_indices().rev().nth(79).map_or(host, |(at, _)| &host[at..]))
    };
    pages.split(INSIDE).map(short).collect::<Vec<_>>().join(", ")
}

/// What is to be done once the window is gone.
struct Task {
    item: Item,
    how: How,
    is_new: bool,
    /// Which page was open there when somebody said so.
    page: Page,
    /// The very field beside which they have pressed.
    field: Option<Field>,
}

static IS_OPEN: AtomicBool = AtomicBool::new(false);

/// So long a program may take to say which page it shows, before our window opens and before something is typed there.
const SOON: Duration = Duration::from_millis(300);
const WAIT: Duration = Duration::from_millis(500);

/// Our own browser is never typed into, and nobody may ask one with more rights.
fn page_of(front: &Front) -> Page {
    if front.is_above || front.program.shows == Shows::Browser {
        return Page::Unknown;
    }
    told_by(front, SOON).map_or(Page::Unknown, |field| field.page)
}

/// Shows the window for the program that was in front, and does what somebody has chosen. There is never more than one.
pub fn pick(room: &Room, front: Option<Front>) {
    // As long as the keyboard is still there.
    let mut page = front.as_ref().map_or(Page::Unknown, page_of);
    let mut again = None;
    loop {
        if IS_OPEN.swap(true, Ordering::SeqCst) {
            return;
        }
        let task = choose(room, front.as_ref(), &page, again.take());
        IS_OPEN.store(false, Ordering::SeqCst);
        let Some(task) = task else { return };
        // Another page is there by now than the one that they have said yes to, or the program has only now said which one.
        let Some((item, how, other)) = carry_out(room, front.as_ref(), task) else { return };
        page = other;
        again = Some((item, how));
    }
}

fn items(room: &Room) -> Vec<Item> {
    room.desk().keeper.vault().map(|vault| vault.items()).unwrap_or_default()
}

/// `again` is what somebody has chosen a moment ago, when only the question about it is left.
fn choose(room: &Room, front: Option<&Front>, page: &Page, again: Option<(Item, How)>) -> Option<Task> {
    let words = words(room);
    let is_open = || room.desk().keeper.is_open();
    let first = || State::List { words: String::new(), chosen: 0 };
    let why_of = |item: &Item, how: How| front.filter(|_| !is_copied(how)).and_then(|front| Why::of(item, front, page, is_odd(room, item)));
    let of = |item: Item, how: How, is_new: bool| Task { item, how, is_new, page: page.clone(), field: None };
    let mut state = match again.map(|(item, how)| (why_of(&item, how), item, how)) {
        Some((None, item, how)) => return Some(of(item, how, false)),
        Some((Some(why), item, how)) => State::Sure { item: Box::new(item), how, why },
        None if is_open() => first(),
        None => State::Locked { typed: Zeroizing::default(), wrong: String::new() },
    };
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
            let these = found(all, typed);
            let code = if these.iter().any(has_code) { words.code } else { "" };
            let into = front.map_or(String::new(), |front| (words.into)(&front.program.name) + &whose(room) + "\n") + words.how + code;
            vec![
                Part::Field { hint: words.search.into(), words: typed.clone(), is_secret: false },
                Part::List { rows: these.iter().map(row).collect(), chosen: *chosen, none: words.nothing.into() },
                Part::Note { words: into, is_wrong: false },
            ]
        }
        State::Sure { item, why, .. } => {
            let Some(front) = front else { return vec![] };
            let name = &front.program.name;
            let site = item.sites.first().map_or("", String::as_str).trim_start_matches("https://").trim_end_matches('/');
            let about_page = match page {
                Page::Of(page) => Some(match (page.split_once(INSIDE), site) {
                    (Some((page, around)), _) => (words.framed)(&called(page), &called(around)),
                    _ if programs::is_for_page(item, page) => (words.page)(&item.title, &called(page)),
                    (_, "") => (words.some_page)(&item.title, &called(page)),
                    (_, site) => (words.other_page)(&item.title, &called(page), site),
                }),
                Page::Unknown if *why == Why::Pages => Some((words.pages)(&item.title, site)),
                Page::Unknown => Some((words.unseen)(&item.title, name)),
                Page::Own => None,
            };
            let [title, note] = match why {
                Why::New => [(words.sure)(name), [Some((words.first_time)(&item.title, &front.program)), about_page].into_iter().flatten().collect::<Vec<_>>().join(" ")],
                Why::Page | Why::Pages => [(words.sure)(name), about_page.unwrap_or_else(|| (words.unseen)(&item.title, name))],
                Why::Others => [(words.sure)(name), (words.others)(&item.title, name)],
                Why::Above => (words.above)(name),
                Why::Browser => (words.browser)(name),
                Why::Odd => words.odd.map(String::from),
            };
            let (picture, yes) = if why.is_typed() { (picture::PROGRAM, words.yes) } else { (picture::WARNING, words.copy) };
            vec![Part::Head { picture, title, note }, Part::Buttons(vec![Button { id: NO, words: words.no.into() }, Button { id: YES, words: yes.into() }])]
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
    let about = About { title: words.title, beside: front.map(Front::window), is_menu: true, look, is_over: None };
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
                let Some(item) = found(&all, words).into_iter().nth(at).filter(|item| how != How::Code || has_code(item)) else { return Next::Stay };
                let Some(why) = why_of(&item, how) else {
                    task = Some(of(item, if front.is_none() { copied(how) } else { how }, false));
                    return Next::End;
                };
                state = State::Sure { item: Box::new(item), how, why };
            }
            (State::Sure { item, how, why }, Event::Pressed(YES)) => {
                task = Some(of((**item).clone(), if why.is_typed() { *how } else { copied(*how) }, why.is_kept()));
                return Next::End;
            }
            _ => return Next::Stay,
        }
        Next::Show(draw(&state, &all))
    });
    result.inspect_err(|error| eprintln!("The window for choosing: {error}")).ok()?;
    task
}

fn is_copied(how: How) -> bool {
    matches!(how, How::Copy | How::CopyCode)
}

/// The same thing for the clipboard, where nothing can be typed.
fn copied(how: How) -> How {
    if matches!(how, How::Code | How::CopyCode) {
        How::CopyCode
    } else {
        How::Copy
    }
}

fn has_code(item: &Item) -> bool {
    item.has.iter().any(|name| name == CODES)
}

/// The field for a card, and for everything else.
fn secret_of(item: &Item) -> &'static str {
    if item.kind == Kind::Card {
        "Number"
    } else {
        PASSWORD
    }
}

/// Whether its name or its password has something in it that would not be a letter there but a press on Enter. A file from somebody else can bring
/// that along, and in a terminal it would run what stands before it.
fn is_odd(room: &Room, item: &Item) -> bool {
    let fields = room.desk().keeper.vault().ok().and_then(|vault| vault.fields(&item.id)).unwrap_or_default();
    [USER, secret_of(item)].into_iter().filter_map(|name| fields.get(name)).any(|field| field.value.chars().any(char::is_control))
}

/// Types it into a program of which somebody has said before that it is for that one, and into this very field.
pub fn type_known(room: &Room, front: &Front, item: Item, field: Field) {
    if Why::of(&item, front, &field.page, is_odd(room, &item)).is_none() {
        carry_out(room, Some(front), Task { item, how: How::First, is_new: false, page: field.page.clone(), field: Some(field) });
    }
}

/// Gives back what somebody has to be asked once more, and which page is there now.
fn carry_out(room: &Room, front: Option<&Front>, task: Task) -> Option<(Item, How, Page)> {
    let Task { item, how, is_new, page, field: beside } = task;
    let secret = secret_of(&item);
    let Some(front) = front.filter(|_| !is_copied(how)) else {
        let _ = ask(room, &json!({ "do": "copy", "id": item.id, "field": if copied(how) == How::CopyCode { CODES } else { secret } }));
        return None;
    };
    if is_new {
        remember(room, &item, &front.program, &page);
    }
    let fields = room.desk().keeper.vault().ok().and_then(|vault| vault.fields(&item.id))?;
    let value = |name: &str| Zeroizing::new(fields.get(name).map_or(String::new(), |field| field.value.clone()));
    let (user, password) = match how {
        // What stands there in this very second.
        How::Code => (Zeroizing::default(), Zeroizing::new(Codes::read(&value(CODES))?.at(time::now()).0)),
        _ => (value(USER), value(secret)),
    };
    let mut now_typing = Typing::into(front);
    if let Err(why) = typing::go_to(front) {
        eprintln!("Nothing was typed: {why:?}");
        return None;
    }
    // Only now its fields can be asked, and not those of some other program.
    let field = told_by(front, WAIT);
    if beside.is_some_and(|beside| !field.as_ref().is_some_and(|field| field.is(&beside))) {
        return None;
    }
    let now = field.as_ref().map_or(Page::Unknown, |field| field.page.clone());
    let known = items(room).into_iter().find(|one| one.id == item.id).unwrap_or(item.clone());
    if now != page && Why::of(&known, front, &now, false).is_some() {
        return Some((known, how, now));
    }
    let is_in_password = field.as_ref().is_some_and(|field| field.is_password);
    let is_alone = how == How::Second || item.kind == Kind::Card || user.is_empty() || is_in_password;
    now_typing.fields.extend(field);
    let typed = if is_alone {
        typing::write(&password, front)
    } else {
        typing::write(&format!("{}\t", *user), front).and_then(|()| next(front, &now)).and_then(|second| {
            now_typing.fields.extend(second);
            typing::write(&password, front)
        })
    };
    if let Err(why) = typed {
        eprintln!("It was not typed to the end: {why:?}");
    }
    None
}

/// The field for the password, once the keyboard is there after the name and the Tab. The page can have gone on meanwhile, the one around it can have
/// taken the keyboard, or only the button for going on comes next. A program that has said nothing until now says nothing about this either.
fn next(front: &Front, page: &Page) -> Result<Option<Field>, Stopped> {
    let end = Instant::now() + WAIT;
    loop {
        let left = end.saturating_duration_since(Instant::now());
        match field_of(front, left, false) {
            Some(field) if field.page == *page && (field.is_password || *page == Page::Unknown) => return Ok(Some(field)),
            None if *page == Page::Unknown => return Ok(None),
            _ if left.is_zero() => return Err(Stopped::Elsewhere),
            _ => std::thread::sleep(Duration::from_millis(40).min(left)),
        }
    }
}

/// From now on nobody is asked again about these two, and about this page in that program.
fn remember(room: &Room, item: &Item, program: &Program, page: &Page) {
    let id = &item.id;
    let Some(mut ours) = items(room).into_iter().find(|item| item.id == *id).map(|item| item.ours) else { return };
    let page = match page {
        Page::Own => None,
        Page::Of(page) => Some(page.clone()),
        Page::Unknown => Some(programs::UNSEEN.into()),
    };
    let program = serde_json::to_value(Program { page, ..program.clone() }).expect("it is only words");
    if ours.programs.contains(&program) {
        return;
    }
    ours.programs.push(program);
    let change = Change { ours: Some(ours), ..Default::default() };
    if room.desk().keeper.change(|vault| vault.change(id, &change)).is_ok() {
        room.tell();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::{Field, Ours, Vault};

    #[test]
    fn it_is_typed_without_a_question_only_where_that_was_said_before() {
        let steam = Program { name: "Steam".into(), file: "steam.exe".into(), publisher: Some("Valve Corp.".into()), path: "C:\\Steam\\steam.exe".into(), ..Default::default() };
        let mut vault = Vault::new("a");
        let known = serde_json::to_value(&steam).unwrap();
        vault.add(&Change {
            fields: [(USER.to_string(), Field { value: "maria".into(), is_secret: false })].into(),
            // Somebody has said once that it is for the browser, too, before that was no longer possible.
            ours: Some(Ours { programs: vec![known, serde_json::json!({ "file": "chrome.exe", "publisher": "Google LLC", "path": "C:\\Chrome\\chrome.exe" })], ..Default::default() }),
            ..Default::default()
        });
        let item = vault.items().remove(0);
        let of = |program: &Program, is_above: bool, is_odd: bool| Why::of(&item, &Front::like(program.clone(), is_above), &Page::Own, is_odd);
        let other = Program { publisher: Some("Somebody".into()), ..steam.clone() };
        let shows = |shows: Shows| Program { file: "chrome.exe".into(), publisher: Some("Google LLC".into()), path: "C:\\Chrome\\chrome.exe".into(), shows, ..Default::default() };
        assert!(of(&steam, false, false).is_none());
        assert!(of(&other, false, false) == Some(Why::New));
        assert!(of(&steam, true, false) == Some(Why::Above));
        assert!(of(&steam, false, true) == Some(Why::Odd));
        assert!(of(&shows(Shows::Pages), false, false) == Some(Why::Pages));
        assert!(of(&shows(Shows::Others), false, false) == Some(Why::Others));
        assert!(of(&shows(Shows::Browser), false, false) == Some(Why::Browser));
        // A page of somebody else in the window of a program that is known.
        let on = |page: Page| Why::of(&item, &Front::like(steam.clone(), false), &page, false);
        assert!(on(Page::Own).is_none() && on(Page::Unknown) == Some(Why::Page) && on(Page::Of("https://evil.test".into())) == Some(Why::Page));
        // The end of a name says whose it is.
        let name = called(&format!("https://steam.test.{}evil.test{INSIDE}http://evil.test", "sign-in.".repeat(40)));
        assert!(name.ends_with("sign-in.evil.test, http://evil.test") && name.chars().count() < 110, "{name}");
        for (why, is_typed) in [(Why::New, true), (Why::Page, true), (Why::Pages, true), (Why::Others, true), (Why::Above, false), (Why::Browser, false), (Why::Odd, false)] {
            assert_eq!(why.is_typed(), is_typed);
        }
    }
}
