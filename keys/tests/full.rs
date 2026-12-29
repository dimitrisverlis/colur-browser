//! A disk without any room left. It is made by a limit for the whole program, so this has a program of its own.
#![cfg(unix)]

use keys::kdbx::{Composite, Kdf};
use keys::keeper::Keeper;
use keys::vault::{Change, Field, Vault, TITLE};

fn may_write(most: libc::rlim_t) {
    unsafe {
        // Otherwise the system ends whoever writes more than that.
        libc::signal(libc::SIGXFSZ, libc::SIG_IGN);
        libc::setrlimit(libc::RLIMIT_FSIZE, &libc::rlimit { rlim_cur: most, rlim_max: libc::RLIM_INFINITY });
    }
}

#[test]
fn on_a_full_disk_the_older_copies_stay() {
    let folder = std::env::temp_dir().join(format!("keeper-full-{}", std::process::id()));
    let (home, file) = (folder.join("home"), folder.join("passwords.kdbx"));
    std::fs::create_dir_all(&folder).unwrap();
    let key = || Composite::from_password("one");
    let mut keeper = Keeper::new(&home);
    keeper.create(&file, "one", "Passwords").unwrap();
    let mut vault = Vault::open(&std::fs::read(&file).unwrap(), &key()).unwrap();
    vault.file.kdf = Kdf::Argon2 { is_id: true, version: 0x13, salt: vec![], lanes: 1, memory: 8 << 10, turns: 1, secret: vec![], note: vec![] };
    std::fs::write(&file, vault.file.write(&key()).unwrap()).unwrap();
    keeper.unlock(key(), None, None).unwrap();

    let named = |name: String| Change { fields: [(TITLE.to_string(), Field { value: name.into(), is_secret: false })].into(), ..Change::default() };
    for at in 0..12 {
        keeper.change(|vault| vault.add(&named(format!("before {at}")))).unwrap();
    }
    let copies = |keeper: &Keeper| keeper.copies().into_iter().map(|(_, copy)| (copy.clone(), std::fs::metadata(copy).unwrap().len())).collect::<Vec<_>>();
    let before = copies(&keeper);
    assert!(before.len() > 5 && before.iter().all(|(_, length)| *length > 500), "{before:?}");

    may_write(200);
    for at in 0..15 {
        let _ = keeper.change(|vault| vault.add(&named(format!("meanwhile {at}"))));
    }
    let meanwhile = copies(&keeper);
    may_write(libc::RLIM_INFINITY);
    assert_eq!(meanwhile, before);

    // With room again everything goes on, and the file opens.
    keeper.change(|vault| vault.add(&named("afterwards".into()))).unwrap();
    let all = Vault::open(&std::fs::read(&file).unwrap(), &key()).unwrap().items();
    assert!(all.iter().any(|item| item.title == "afterwards") && all.iter().any(|item| item.title == "before 11"));
    std::fs::remove_dir_all(&folder).unwrap();
}
