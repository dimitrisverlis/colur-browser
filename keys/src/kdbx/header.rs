//! The open part at the beginning: how the rest is locked, and how much work it takes to open it.

use super::key::{MOST_IN_ALL, MOST_ROUNDS};
use super::{random, Dictionary, Reader, Result, Value, Wrong};
use aes::Aes256;
use cbc::cipher::{block_padding::Pkcs7, BlockDecryptMut, BlockEncryptMut, KeyIvInit, StreamCipher};
use chacha20::ChaCha20;
use twofish::Twofish;
use zeroize::Zeroizing;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cipher {
    Aes,
    ChaCha20,
    /// Only a few old files have this one.
    Twofish,
}

const AES: [u8; 16] = [0x31, 0xC1, 0xF2, 0xE6, 0xBF, 0x71, 0x43, 0x50, 0xBE, 0x58, 0x05, 0x21, 0x6A, 0xFC, 0x5A, 0xFF];
const CHACHA20: [u8; 16] = [0xD6, 0x03, 0x8A, 0x2B, 0x8B, 0x6F, 0x4C, 0xB5, 0xA5, 0x24, 0x33, 0x9A, 0x31, 0xDB, 0xB5, 0x9A];
const TWOFISH: [u8; 16] = [0xAD, 0x68, 0xF2, 0x9F, 0x57, 0x6F, 0x4B, 0xB9, 0xA3, 0x6A, 0xD4, 0x7A, 0xF9, 0x65, 0x34, 0x6C];

impl Cipher {
    pub(crate) fn read(id: &[u8]) -> Result<Cipher> {
        match id {
            _ if id == AES => Ok(Cipher::Aes),
            _ if id == CHACHA20 => Ok(Cipher::ChaCha20),
            _ if id == TWOFISH => Ok(Cipher::Twofish),
            _ => Err(Wrong::Unknown("another cipher".into())),
        }
    }

    fn id(self) -> [u8; 16] {
        match self {
            Cipher::Aes => AES,
            Cipher::ChaCha20 => CHACHA20,
            Cipher::Twofish => TWOFISH,
        }
    }

    /// A new nonce of the length that this one needs.
    fn nonce(self) -> Vec<u8> {
        match self {
            Cipher::ChaCha20 => random::<12>().to_vec(),
            _ => random::<16>().to_vec(),
        }
    }

    pub(crate) fn open(self, key: &[u8; 32], nonce: &[u8], locked: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
        let odd = |_| Wrong::Damaged("how it is locked does not fit together");
        // The seal around it was right, so the end can only be wrong in an old file, which has none.
        let end = |_| Wrong::Key;
        let open = match self {
            Cipher::Aes => cbc::Decryptor::<Aes256>::new_from_slices(key, nonce).map_err(odd)?.decrypt_padded_vec_mut::<Pkcs7>(locked).map_err(end)?,
            Cipher::Twofish => cbc::Decryptor::<Twofish>::new_from_slices(key, nonce).map_err(odd)?.decrypt_padded_vec_mut::<Pkcs7>(locked).map_err(end)?,
            Cipher::ChaCha20 => {
                let mut open = locked.to_vec();
                ChaCha20::new_from_slices(key, nonce).map_err(odd)?.apply_keystream(&mut open);
                open
            }
        };
        Ok(Zeroizing::new(open))
    }

    pub(crate) fn lock(self, key: &[u8; 32], nonce: &[u8], open: &[u8]) -> Vec<u8> {
        const FITS: &str = "the key and the nonce are ours";
        match self {
            Cipher::Aes => cbc::Encryptor::<Aes256>::new_from_slices(key, nonce).expect(FITS).encrypt_padded_vec_mut::<Pkcs7>(open),
            Cipher::Twofish => cbc::Encryptor::<Twofish>::new_from_slices(key, nonce).expect(FITS).encrypt_padded_vec_mut::<Pkcs7>(open),
            Cipher::ChaCha20 => {
                let mut locked = open.to_vec();
                ChaCha20::new_from_slices(key, nonce).expect(FITS).apply_keystream(&mut locked);
                locked
            }
        }
    }
}

