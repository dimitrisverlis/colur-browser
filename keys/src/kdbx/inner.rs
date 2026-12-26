//! What stands before the tree inside the locked part: the second lock around each password, and the files.

use super::key::{sha256, sha512};
use super::{random, Binary, Reader, Result, Wrong};
use chacha20::cipher::{KeyIvInit, StreamCipher};
use chacha20::ChaCha20;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use salsa20::Salsa20;
use std::io::{Read, Write};
use zeroize::Zeroizing;

/// Every password in the tree is locked once more, one after the other, with one long key.
pub(crate) enum Stream {
    Salsa20(Box<Salsa20>),
    ChaCha20(Box<ChaCha20>),
    /// For a tree without anything locked in it.
    None,
}

const SALSA_NONCE: [u8; 8] = [0xE8, 0x30, 0x09, 0x4B, 0x97, 0x20, 0x5D, 0x2A];

impl Stream {
    pub fn new(kind: u32, key: &[u8]) -> Result<Stream> {
        match kind {
            0 => Ok(Stream::None),
            2 => Ok(Stream::Salsa20(Box::new(Salsa20::new(&sha256(&[key]).into(), &SALSA_NONCE.into())))),
            3 => {
                let all = Zeroizing::new(sha512(&[key]));
                Ok(Stream::ChaCha20(Box::new(ChaCha20::new_from_slices(&all[..32], &all[32..44]).expect("both have the right length"))))
            }
            _ => Err(Wrong::Unknown("another lock around each password".into())),
        }
    }

    pub fn turn(&mut self, bytes: &mut [u8]) {
        match self {
            Stream::Salsa20(stream) => stream.apply_keystream(bytes),
            Stream::ChaCha20(stream) => stream.apply_keystream(bytes),
            Stream::None => {}
        }
    }
}

/// Gives back how long it is, too.
pub fn read(bytes: &[u8]) -> Result<(Stream, Vec<Binary>, usize)> {
    let mut from = Reader::new(bytes);
    let (mut kind, mut key, mut binaries) = (0, Zeroizing::new(vec![]), vec![]);
    loop {
        let what = from.u8()?;
        let length = from.u32()? as usize;
        let value = from.take(length)?;
        match what {
            0 => return Ok((Stream::new(kind, &key)?, binaries, from.at)),
            1 => kind = u32::from_le_bytes(value.try_into().map_err(|_| Wrong::Damaged("the lock around each password is not written down"))?),
            2 => key = Zeroizing::new(value.to_vec()),
            3 => {
                let (flags, bytes) = value.split_first().ok_or(Wrong::Damaged("a file in it is empty"))?;
                binaries.push(Binary { is_secret: flags & 1 == 1, bytes: Zeroizing::new(bytes.to_vec()) });
            }
            _ => return Err(Wrong::Unknown(format!("an inner header of kind {what}"))),
        }
    }
}

pub fn write(binaries: &[Binary], out: &mut Vec<u8>) -> Stream {
    let key = Zeroizing::new(random::<64>());
    let mut add = |kind: u8, parts: &[&[u8]]| {
        out.push(kind);
        out.extend((parts.iter().map(|part| part.len()).sum::<usize>() as u32).to_le_bytes());
        parts.iter().for_each(|part| out.extend(*part));
    };
    add(1, &[&3_u32.to_le_bytes()]);
    add(2, &[&key[..]]);
    for Binary { is_secret, bytes } in binaries {
        add(3, &[&[u8::from(*is_secret)], bytes]);
    }
    add(0, &[]);
    Stream::new(3, &key[..]).expect("this kind is known")
}

/// So much can come out of a small file that was made to fill the memory.
const LARGEST: u64 = 1 << 30;

pub fn unpack(packed: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    // Some programs say that a file with nothing in it is packed, too.
    if packed.is_empty() {
        return Ok(Zeroizing::new(vec![]));
    }
    let mut open = Zeroizing::new(Vec::with_capacity(packed.len() * 4));
    let odd = |_| Wrong::Damaged("it cannot be unpacked");
    GzDecoder::new(packed).take(LARGEST).read_to_end(&mut open).map_err(odd)?;
    if open.len() as u64 == LARGEST {
        return Err(Wrong::Unknown("more memory than such a file should".into()));
    }
    Ok(open)
}

pub fn pack(open: &[u8]) -> Zeroizing<Vec<u8>> {
    let mut packer = GzEncoder::new(Vec::with_capacity(open.len() / 2), Compression::default());
    packer.write_all(open).and_then(|()| packer.finish()).map(Zeroizing::new).expect("memory does not fail")
}
