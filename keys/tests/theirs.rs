//! Files that other programs have written, also of the time before KDBX 4: we read in them what KeePassXC reads, and lose nothing of it.

use keys::kdbx::{read_plain, Composite, Element, File, Wrong};
use std::path::PathBuf;
use std::process::Command;

fn place(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/files").join(name)
}

const PASSWORD: &str = "demopass";
/// Each with its password and its key file.
const ALL: [(&str, Option<&str>, Option<&str>); 16] = [
    ("test_db_with_password.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx3_with_attachments.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx3_with_chacha20_protected_fields.kdbx", Some("password"), None),
    ("test_db_with_keyfile.kdbx", None, Some("test_key.key")),
    ("test_db_with_keyfile_xml.kdbx", None, Some("test_key_xml.key")),
    ("test_db_kdbx4_with_password_aes.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx4_with_password_argon2.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx4_with_password_argon2_chacha20.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx4_with_password_argon2_twofish.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx4_with_password_argon2id_twofish.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx4_with_keyfile_v2.kdbx", Some(PASSWORD), Some("test_db_kdbx4_with_keyfile_v2.keyx")),
    ("test_db_kdbx4_with_password_deleted_entry.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx4_pykeepass_fields_after_history.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx41_with_password_aes.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx41_features.kdbx", Some(PASSWORD), None),
    ("test_db_kdbx4_with_totp_entry.kdbx", Some("test"), None),
];

fn key(password: Option<&str>, file: Option<&str>) -> Composite {
    Composite::from_parts(password, file.map(|name| std::fs::read(place(name)).unwrap()).as_deref())
}

/// Everything in it that has words, with the way to it. Two readers have to agree on all of these.
fn words(tree: &Element, way: &str, all: &mut Vec<String>) {
    let here = format!("{way}/{}", tree.name);
    if !tree.text().is_empty() {
        all.push(format!("{here}={}", tree.text()));
    }
    tree.elements().for_each(|one| words(one, &here, all));
}

/// What a person has put into it, and not how each program writes its own notes about that.
fn of_people(tree: &Element) -> Vec<String> {
    let mut all = vec![];
    let mut tree = tree.clone();
    tree.walk(&mut |one| {
        one.take(|inside| {
            ["Meta", "Times", "DeletedObjects", "Tags"].contains(&inside.name.as_str())
                || (inside.name == "String" && inside.words("Value").is_empty())
                || inside.words("Key") == "_LAST_MODIFIED"
        });
    });
    words(&tree, "", &mut all);
    all.retain(|one| ["Key=", "Value=", "Name=", "UUID=", "Notes="].iter().any(|name| one.contains(&format!("/{name}"))));
    all.sort();
    all
}

#[test]
fn all_of_them_open_and_come_back_whole() {
    for (name, password, file) in ALL {
        let key = key(password, file);
        let bytes = std::fs::read(place(name)).unwrap();
        let open = File::open(&bytes, &key).unwrap_or_else(|wrong| panic!("{name}: {wrong}"));
        assert!(!of_people(&open.tree).is_empty(), "{name}");
        let back = File::open(&open.write(&key).unwrap(), &key).unwrap();
        assert!(back.tree == open.tree && back.binaries == open.binaries && back.version.0 == 4, "{name}");
        assert_eq!(File::open(&bytes, &Composite::from_password("not this one")).err(), Some(Wrong::Key), "{name}");
    }
}

#[test]
fn what_needs_a_key_from_a_stick_says_no() {
    let bytes = std::fs::read(place("test_db_with_challenge_response_key.kdbx")).unwrap();
    assert_eq!(File::open(&bytes, &Composite::from_password(PASSWORD)).err(), Some(Wrong::Key));
}

#[test]
fn keepassxc_reads_the_same_in_them() {
    let Ok(program) = std::env::var("KEEPASSXC") else { return eprintln!("KEEPASSXC is not set, so KeePassXC was not asked") };
    // One was written by the programs of JetBrains, with a lock around each password that KeePassXC 2.8 does not open right.
    for (name, password, file) in ALL.into_iter().filter(|(name, ..)| !name.contains("chacha20_protected")) {
        let mut ask = Command::new(&program);
        ask.args(["export", "-q", "--format", "xml"]);
        if password.is_none() {
            ask.arg("--no-password");
        }
        if let Some(file) = file {
            ask.arg("--key-file").arg(place(file));
        }
        let mut child =
            ask.arg(place(name)).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).spawn().unwrap();
        std::io::Write::write_all(&mut child.stdin.take().unwrap(), format!("{}\n", password.unwrap_or_default()).as_bytes()).unwrap();
        let theirs = read_plain(&child.wait_with_output().unwrap().stdout).unwrap_or_else(|wrong| panic!("{name}: {wrong}"));
        let ours = File::open(&std::fs::read(place(name)).unwrap(), &key(password, file)).unwrap();
        assert_eq!(of_people(&ours.tree), of_people(&theirs), "{name}");
    }
}
