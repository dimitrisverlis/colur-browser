//! Files of the time before KDBX 4 (2015 and earlier, but many people still have one). They are only read, and become new ones on the way.

use super::inner::{unpack, Stream};
use super::key::{same, sha256};
use super::{most, tree, Binary, Cipher, Composite, Element, File, Kdf, Reader, Result, Wrong};
use crate::time;
use base64::prelude::*;
use zeroize::Zeroizing;

#[derive(Default)]
struct Header {
    cipher: Option<Cipher>,
    is_packed: bool,
    seed: Vec<u8>,
    salt: Vec<u8>,
    rounds: u64,
    nonce: Vec<u8>,
    stream_key: Vec<u8>,
    begins: Vec<u8>,
    stream: u32,
}

fn header(from: &mut Reader) -> Result<Header> {
    let odd = |_| Wrong::Damaged("its beginning cannot be read");
    let mut header = Header::default();
    loop {
        let kind = from.u8()?;
        let length = usize::from(from.u16()?);
        let value = from.take(length)?;
        match kind {
            0 => return Ok(header),
            2 => header.cipher = Some(Cipher::read(value)?),
            3 => header.is_packed = value.first() == Some(&1),
            4 => header.seed = value.into(),
            5 => header.salt = value.into(),
            6 => header.rounds = u64::from_le_bytes(value.try_into().map_err(odd)?),
            7 => header.nonce = value.into(),
            8 => header.stream_key = value.into(),
            9 => header.begins = value.into(),
            10 => header.stream = u32::from_le_bytes(value.try_into().map_err(odd)?),
            _ => {}
        }
    }
}

/// Pieces with a sum each. It does not say who has written them.
fn pieces(bytes: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let mut from = Reader::new(bytes);
    let mut all = Zeroizing::new(Vec::with_capacity(bytes.len()));
    loop {
        from.u32()?;
        let sum = from.take(32)?;
        let length = from.u32()? as usize;
        if length == 0 {
            return Ok(all);
        }
        let part = from.take(length)?;
        if !same(&sha256(&[part]), sum) {
            return Err(Wrong::Damaged("a part of it was changed"));
        }
        all.extend(part);
    }
}

pub fn open(bytes: &[u8], version: (u16, u16), key: &Composite) -> Result<File> {
    let mut from = Reader::new(bytes);
    from.take(12)?;
    let header = header(&mut from)?;
    let cipher = header.cipher.ok_or(Wrong::Damaged("its beginning is not complete"))?;
    let worked = key.work(&Kdf::Aes { rounds: header.rounds, salt: header.salt })?;
    let key = Zeroizing::new(sha256(&[&header.seed, &worked[..]]));
    let locked = &bytes[from.at..];
    let open = cipher.open(&key, &header.nonce, locked)?;
    if open.len() < 32 || header.begins.len() != 32 || !same(&open[..32], &header.begins) {
        return Err(Wrong::Key);
    }
    let packed = pieces(&open[32..])?;
    let words = if header.is_packed { unpack(&packed, most::OPEN)? } else { packed };
    let mut tree = tree::read(&words, Stream::new(header.stream, &header.stream_key)?)?;
    let binaries = lift(&mut tree)?;
    tree.weigh()?;
    tree.walk(&mut renew);
    let _ = version;
    Ok(File { version: (4, 0), cipher, is_packed: true, kdf: Kdf::usual(), public: None, binaries, tree })
}

/// The files stood in the tree itself, with numbers that could have gaps.
fn lift(tree: &mut Element) -> Result<Vec<Binary>> {
    let odd = Wrong::Damaged("a file in it cannot be read");
    let meta = tree.child_mut("Meta");
    meta.take(|one| one.name == "HeaderHash");
    let all = meta.take(|one| one.name == "Binaries").into_iter().flat_map(|mut list| list.take(|one| one.name == "Binary")).collect::<Vec<_>>();
    let mut binaries = Vec::new();
    let mut names = Vec::new();
    // Each of them is packed on its own, so all together have to be counted.
    let mut left = most::OPEN;
    for one in all {
        let bytes = Zeroizing::new(BASE64_STANDARD.decode(one.text().trim()).map_err(|_| odd.clone())?);
        let bytes = if one.attribute("Compressed").is_some_and(|value| value.eq_ignore_ascii_case("true")) { unpack(&bytes, left)? } else { bytes };
        left = left.checked_sub(bytes.len() as u64).ok_or(Wrong::TooMuch)?;
        names.push(one.attribute("ID").unwrap_or_default().to_string());
        binaries.push(Binary { is_secret: true, bytes });
    }
    tree.walk(&mut |one| {
        if one.name == "Value" {
            if let Some(at) = one.attribute("Ref").and_then(|name| names.iter().position(|other| other == name)) {
                one.set_attribute("Ref", &at.to_string());
            }
        }
    });
    Ok(binaries)
}

/// Times stood there as words.
fn renew(one: &mut Element) {
    if (one.name.ends_with("Time") || one.name.ends_with("Changed")) && one.elements().next().is_none() {
        if let Some(when) = time::from_words(one.text()) {
            one.set_text(&time::to_file(when));
        }
    }
}
