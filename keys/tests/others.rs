//! Our files in other programs, and theirs here. KEEPASSXC is the way to keepassxc-cli.exe; without it only the other library is asked.

use keys::kdbx::Composite;
use keys::vault::{Change, Field, Ours, Vault, CODES, NOTES, PASSWORD, TITLE, USER};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

const LOCK: &str = "pears under the roof";
/// Letters that a file, a tree and a command line all like to spoil.
const ODD: &str = "πέντε <&> \"δέκα\" 🔑 'x'";
const SECRET: &str = "otpauth://totp/Shop:maria?secret=JBSWY3DPEHPK3PXP&issuer=Shop&digits=6&period=30&algorithm=SHA1";

fn sample() -> Vault {
    let mut vault = Vault::new("Passwords");
    let text = |value: &str| Field { value: value.into(), is_secret: false };
    let secret = |value: &str| Field { value: value.into(), is_secret: true };
    let shop = vault.add(&Change {
        fields: [
            (TITLE, text("Shop")),
            (USER, text("maria")),
            (PASSWORD, secret("first")),
            (CODES, secret(SECRET)),
            (NOTES, text(ODD)),
            ("Card number", secret("4111 1111")),
        ]
        .map(|(name, field)| (name.to_string(), field))
        .into(),
        sites: Some(vec!["https://shop.test".into(), "https://shop.gr".into()]),
        tags: Some(vec!["home".into(), "often".into()]),
        ours: Some(Ours { login: Some(serde_json::json!({ "guid": "{abc}" })), ..Ours::default() }),
    });
    vault.change(&shop, &Change { fields: [(PASSWORD.to_string(), secret(ODD))].into(), ..Change::default() });
    vault.attach(&shop, "key.bin", &(0..=255).collect::<Vec<u8>>());
    let old = vault.add(&Change { fields: [(TITLE.to_string(), text("Old"))].into(), ..Change::default() });
    vault.remove(&old, "Bin");
    vault
}

#[test]
fn another_library_reads_ours() {
    let vault = sample();
    let bytes = vault.file.write(&Composite::from_password(LOCK)).unwrap();
    let theirs = keepass::Database::open(&mut bytes.as_slice(), keepass::DatabaseKey::new().with_password(LOCK)).unwrap();
    let entry = &theirs.root.entries[0];
    assert_eq!(
        (entry.get_title(), entry.get_username(), entry.get_password(), entry.get("Notes"), entry.get("Card number")),
        (Some("Shop"), Some("maria"), Some(ODD), Some(ODD), Some("4111 1111"))
    );
    // Before the other password, and before the file beside it.
    assert_eq!(entry.history.as_ref().unwrap().get_entries().len(), 2);
}

/// Asks KeePassXC. The password goes in as somebody would type it.
fn ask(program: &str, words: &[&str], typed: &str) -> (bool, Vec<u8>) {
    let mut child = Command::new(program).args(words).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    child.stdin.take().unwrap().write_all(typed.as_bytes()).unwrap();
    let out = child.wait_with_output().unwrap();
    if !out.status.success() {
        eprintln!("{words:?}: {}", String::from_utf8_lossy(&out.stderr));
    }
    (out.status.success(), out.stdout)
}

/// The tree as KeePassXC writes it when somebody wants it open.
fn exported(program: &str, path: &Path) -> keys::kdbx::Element {
    let (is_done, words) = ask(program, &["export", "-q", "--format", "xml", path.to_str().unwrap()], &format!("{LOCK}\n"));
    assert!(is_done);
    keys::kdbx::read_plain(&words).unwrap()
}

/// All fields of all things, by their titles.
fn all_in(tree: &keys::kdbx::Element) -> Vec<String> {
    let mut all = Vec::new();
    tree.clone().walk(&mut |one| {
        if one.name == "Entry" {
            let mut fields: Vec<_> =
                one.all("String").map(|string| format!("{}={}", string.words("Key"), string.words("Value"))).filter(|words| !words.ends_with('=')).collect();
            fields.sort();
            all.push(format!("{} tags:{} files:{}", fields.join(" | "), one.words("Tags").replace(',', ";"), one.all("Binary").count()));
        }
    });
    all.sort();
    all
}

