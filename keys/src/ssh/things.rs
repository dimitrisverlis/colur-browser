//! How a key lies in the locked file: as a file beside the thing, where KeePassXC and KeeAgent look for it too, and with the part that anybody may
//! see among its fields.

pub use super::key::FOR_OTHERS;
use super::key::{file_name, fingerprint, for_others, public, public_in, read, written};
use crate::programs::tidy;
use crate::vault::{field, Bytes, Change, Coming, Field, Id, Item, Kind, Ours, Vault, PASSWORD, TITLE};
use serde::{Deserialize, Serialize};
use ssh_key::{PrivateKey, PublicKey};
use zeroize::Zeroizing;

/// The names of the fields that a key gets. They are the same in every language, because other programs show them too.
pub const PUBLIC: &str = "Public key";
pub const FINGERPRINT: &str = "Fingerprint";

/// What is known of a key also while the file is locked. Nothing in it is secret.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Shown {
    pub id: Id,
    pub name: String,
    pub public: String,
}

pub fn thing(key: &PrivateKey, title: &str) -> Coming {
    let plain = |value: String| Field { value, is_secret: false };
    let file = file_name(key);
    let bytes = |bytes: &[u8]| Bytes(Zeroizing::new(bytes.to_vec()));
    Coming {
        change: Change {
            fields: [(TITLE, plain(title.into())), (PUBLIC, plain(public(key))), (FINGERPRINT, plain(fingerprint(key)))]
                .map(|(name, field)| (name.to_string(), field))
                .into(),
            ours: Some(Ours { kind: Kind::Ssh, ..Default::default() }),
            ..Default::default()
        },
        files: vec![(file.into(), bytes(written(key).as_bytes())), (FOR_OTHERS.into(), bytes(&for_others(file)))],
        ..Default::default()
    }
}

/// The key of a thing, also of one that another program has put there. Some lock it once more, with the password of the thing.
pub fn key_of(vault: &Vault, item: &Item) -> Option<PrivateKey> {
    let password = vault.fields(&item.id)?.remove(PASSWORD).map(|field| Zeroizing::new(field.into_words())).filter(|password| !password.is_empty());
    item.files.iter().filter(|name| *name != FOR_OTHERS).find_map(|name| {
        let bytes = vault.attachment(&item.id, name)?;
        read(std::str::from_utf8(&bytes).ok()?, password.as_ref().map(|words| words.as_str())).ok()
    })
}

/// Servers refuse whoever offers them more than a few, so nobody has as many as this.
const MOST: usize = 200;

/// All that can be used, in the order of their names. This is asked after each change, so no key is opened for it: that can take long on purpose.
pub fn shown(vault: &Vault) -> Vec<Shown> {
    let mut all = vec![];
    vault.each(|item, entry| {
        if item.kind != Kind::Ssh || item.is_gone || all.len() >= MOST {
            return;
        }
        // What stands in the key itself counts first. Somebody else could have written anything beside it.
        let inside = item.files.iter().filter(|name| *name != FOR_OTHERS).find_map(|name| {
            let at = entry.all("Binary").find(|one| one.words("Key") == **name)?.child("Value")?.attribute("Ref")?.parse::<usize>().ok()?;
            public_in(std::str::from_utf8(&vault.file.binaries.get(at)?.bytes).ok()?)?.to_openssh().ok()
        });
        let written = || field(entry, PUBLIC).filter(|words| PublicKey::from_openssh(words).is_ok());
        if let Some(public) = inside.or_else(written) {
            all.push(Shown { id: item.id, name: tidy(&item.title), public });
        }
    });
    all.sort_by(|one, other| one.name.cmp(&other.name));
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::key::make;

    #[test]
    fn a_key_comes_back_out_of_the_file() {
        let mut vault = Vault::new("a");
        let key = make("maria");
        let came = vault.take_in(&[thing(&key, "GitHub"), thing(&key, "GitHub"), thing(&make("nikos"), "Server")]);
        assert_eq!((came.added.len(), came.same), (2, 1), "the same key does not come twice");
        let items = vault.items();
        assert_eq!(items[0].kind, Kind::Ssh);
        assert_eq!(public(&key_of(&vault, &items[0]).unwrap()), public(&key));
        let all = shown(&vault);
        assert_eq!(all.iter().map(|one| one.name.as_str()).collect::<Vec<_>>(), ["GitHub", "Server"]);
        assert_eq!(all[0].public, public(&key));
        // Without the word that says what it is, as KeePassXC would have written it.
        vault.change(&items[0].id, &Change { fields: [(PUBLIC.to_string(), Field::default())].into(), ..Default::default() });
        let two = |words: &str| words.split(' ').take(2).collect::<Vec<_>>().join(" ");
        assert_eq!(two(&shown(&vault)[0].public), two(&public(&key)));
        // Somebody else has written another one beside it.
        let other = public(&make("other"));
        vault.change(&items[0].id, &Change { fields: [(PUBLIC.to_string(), Field { value: other, is_secret: false })].into(), ..Default::default() });
        assert_eq!(two(&shown(&vault)[0].public), two(&public(&key)));
    }

    /// Its own lock can be made so that it takes hours to open. Which keys there are has to be known all the same, and at once.
    #[test]
    fn a_locked_key_from_a_stranger_keeps_nobody_busy() {
        use base64::prelude::*;
        let key = make("maria").encrypt(&mut ssh_key::rand_core::UnwrapErr(ssh_key::getrandom::SysRng), "apples").unwrap();
        let words = key.to_openssh(ssh_key::LineEnding::LF).unwrap();
        let body: String = words.lines().filter(|line| !line.starts_with('-')).collect();
        let mut bytes = BASE64_STANDARD.decode(body).unwrap();
        // The number of turns stands behind the salt of 16 bytes.
        let at = bytes.windows(4).position(|part| part == [0, 0, 0, 16]).unwrap() + 20;
        bytes[at..at + 4].copy_from_slice(&1_000_000_u32.to_be_bytes());
        let words = format!("-----BEGIN OPENSSH PRIVATE KEY-----\n{}\n-----END OPENSSH PRIVATE KEY-----\n", BASE64_STANDARD.encode(&bytes).as_bytes().chunks(70).map(|line| std::str::from_utf8(line).unwrap()).collect::<Vec<_>>().join("\n"));
        let mut vault = Vault::new("a");
        let id = vault.add(&Change {
            fields: [(TITLE.to_string(), Field { value: "Theirs".into(), is_secret: false }), (PASSWORD.to_string(), Field { value: "apples".into(), is_secret: true })].into(),
            ..Default::default()
        });
        vault.attach(&id, "id_ed25519", words.as_bytes());
        vault.attach(&id, FOR_OTHERS, &for_others("id_ed25519"));
        let begin = std::time::Instant::now();
        assert_eq!(shown(&vault).len(), 1);
        assert!(key_of(&vault, &vault.items()[0]).is_none(), "and it is not opened either");
        assert!(begin.elapsed() < std::time::Duration::from_millis(500), "{:?}", begin.elapsed());
    }
}
