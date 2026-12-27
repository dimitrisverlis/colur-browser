//! From the password to the keys of a file.

use super::{Kdf, Result, Wrong};
use aes::cipher::{generic_array::GenericArray, BlockEncrypt, KeyInit};
use aes::Aes256;
use base64::prelude::*;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256, Sha512};
use subtle::ConstantTimeEq;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

/// More than this takes a minute or longer. Somebody could have made a file that never ends.
pub(super) const MOST_ROUNDS: u64 = 4_000_000_000;
const MOST_MEMORY: u64 = 1 << 20;
pub(super) const MOST_IN_ALL: u64 = 64 << 20;

pub(crate) fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    let mut sum = Sha256::new();
    parts.iter().for_each(|part| sum.update(part));
    sum.finalize().into()
}

pub(crate) fn sha512(parts: &[&[u8]]) -> [u8; 64] {
    let mut sum = Sha512::new();
    parts.iter().for_each(|part| sum.update(part));
    sum.finalize().into()
}

/// Takes as long for a wrong one as for the right one.
pub(crate) fn same(one: &[u8], other: &[u8]) -> bool {
    one.ct_eq(other).into()
}

/// What opens a file, before the work: the password itself does not have to stay in memory.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct Composite([u8; 32]);

impl Composite {
    pub fn from_password(password: &str) -> Composite {
        Composite::from_parts(Some(password), None)
    }

    /// Files of KeePass can also need a second file, with or without a password.
    pub fn from_parts(password: Option<&str>, key_file: Option<&[u8]>) -> Composite {
        let password = Zeroizing::new(password.map_or(vec![], |words| sha256(&[words.as_bytes()]).to_vec()));
        let key_file = Zeroizing::new(key_file.map_or(vec![], |bytes| key_in(bytes).to_vec()));
        Composite(sha256(&[&password, &key_file]))
    }

    /// For what Windows Hello keeps (hello.rs).
    pub fn from_bytes(bytes: [u8; 32]) -> Composite {
        Composite(bytes)
    }

    pub fn bytes(&self) -> &[u8; 32] {
        &self.0
    }

    pub fn is(&self, other: &Composite) -> bool {
        same(&self.0, &other.0)
    }

    pub(crate) fn work(&self, kdf: &Kdf) -> Result<Zeroizing<[u8; 32]>> {
        match kdf {
            Kdf::Aes { rounds, .. } if *rounds > MOST_ROUNDS => Err(Wrong::TooMuch),
            Kdf::Aes { rounds, salt } => {
                let cipher = Aes256::new_from_slice(salt).map_err(|_| Wrong::Damaged("the salt has the wrong length"))?;
                let mut key = Zeroizing::new(self.0);
                let (left, right) = key.split_at_mut(16);
                for half in [left, right] {
                    let block = GenericArray::from_mut_slice(half);
                    for _ in 0..*rounds {
                        cipher.encrypt_block(block);
                    }
                }
                Ok(Zeroizing::new(sha256(&[&key[..]])))
            }
            Kdf::Argon2 { is_id, version, salt, lanes, memory, turns, secret, note } => {
                let odd = |_| Wrong::Unknown("another kind of work for the password".into());
                let kib = memory / 1024;
                if kib > MOST_MEMORY || kib.saturating_mul(*turns) > MOST_IN_ALL {
                    return Err(Wrong::TooMuch);
                }
                let kind = if *is_id { argon2::Algorithm::Argon2id } else { argon2::Algorithm::Argon2d };
                let version = argon2::Version::try_from(*version).map_err(odd)?;
                let mut params = argon2::ParamsBuilder::new();
                params.m_cost(kib as u32).t_cost(*turns as u32).p_cost(*lanes).output_len(32);
                if !note.is_empty() {
                    params.data(argon2::AssociatedData::new(note).map_err(odd)?);
                }
                let params = params.build().map_err(odd)?;
                let work = argon2::Argon2::new_with_secret(secret, kind, version, params).map_err(odd)?;
                let mut key = Zeroizing::new([0; 32]);
                work.hash_password_into(&self.0, salt, &mut key[..]).map_err(odd)?;
                Ok(key)
            }
        }
    }

    pub(crate) fn secrets(&self, kdf: &Kdf, seed: &[u8; 32]) -> Result<Secrets> {
        let worked = self.work(kdf)?;
        Ok(Secrets { cipher: sha256(&[seed, &worked[..]]), seal: sha512(&[seed, &worked[..], &[1]]) })
    }
}

/// The keys of one file, as it was written this time.
#[derive(Zeroize, ZeroizeOnDrop)]
pub(crate) struct Secrets {
    pub cipher: [u8; 32],
    seal: [u8; 64],
}

impl Secrets {
    fn seal(&self, number: u64, parts: &[&[u8]]) -> [u8; 32] {
        let key = Zeroizing::new(sha512(&[&number.to_le_bytes(), &self.seal]));
        let mut seal = <Hmac<Sha256> as Mac>::new_from_slice(&key[..]).expect("any length is a key");
        parts.iter().for_each(|part| seal.update(part));
        seal.finalize().into_bytes().into()
    }

    pub fn sum_of_header(&self, header: &[u8]) -> [u8; 32] {
        self.seal(u64::MAX, &[header])
    }

    pub fn sum_of_block(&self, number: u64, bytes: &[u8]) -> [u8; 32] {
        self.seal(number, &[&number.to_le_bytes(), &(bytes.len() as u32).to_le_bytes(), bytes])
    }
}

/// The key inside a key file. KeePass knows four kinds of them.
fn key_in(bytes: &[u8]) -> [u8; 32] {
    from_xml(bytes)
        .or_else(|| bytes.try_into().ok())
        .or_else(|| (bytes.len() == 64).then(|| from_hex(std::str::from_utf8(bytes).ok()?)).flatten())
        .unwrap_or_else(|| sha256(&[bytes]))
}

fn from_xml(bytes: &[u8]) -> Option<[u8; 32]> {
    let tree = super::tree::read_plain(bytes).ok().filter(|tree| tree.name == "KeyFile")?;
    let is_new = tree.child("Meta")?.words("Version").starts_with("2.");
    let data = tree.child("Key")?.words("Data");
    if is_new {
        from_hex(&data)
    } else {
        BASE64_STANDARD.decode(data.trim()).ok()?.try_into().ok()
    }
}

fn from_hex(words: &str) -> Option<[u8; 32]> {
    let digits: Vec<u8> = words.chars().filter(|one| !one.is_whitespace()).map(|one| one.to_digit(16).map(|digit| digit as u8)).collect::<Option<_>>()?;
    digits.chunks(2).map(|two| two[0] << 4 | two.get(1).copied().unwrap_or(0)).collect::<Vec<_>>().try_into().ok()
}