/// How the password becomes a key: work on purpose, so that nobody can try many of them.
#[derive(Debug, Clone, PartialEq)]
pub enum Kdf {
    /// The way of old files.
    Aes {
        rounds: u64,
        salt: Vec<u8>,
    },
    Argon2 {
        is_id: bool,
        version: u32,
        salt: Vec<u8>,
        lanes: u32,
        memory: u64,
        turns: u64,
        secret: Vec<u8>,
        note: Vec<u8>,
    },
}

const AES_KDF: [u8; 16] = [0xC9, 0xD9, 0xF3, 0x9A, 0x62, 0x8A, 0x44, 0x60, 0xBF, 0x74, 0x0D, 0x08, 0xC1, 0x8A, 0x4F, 0xEA];
/// The same with another number, as the first KDBX 4 files had it.
const AES_KDF_EARLY: [u8; 16] = [0x7C, 0x02, 0xBB, 0x82, 0x79, 0xA7, 0x4A, 0xC0, 0x92, 0x7D, 0x11, 0x4A, 0x00, 0x64, 0x82, 0x38];
const ARGON2D: [u8; 16] = [0xEF, 0x63, 0x6D, 0xDF, 0x8C, 0x29, 0x44, 0x4B, 0x91, 0xF7, 0xA9, 0xA4, 0x03, 0xE3, 0x0A, 0x0C];
const ARGON2ID: [u8; 16] = [0x9E, 0x29, 0x8B, 0x19, 0x56, 0xDB, 0x47, 0x73, 0xB2, 0x3D, 0xFC, 0x3E, 0xC6, 0xF0, 0xA1, 0xE6];

/// An iPhone gives the part of a program that fills in passwords about 120 MB for everything, and KeePassium wants no more than this for the lock
/// (support.keepassium.com/kb/autofill-memory). To make up for that there are more turns.
const MEMORY: u64 = 32 << 20;
const TURNS: u64 = 8;
const LANES: u32 = 4;

impl Kdf {
    /// For a new file.
    pub fn usual() -> Kdf {
        Kdf::Argon2 { is_id: true, version: 0x13, salt: random::<32>().to_vec(), lanes: LANES, memory: MEMORY, turns: TURNS, secret: vec![], note: vec![] }
    }

    /// Whether a phone may not have the memory for it.
    pub fn is_heavy(&self) -> bool {
        matches!(self, Kdf::Argon2 { memory, .. } if *memory > MEMORY)
    }

    /// How much work it is, so that two can be compared: how many KB are filled, or as many rounds as take about the same time.
    pub fn work(&self) -> u64 {
        match self {
            Kdf::Aes { rounds, .. } => rounds / (MOST_ROUNDS / MOST_IN_ALL),
            Kdf::Argon2 { memory, turns, .. } => (memory / 1024).saturating_mul(*turns),
        }
    }

    fn read(all: &Dictionary) -> Result<Kdf> {
        let lacks = Wrong::Damaged("how the password becomes a key is not written down");
        let bytes = |name| match all.get(name) {
            Some(Value::Bytes(bytes)) => Some(bytes.clone()),
            _ => None,
        };
        let number = |name| match all.get(name) {
            Some(Value::U32(number)) => Some(u64::from(*number)),
            Some(Value::U64(number)) => Some(*number),
            _ => None,
        };
        let id = bytes("$UUID").ok_or(lacks.clone())?;
        if id == AES_KDF || id == AES_KDF_EARLY {
            return Ok(Kdf::Aes { rounds: number("R").ok_or(lacks.clone())?, salt: bytes("S").ok_or(lacks)? });
        }
        if id != ARGON2D && id != ARGON2ID {
            return Err(Wrong::Unknown("another way from the password to the key".into()));
        }
        let small = |name| number(name).and_then(|number| u32::try_from(number).ok()).ok_or(lacks.clone());
        Ok(Kdf::Argon2 {
            is_id: id == ARGON2ID,
            version: small("V")?,
            salt: bytes("S").ok_or(lacks.clone())?,
            lanes: small("P")?,
            memory: number("M").ok_or(lacks.clone())?,
            turns: number("I").ok_or(lacks.clone())?,
            secret: bytes("K").unwrap_or_default(),
            note: bytes("A").unwrap_or_default(),
        })
    }

