//! The locked part comes in pieces, each with a seal of its own, so that nothing in it can be changed or left out.

use super::key::{same, Secrets};
use super::{Reader, Result, Wrong};

const SIZE: usize = 1 << 20;

pub fn read(bytes: &[u8], secrets: &Secrets) -> Result<Vec<u8>> {
    let mut from = Reader::new(bytes);
    let mut all = Vec::with_capacity(bytes.len());
    for number in 0.. {
        let seal = from.take(32)?;
        let length = from.u32()? as usize;
        let part = from.take(length)?;
        if !same(&secrets.sum_of_block(number, part), seal) {
            return Err(Wrong::Damaged("a part of it was changed"));
        }
        if part.is_empty() {
            break;
        }
        all.extend(part);
    }
    Ok(all)
}

pub fn write(bytes: &[u8], secrets: &Secrets, out: &mut Vec<u8>) {
    for (number, part) in bytes.chunks(SIZE).chain([&[][..]]).enumerate() {
        out.extend(secrets.sum_of_block(number as u64, part));
        out.extend((part.len() as u32).to_le_bytes());
        out.extend(part);
    }
}
