//! The tree inside the file. Whatever another program has put there stays in it, also what nothing here knows.

use super::inner::Stream;
use super::{most, Result, Wrong};
use base64::prelude::*;
use quick_xml::events::{BytesStart, Event};
use std::fmt::Write;
use zeroize::{Zeroize, Zeroizing};

#[derive(Clone, PartialEq, Default)]
pub struct Element {
    pub name: String,
    pub attributes: Vec<(String, String)>,
    pub parts: Vec<Part>,
}

#[derive(Clone, PartialEq)]
pub enum Part {
    Element(Element),
    /// Never empty: an element without words has no such part.
    Words(Zeroizing<String>),
}

const PROTECTED: &str = "Protected";
/// No real file comes near this. One that was made to end the program would.
const DEEPEST: usize = 256;

/// XML cannot hold these, not even written as numbers.
fn fits(letter: char) -> bool {
    matches!(letter, '\t' | '\n' | '\r' | '\u{20}'..='\u{D7FF}' | '\u{E000}'..='\u{FFFD}' | '\u{10000}'..)
}

impl Element {
    pub fn new(name: &str) -> Element {
        Element { name: name.into(), ..Element::default() }
    }

    pub fn with(name: &str, words: &str) -> Element {
        let mut new = Element::new(name);
        new.set_text(words);
        new
    }

    /// The words directly in it.
    pub fn text(&self) -> &str {
        match self.parts.first() {
            Some(Part::Words(words)) => words,
            _ => "",
        }
    }

    pub fn set_text(&mut self, words: &str) {
        self.parts.clear();
        let words: String = words.chars().filter(|&letter| fits(letter)).collect();
        if !words.is_empty() {
            self.parts.push(Part::Words(Zeroizing::new(words)));
        }
    }

    pub fn attribute(&self, name: &str) -> Option<&str> {
        self.attributes.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
    }

    pub fn set_attribute(&mut self, name: &str, value: &str) {
        match self.attributes.iter_mut().find(|(key, _)| key == name) {
            Some((_, old)) => *old = value.into(),
            None => self.attributes.push((name.into(), value.into())),
        }
    }

    /// Whether its words are a secret, which gets a lock of its own in the file.
    pub fn is_protected(&self) -> bool {
        self.attribute(PROTECTED).is_some_and(|value| value.eq_ignore_ascii_case("true"))
    }

    pub fn set_protected(&mut self, is: bool) {
        if is {
            self.set_attribute(PROTECTED, "True");
        } else {
            self.attributes.retain(|(name, _)| name != PROTECTED);
        }
    }

    pub fn elements(&self) -> impl DoubleEndedIterator<Item = &Element> {
        self.parts.iter().filter_map(|part| match part {
            Part::Element(one) => Some(one),
            Part::Words(_) => None,
        })
    }

    pub fn elements_mut(&mut self) -> impl DoubleEndedIterator<Item = &mut Element> {
        self.parts.iter_mut().filter_map(|part| match part {
            Part::Element(one) => Some(one),
            Part::Words(_) => None,
        })
    }

    pub fn all<'a>(&'a self, name: &'a str) -> impl DoubleEndedIterator<Item = &'a Element> {
        self.elements().filter(move |one| one.name == name)
    }

    pub fn child(&self, name: &str) -> Option<&Element> {
        self.elements().find(|one| one.name == name)
    }

    /// Makes one if there is none.
    pub fn child_mut(&mut self, name: &str) -> &mut Element {
        if self.child(name).is_none() {
            self.push(Element::new(name));
        }
        self.elements_mut().find(|one| one.name == name).expect("it is there now")
    }

    /// The words of the child with this name.
    pub fn words(&self, name: &str) -> String {
        self.child(name).map_or(String::new(), |one| one.text().into())
    }

    pub fn set(&mut self, name: &str, words: &str) {
        self.child_mut(name).set_text(words);
    }

    pub fn push(&mut self, one: Element) {
        self.parts.push(Part::Element(one));
    }

    /// Takes out all children for which this is true.
    pub fn take(&mut self, which: impl Fn(&Element) -> bool) -> Vec<Element> {
        let (taken, rest) = std::mem::take(&mut self.parts).into_iter().partition(|part| matches!(part, Part::Element(one) if which(one)));
        self.parts = rest;
        Vec::into_iter(taken)
            .filter_map(|part| match part {
                Part::Element(one) => Some(one),
                Part::Words(_) => None,
            })
            .collect()
    }

    /// Whether all of its words together are still no more than such a file has.
    pub(crate) fn weigh(&self) -> Result<()> {
        fn go(one: &Element) -> usize {
            let inside = one.parts.iter().map(|part| match part {
                Part::Element(inside) => go(inside),
                Part::Words(words) => words.len(),
            });
            one.attributes.iter().map(|(name, value)| name.len() + value.len()).sum::<usize>() + inside.sum::<usize>()
        }
        if go(self) > most::WORDS {
            Err(Wrong::TooMuch)
        } else {
            Ok(())
        }
    }

    /// Calls this with it and with everything inside it.
    pub fn walk(&mut self, each: &mut impl FnMut(&mut Element)) {
        each(self);
        self.elements_mut().for_each(|one| one.walk(each));
    }
}

const NO_TREE: Wrong = Wrong::Damaged("the tree in it cannot be read");

/// No program writes more than two or three into one element. Each is compared with all before it, so very many would take hours.
const FEW: usize = 32;

