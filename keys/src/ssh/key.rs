//! Keys for signing in to servers and for signing work: reading them in every shape in which people have them, and making new ones.

use rsa::pkcs1::DecodeRsaPrivateKey;
use rsa::pkcs8::{DecodePrivateKey, SecretDocument};
use ssh_key::getrandom::SysRng;
use ssh_key::private::{EcdsaKeypair, Ed25519Keypair, KeypairData, RsaKeypair};
use ssh_key::rand_core::UnwrapErr;
use ssh_key::{Algorithm, HashAlg, LineEnding, PrivateKey};
use zeroize::Zeroizing;

/// Why a file is no key for us.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Wrong {
    /// It is locked with a password of its own.
    Locked,
    Password,
    /// It is locked in a way from long ago. `ssh-keygen -p` makes a newer one of it.
    Old,
    Unknown,
}

macro_rules! curve {
    ($words:expr, $read:ident, $curve:ident, $name:ident) => {
        if let Ok(key) = $curve::SecretKey::$read($words) {
            return Ok(EcdsaKeypair::$name { public: key.public_key().into(), private: key.into() }.into());
        }
    };
}

fn from_der(der: &[u8]) -> Result<KeypairData, Wrong> {
    if let Ok(key) = ed25519_dalek::SigningKey::from_pkcs8_der(der) {
        return Ok(Ed25519Keypair::from(key).into());
    }
    if let Ok(key) = rsa::PrivateKey::from_pkcs8_der(der) {
        return RsaKeypair::try_from(key).map(Into::into).map_err(|_| Wrong::Unknown);
    }
    curve!(der, from_pkcs8_der, p256, NistP256);
    curve!(der, from_pkcs8_der, p384, NistP384);
    curve!(der, from_pkcs8_der, p521, NistP521);
    Err(Wrong::Unknown)
}

fn from_sec1(words: &str) -> Result<KeypairData, Wrong> {
    curve!(words, from_sec1_pem, p256, NistP256);
    curve!(words, from_sec1_pem, p384, NistP384);
    curve!(words, from_sec1_pem, p521, NistP521);
    Err(Wrong::Unknown)
}

/// What stands in a file of OpenSSH, of OpenSSL or of PuTTY.
pub fn read(words: &str, password: Option<&str>) -> Result<PrivateKey, Wrong> {
    let words = words.trim_start_matches('\u{feff}').trim_start();
    if words.starts_with("PuTTY-User-Key-File-") {
        let is_locked = !words.lines().any(|line| line.trim_end() == "Encryption: none");
        if is_locked && password.is_none() {
            return Err(Wrong::Locked);
        }
        return PrivateKey::from_ppk(words, password.map(String::from)).map_err(|_| if is_locked { Wrong::Password } else { Wrong::Unknown });
    }
    let data = match words.lines().next().unwrap_or_default().trim().trim_matches('-') {
        "BEGIN OPENSSH PRIVATE KEY" => {
            let key = PrivateKey::from_openssh(words).map_err(|_| Wrong::Unknown)?;
            if !key.is_encrypted() {
                return Ok(key);
            }
            return key.decrypt(password.ok_or(Wrong::Locked)?).map_err(|_| Wrong::Password);
        }
        "BEGIN ENCRYPTED PRIVATE KEY" => return Err(Wrong::Old),
        _ if words.contains("Proc-Type: 4,ENCRYPTED") => return Err(Wrong::Old),
        "BEGIN PRIVATE KEY" => from_der(SecretDocument::from_pem(words).map_err(|_| Wrong::Unknown)?.1.as_bytes())?,
        "BEGIN RSA PRIVATE KEY" => {
            RsaKeypair::try_from(rsa::PrivateKey::from_pkcs1_pem(words).map_err(|_| Wrong::Unknown)?).map_err(|_| Wrong::Unknown)?.into()
        }
        "BEGIN EC PRIVATE KEY" => from_sec1(words)?,
        _ => return Err(Wrong::Unknown),
    };
    PrivateKey::new(data, "").map_err(|_| Wrong::Unknown)
}

/// A new one, of the kind that everybody recommends today.
pub fn make(comment: &str) -> PrivateKey {
    let mut key = PrivateKey::random(&mut UnwrapErr(SysRng), Algorithm::Ed25519).expect("Windows gives no random numbers");
    key.set_comment(comment);
    key
}

/// As ssh writes it into a file, without a password: the file in which it lies here is locked already.
pub fn written(key: &PrivateKey) -> Zeroizing<String> {
    key.to_openssh(LineEnding::LF).expect("every key that was read can be written")
}

/// The part of it that anybody may see, as servers and GitHub want it.
pub fn public(key: &PrivateKey) -> String {
    key.public_key().to_openssh().unwrap_or_default()
}

pub fn fingerprint(key: &PrivateKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

/// What such a file is usually called.
pub fn file_name(key: &PrivateKey) -> &'static str {
    match key.key_data() {
        KeypairData::Rsa(_) => "id_rsa",
        KeypairData::Ecdsa(_) => "id_ecdsa",
        _ => "id_ed25519",
    }
}

/// With this beside it, KeePassXC and KeeAgent know that there is a key and offer it as well.
pub const FOR_OTHERS: &str = "KeeAgent.settings";

pub fn for_others(file: &str) -> Vec<u8> {
    let words = format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<EntrySettings xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <AllowUseOfSshKey>true</AllowUseOfSshKey>
  <AddAtDatabaseOpen>true</AddAtDatabaseOpen>
  <RemoveAtDatabaseClose>true</RemoveAtDatabaseClose>
  <UseConfirmConstraintWhenAdding>true</UseConfirmConstraintWhenAdding>
  <UseLifetimeConstraintWhenAdding>false</UseLifetimeConstraintWhenAdding>
  <LifetimeConstraintDuration>600</LifetimeConstraintDuration>
  <Location>
    <SelectedType>attachment</SelectedType>
    <AttachmentName>{file}</AttachmentName>
    <SaveAttachmentToTempFile>false</SaveAttachmentToTempFile>
    <FileName />
  </Location>
</EntrySettings>"#
    );
    [0xFEFF].into_iter().chain(words.encode_utf16()).flat_map(u16::to_le_bytes).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_one_can_be_written_and_read() {
        let key = make("maria");
        let words = written(&key);
        assert!(words.starts_with("-----BEGIN OPENSSH PRIVATE KEY-----\n"));
        let again = read(&words, None).unwrap();
        assert_eq!((public(&again), fingerprint(&again)), (public(&key), fingerprint(&key)));
        assert!(public(&key).starts_with("ssh-ed25519 AAAA") && public(&key).ends_with(" maria"));
        assert_ne!(public(&make("maria")), public(&key));
        for nonsense in ["", "-----BEGIN", "ssh-ed25519 AAAA", "PuTTY-User-Key-File-3: x", "-----BEGIN PRIVATE KEY-----\n?\n-----END PRIVATE KEY-----"] {
            assert!(matches!(read(nonsense, None), Err(Wrong::Unknown | Wrong::Locked)), "{nonsense}");
        }
    }
}
