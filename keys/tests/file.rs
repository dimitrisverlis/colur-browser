//! The locked file: everything that goes in comes out again, also what nobody here knows, and nothing that is wrong with it goes unnoticed.

use keys::kdbx::{Binary, Cipher, Composite, Dictionary, Element, File, Kdf, Value, Wrong};
use zeroize::Zeroizing;

/// As little work as there can be, so that thousands of files can be opened in a test.
fn quick() -> Kdf {
    Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] }
}

fn secret(name: &str, words: &str) -> Element {
    let mut value = Element::with("Value", words);
    value.set_protected(true);
    let mut string = Element::with("Key", name);
    string = {
        let mut around = Element::new("String");
        around.push(string);
        around
    };
    string.push(value);
    string
}

const ODD: &str = "κωδικός <&>\" 'ένα'\r\nδύο\ttρία 🔑 ]]> \u{FFFD}";

fn sample() -> File {
    let mut tree = Element::new("KeePassFile");
    let mut meta = Element::new("Meta");
    meta.push(Element::with("Generator", "Somebody else"));
    let mut strange = Element::with("FromTheFuture", "stays");
    strange.set_attribute("Note", "a \"b\" <c> & d");
    meta.push(strange);
    tree.push(meta);
    let mut group = Element::new("Group");
    for number in 0..40 {
        let mut entry = Element::new("Entry");
        entry.push(secret("Password", &format!("{ODD} {number}")));
        entry.push(secret("Empty", ""));
        entry.push(Element::with("Notes", "  spaces at both ends  "));
        group.push(entry);
    }
    let mut root = Element::new("Root");
    root.push(group);
    tree.push(root);
    File {
        version: (4, 1),
        cipher: Cipher::Aes,
        is_packed: true,
        kdf: quick(),
        public: Some(Dictionary(vec![("theirs".into(), Value::Words("open".into())), ("number".into(), Value::I64(-7)), ("yes".into(), Value::Bool(true))])),
        binaries: vec![Binary { is_secret: true, bytes: Zeroizing::new((0..=255).collect()) }, Binary { is_secret: false, bytes: Zeroizing::new(vec![]) }],
        tree,
    }
}

fn open(bytes: &[u8], password: &str) -> Result<File, Wrong> {
    File::open(bytes, &Composite::from_password(password))
}

#[test]
fn all_of_it_comes_back_whatever_locks_it() {
    let key = Composite::from_password("αχλάδια");
    for cipher in [Cipher::Aes, Cipher::ChaCha20, Cipher::Twofish] {
        for is_packed in [true, false] {
            for kdf in [quick(), Kdf::Aes { rounds: 3, salt: vec![] }] {
                let file = File { cipher, is_packed, kdf, ..sample() };
                let bytes = file.write(&key).unwrap();
                let back = open(&bytes, "αχλάδια").unwrap();
                assert!(back.tree == file.tree);
                assert!(back.binaries == file.binaries);
                assert_eq!((back.version, back.cipher, back.is_packed, back.public), (file.version, cipher, is_packed, file.public.clone()));
                assert_ne!(bytes, file.write(&key).unwrap(), "each time it is locked anew");
            }
        }
    }
}

#[test]
fn a_file_larger_than_one_piece_comes_back() {
    let mut file = File { is_packed: false, ..sample() };
    file.binaries[1].bytes = Zeroizing::new((0..3_500_000_u32).map(|number| (number * 31) as u8).collect());
    let bytes = file.write(&Composite::from_password("a")).unwrap();
    assert!(open(&bytes, "a").unwrap().binaries == file.binaries);
}

#[test]
fn nothing_of_it_can_be_read_from_outside() {
    let file = File { is_packed: false, ..sample() };
    let bytes = file.write(&Composite::from_password("a")).unwrap();
    for words in ["Password", "Somebody", "stays"] {
        assert!(!bytes.windows(words.len()).any(|part| part == words.as_bytes()));
    }
}

#[test]
fn a_wrong_password_is_told_apart_from_a_damaged_file() {
    let bytes = sample().write(&Composite::from_password("a")).unwrap();
    assert_eq!(open(&bytes, "b").err(), Some(Wrong::Key));
    assert_eq!(open(b"<html>", "a").err(), Some(Wrong::NotOne));
    assert_eq!(open(&[], "a").err(), Some(Wrong::NotOne));
}

#[test]
fn every_change_and_every_cut_is_noticed() {
    let mut file = sample();
    if let Some(root) = file.tree.elements_mut().last() {
        root.elements_mut().for_each(|group| group.parts.truncate(2));
    }
    let bytes = file.write(&Composite::from_password("a")).unwrap();
    for at in 0..bytes.len() {
        let mut other = bytes.clone();
        other[at] ^= 1 << (at % 8);
        // Only how much work it takes can make this slow, and then the file asks for more than anybody has.
        assert!(open(&other, "a").is_err(), "a change at {at} of {}", bytes.len());
    }
    for length in 0..bytes.len() {
        assert!(open(&bytes[..length], "a").is_err(), "cut at {length}");
    }
}

#[test]
fn what_no_file_can_hold_is_left_out_before() {
    let mut file = sample();
    file.tree.set("Odd", "a\u{0}b\u{1B}c\u{FFFF}");
    let bytes = file.write(&Composite::from_password("a")).unwrap();
    let back = open(&bytes, "a").unwrap();
    assert_eq!(back.tree.words("Odd"), "abc");
    assert!(back.tree == file.tree);
}

#[test]
fn a_key_file_of_each_kind_opens_it() {
    let raw = [7_u8; 32];
    let hex: String = raw.iter().map(|byte| format!("{byte:02x}")).collect();
    let old = format!(
        "<?xml version=\"1.0\"?><KeyFile><Meta><Version>1.00</Version></Meta><Key><Data>{}</Data></Key></KeyFile>",
        base64::Engine::encode(&base64::prelude::BASE64_STANDARD, raw)
    );
    let new = format!("<KeyFile><Meta><Version>2.0</Version></Meta><Key><Data Hash=\"x\">\n  {} {}\n</Data></Key></KeyFile>", &hex[..30], &hex[30..]);
    let first = Composite::from_parts(Some("a"), Some(&raw));
    for file in [hex.as_bytes(), old.as_bytes(), new.as_bytes()] {
        assert!(Composite::from_parts(Some("a"), Some(file)).is(&first));
    }
    assert!(!Composite::from_parts(Some("a"), None).is(&first));
    assert!(!Composite::from_parts(None, Some(&raw)).is(&first));
    assert!(!Composite::from_parts(Some("a"), Some(b"any other file")).is(&first));
}