/// Its attributes count as parts of the tree, because they take as much memory.
fn begin(tag: &BytesStart, parts: &mut usize) -> Result<Element> {
    let words = |bytes: &[u8]| std::str::from_utf8(bytes).map(String::from).map_err(|_| NO_TREE);
    let mut new = Element::new(&words(tag.name().as_ref())?);
    for attribute in tag.attributes() {
        let attribute = attribute.map_err(|_| NO_TREE)?;
        *parts += 1;
        if new.attributes.len() == FEW || *parts > most::PARTS {
            return Err(Wrong::TooMuch);
        }
        new.attributes.push((words(attribute.key.as_ref())?, attribute.unescape_value().map_err(|_| NO_TREE)?.into_owned()));
    }
    Ok(new)
}

/// Whatever stands between two elements is only there to make it look tidy. Words are what an element has in it that has nothing else.
fn end(one: &mut Element, stream: &mut Stream) -> Result<()> {
    if one.elements().next().is_some() {
        one.parts.retain(|part| matches!(part, Part::Element(_)));
        return Ok(());
    }
    if one.parts.len() > 1 {
        let whole: Zeroizing<String> = Zeroizing::new(one.parts.iter().map(|part| if let Part::Words(words) = part { words.as_str() } else { "" }).collect());
        one.parts = vec![Part::Words(whole)];
    }
    if one.is_protected() && !one.parts.is_empty() {
        let mut bytes = Zeroizing::new(BASE64_STANDARD.decode(one.text().trim()).map_err(|_| Wrong::Damaged("a password in it cannot be read"))?);
        stream.turn(&mut bytes);
        let words = std::str::from_utf8(&bytes).map_err(|_| Wrong::Damaged("a password in it cannot be read"))?;
        one.set_text(words);
    }
    Ok(())
}

pub fn read_plain(bytes: &[u8]) -> Result<Element> {
    read(bytes, Stream::None)
}

pub(crate) fn read(bytes: &[u8], mut stream: Stream) -> Result<Element> {
    let mut from = quick_xml::Reader::from_reader(bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes));
    let mut open: Vec<Element> = Vec::new();
    let mut place = Vec::new();
    let mut whole = None;
    let (mut count, mut parts) = (0, 0);
    while whole.is_none() {
        // Only what was used: after one long word all of its room would be emptied again before each short one.
        place.as_mut_slice().zeroize();
        place.clear();
        count += 1;
        // Words and ends come between the parts.
        if count > most::PARTS * 4 {
            return Err(Wrong::TooMuch);
        }
        let mut done = None;
        let words = |open: &mut Vec<Element>, words: &str| {
            if let (Some(last), false) = (open.last_mut(), words.is_empty()) {
                last.parts.push(Part::Words(Zeroizing::new(words.into())));
            }
        };
        match from.read_event_into(&mut place).map_err(|_| NO_TREE)? {
            Event::Start(tag) => open.push(begin(&tag, &mut parts)?),
            Event::Empty(tag) => done = Some(begin(&tag, &mut parts)?),
            Event::End(_) => {
                let mut last = open.pop().ok_or(NO_TREE)?;
                end(&mut last, &mut stream)?;
                done = Some(last);
            }
            // The kinds of a new line count as one, except where somebody has written the number of the letter.
            Event::Text(text) => words(&mut open, &std::str::from_utf8(&text).map_err(|_| NO_TREE)?.replace("\r\n", "\n").replace('\r', "\n")),
            Event::CData(text) => words(&mut open, std::str::from_utf8(&text).map_err(|_| NO_TREE)?),
            Event::GeneralRef(name) => {
                let letter = match name.resolve_char_ref().map_err(|_| NO_TREE)? {
                    Some(letter) => Some(letter),
                    None => match &*name {
                        b"lt" => Some('<'),
                        b"gt" => Some('>'),
                        b"amp" => Some('&'),
                        b"quot" => Some('"'),
                        b"apos" => Some('\''),
                        _ => return Err(NO_TREE),
                    },
                };
                let letter = letter.filter(|&letter| fits(letter)).map(String::from).unwrap_or_default();
                words(&mut open, &letter);
            }
            Event::Eof => return Err(NO_TREE),
            _ => {}
        }
        if open.len() > DEEPEST {
            return Err(NO_TREE);
        }
        if let Some(one) = done {
            parts += 1;
            if parts > most::PARTS {
                return Err(Wrong::TooMuch);
            }
            match open.last_mut() {
                Some(around) => around.push(one),
                None => whole = Some(one),
            }
        }
    }
    whole.ok_or(NO_TREE)
}

/// The locked words go into the file in the order in which they stand there, so everything is written from the top to the bottom.
pub(crate) fn write(tree: &Element, mut stream: Stream, out: &mut Vec<u8>) {
    let mut words = Zeroizing::new(String::from("<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?>\n"));
    put(tree, &mut stream, &mut words);
    out.extend(words.as_bytes());
}

fn put(one: &Element, stream: &mut Stream, out: &mut String) {
    let _ = write!(out, "<{}", one.name);
    for (name, value) in &one.attributes {
        let _ = write!(out, " {name}=\"");
        escape(value, out);
        out.push('"');
    }
    if one.parts.is_empty() {
        return out.push_str("/>");
    }
    out.push('>');
    for part in &one.parts {
        match part {
            Part::Element(inside) => put(inside, stream, out),
            Part::Words(words) if one.is_protected() => {
                let mut bytes = Zeroizing::new(words.as_bytes().to_vec());
                stream.turn(&mut bytes);
                BASE64_STANDARD.encode_string(&bytes, out);
            }
            Part::Words(words) => escape(words, out),
        }
    }
    let _ = write!(out, "</{}>", one.name);
}

fn escape(words: &str, out: &mut String) {
    for letter in words.chars() {
        match letter {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            // Without this a reader would take it for the end of a line of another kind.
            '\r' => out.push_str("&#xD;"),
            _ => out.push(letter),
        }
    }
}