#[test]
fn keepassxc_and_we_read_each_other() {
    let Ok(program) = std::env::var("KEEPASSXC") else { return eprintln!("KEEPASSXC is not set, so KeePassXC was not asked") };
    let folder = std::env::temp_dir().join(format!("keys-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let (ours, theirs) = (folder.join("ours.kdbx"), folder.join("theirs.kdbx"));
    let key = Composite::from_password(LOCK);
    let typed = format!("{LOCK}\n");

    // Ours there.
    let vault = sample();
    std::fs::write(&ours, vault.file.write(&key).unwrap()).unwrap();
    assert_eq!(all_in(&exported(&program, &ours)), all_in(&vault.file.tree));
    let at = ours.to_str().unwrap();
    let show = |what: &[&str]| String::from_utf8(ask(&program, &[&["show", "-q"], what, &[at, "Shop"]].concat(), &typed).1).unwrap().trim().to_string();
    assert_eq!(show(&["-s", "-a", "Password"]), ODD);
    assert_eq!(show(&["--totp"]).len(), 6);
    let taken = folder.join("key.bin");
    assert!(ask(&program, &["attachment-export", "-q", at, "Shop", "key.bin", taken.to_str().unwrap()], &typed).0);
    assert_eq!(std::fs::read(&taken).unwrap(), (0..=255).collect::<Vec<u8>>());

    // Changed there, and read here again.
    assert!(
        ask(
            &program,
            &["add", "-q", "-u", "nikos", "--url", "https://bank.test", "--notes", "from there", "-p", at, "Bank"],
            &format!("{LOCK}\nfrom there too\n")
        )
        .0
    );
    let mut back = Vault::open(&std::fs::read(&ours).unwrap(), &key).unwrap();
    let bank = back.items().into_iter().find(|one| one.title == "Bank").unwrap();
    assert_eq!((back.fields(&bank.id).unwrap()[PASSWORD].value.as_str(), bank.sites.join("")), ("from there too", "https://bank.test".into()));
    let shop = back.items().into_iter().find(|one| one.title == "Shop").unwrap();
    assert_eq!((shop.ours.login, shop.tags.len(), back.earlier(&shop.id).len()), (Some(serde_json::json!({ "guid": "{abc}" })), 2, 2));

    // Changed here once more: KeePassXC sees that change, and otherwise the same as before.
    let before = exported(&program, &ours);
    back.change(&bank.id, &Change { fields: [(USER.to_string(), Field { value: "eleni".into(), is_secret: false })].into(), ..Change::default() });
    std::fs::write(&ours, back.file.write(&key).unwrap()).unwrap();
    let after = exported(&program, &ours);
    let (before, after) = (all_in(&before), all_in(&after));
    assert_eq!(after.len(), before.len() + 1, "how it was stands in its history");
    assert!(before.iter().all(|one| after.contains(one)));

    // A file that KeePassXC has made itself, with an old way of work too.
    assert!(ask(&program, &["db-create", "-q", "-p", theirs.to_str().unwrap()], &format!("{LOCK}\n{LOCK}\n")).0);
    assert!(ask(&program, &["add", "-q", "-u", "maria", "-p", theirs.to_str().unwrap(), "One"], &format!("{LOCK}\nsecret one\n")).0);
    let mut vault = Vault::open(&std::fs::read(&theirs).unwrap(), &key).unwrap();
    let one = vault.items().remove(0);
    assert_eq!(vault.fields(&one.id).unwrap()[PASSWORD].value, "secret one");
    vault.add(&Change { fields: [(TITLE.to_string(), Field { value: "Two".into(), is_secret: false })].into(), ..Change::default() });
    std::fs::write(&theirs, vault.file.write(&key).unwrap()).unwrap();
    assert_eq!(all_in(&exported(&program, &theirs)).len(), 2);
    std::fs::remove_dir_all(&folder).unwrap();
}
