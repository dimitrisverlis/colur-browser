//! How a key lies in the locked file: as a file beside the thing, where KeePassXC and KeeAgent look for it too, and with the part that anybody may
//! see among its fields.

use super::key::{file_name, fingerprint, for_others, public, read, written, FOR_OTHERS};
use crate::vault::{Bytes, Change, Coming, Field, Id, Item, Kind, Ours, Vault, PASSWORD, TITLE};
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
    let password = vault.fields(&item.id)?.remove(PASSWORD).map(|field| Zeroizing::new(field.value)).filter(|password| !password.is_empty());
    item.files.iter().filter(|name| *name != FOR_OTHERS).find_map(|name| {
        let bytes = vault.attachment(&item.id, name)?;
        read(std::str::from_utf8(&bytes).ok()?, password.as_ref().map(|words| words.as_str())).ok()
    })
}

/// All that can be used, in the order of their names.
pub fn shown(vault: &Vault) -> Vec<Shown> {
    let mut all: Vec<_> = vault
        .items()
        .into_iter()
        .filter(|item| item.kind == Kind::Ssh && !item.is_gone)
        .filter_map(|item| {
            let written = vault.fields(&item.id)?.remove(PUBLIC).map(|field| field.value).filter(|words| PublicKey::from_openssh(words).is_ok());
            let public = written.or_else(|| key_of(vault, &item).map(|key| public(&key)))?;
            Some(Shown { id: item.id, name: item.title, public })
        })
        .collect();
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
        assert_eq!(shown(&vault)[0].public, public(&key));
    }
}