    fn write(&self) -> Dictionary {
        let mut all = Vec::new();
        let mut add = |name: &str, value| all.push((name.to_string(), value));
        match self {
            Kdf::Aes { rounds, salt } => {
                add("$UUID", Value::Bytes(AES_KDF.to_vec()));
                add("R", Value::U64(*rounds));
                add("S", Value::Bytes(salt.clone()));
            }
            Kdf::Argon2 { is_id, version, salt, lanes, memory, turns, secret, note } => {
                add("$UUID", Value::Bytes(if *is_id { ARGON2ID } else { ARGON2D }.to_vec()));
                add("S", Value::Bytes(salt.clone()));
                add("P", Value::U32(*lanes));
                add("M", Value::U64(*memory));
                add("I", Value::U64(*turns));
                add("V", Value::U32(*version));
                for (name, bytes) in [("K", secret), ("A", note)] {
                    if !bytes.is_empty() {
                        add(name, Value::Bytes(bytes.clone()));
                    }
                }
            }
        }
        Dictionary(all)
    }

    /// The same amount of work, with a new salt.
    fn fresh(&self) -> Kdf {
        let mut next = self.clone();
        let (Kdf::Aes { salt, .. } | Kdf::Argon2 { salt, .. }) = &mut next;
        *salt = random::<32>().to_vec();
        next
    }
}

pub(crate) struct Header {
    pub cipher: Cipher,
    pub is_packed: bool,
    pub seed: [u8; 32],
    pub nonce: Vec<u8>,
    pub kdf: Kdf,
    pub public: Option<Dictionary>,
}

const END: [u8; 4] = *b"\r\n\r\n";

impl Header {
    pub fn fresh(cipher: Cipher, is_packed: bool, kdf: &Kdf, public: Option<Dictionary>) -> Header {
        Header { cipher, is_packed, seed: random(), nonce: cipher.nonce(), kdf: kdf.fresh(), public }
    }

    /// Gives back how long it is, too.
    pub fn read(bytes: &[u8]) -> Result<(Header, usize)> {
        let mut from = Reader::new(bytes);
        let (mut cipher, mut is_packed, mut seed, mut nonce, mut kdf, mut public) = (None, None, None, None, None, None);
        loop {
            let kind = from.u8()?;
            let length = from.u32()? as usize;
            let value = from.take(length)?;
            match kind {
                0 => break,
                2 => cipher = Some(Cipher::read(value)?),
                3 => {
                    is_packed = Some(match value {
                        [0, 0, 0, 0] => false,
                        [1, 0, 0, 0] => true,
                        _ => return Err(Wrong::Unknown("another way of packing".into())),
                    })
                }
                4 => seed = value.try_into().ok(),
                7 => nonce = Some(value.to_vec()),
                11 => kdf = Some(Kdf::read(&Dictionary::read(value)?)?),
                12 => public = Some(Dictionary::read(value)?),
                1 => {}
                _ => return Err(Wrong::Unknown(format!("a header of kind {kind}"))),
            }
        }
        let lacks = Wrong::Damaged("its beginning is not complete");
        let header = Header {
            cipher: cipher.ok_or(lacks.clone())?,
            is_packed: is_packed.ok_or(lacks.clone())?,
            seed: seed.ok_or(lacks.clone())?,
            nonce: nonce.ok_or(lacks.clone())?,
            kdf: kdf.ok_or(lacks)?,
            public,
        };
        Ok((header, from.at))
    }

    pub fn write(&self, out: &mut Vec<u8>) {
        let mut add = |kind: u8, value: &[u8]| {
            out.push(kind);
            out.extend((value.len() as u32).to_le_bytes());
            out.extend(value);
        };
        add(2, &self.cipher.id());
        add(3, &u32::from(self.is_packed).to_le_bytes());
        add(4, &self.seed);
        add(7, &self.nonce);
        add(11, &self.kdf.write().write());
        if let Some(public) = &self.public {
            add(12, &public.write());
        }
        add(0, &END);
    }
}
