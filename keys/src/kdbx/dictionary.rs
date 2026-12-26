//! A small list of named values, as KeePass writes it into the open part of a file.

use super::{Reader, Result, Wrong};

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    U32(u32),
    U64(u64),
    Bool(bool),
    I32(i32),
    I64(i64),
    Words(String),
    Bytes(Vec<u8>),
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Dictionary(pub Vec<(String, Value)>);

const VERSION: u16 = 0x0100;

impl Dictionary {
    pub fn get(&self, name: &str) -> Option<&Value> {
        self.0.iter().find(|(key, _)| key == name).map(|(_, value)| value)
    }

    pub fn read(bytes: &[u8]) -> Result<Dictionary> {
        let mut from = Reader::new(bytes);
        // The second half of the number may be newer: then there is only more to skip.
        if from.u16()? & 0xFF00 > VERSION & 0xFF00 {
            return Err(Wrong::Unknown("a newer list of values".into()));
        }
        let mut all = Vec::new();
        loop {
            let kind = from.u8()?;
            if kind == 0 {
                return Ok(Dictionary(all));
            }
            let length = from.u32()? as usize;
            let name = String::from_utf8_lossy(from.take(length)?).into_owned();
            let length = from.u32()? as usize;
            let value = from.take(length)?;
            let odd = |_| Wrong::Damaged("a value has the wrong length");
            all.push((
                name,
                match kind {
                    0x04 => Value::U32(u32::from_le_bytes(value.try_into().map_err(odd)?)),
                    0x05 => Value::U64(u64::from_le_bytes(value.try_into().map_err(odd)?)),
                    0x08 => Value::Bool(value.first().is_some_and(|&byte| byte != 0)),
                    0x0C => Value::I32(i32::from_le_bytes(value.try_into().map_err(odd)?)),
                    0x0D => Value::I64(i64::from_le_bytes(value.try_into().map_err(odd)?)),
                    0x18 => Value::Words(String::from_utf8_lossy(value).into_owned()),
                    0x42 => Value::Bytes(value.to_vec()),
                    _ => return Err(Wrong::Unknown(format!("a value of kind {kind}"))),
                },
            ));
        }
    }

    pub fn write(&self) -> Vec<u8> {
        let mut out = VERSION.to_le_bytes().to_vec();
        for (name, value) in &self.0 {
            let (kind, bytes) = match value {
                Value::U32(number) => (0x04, number.to_le_bytes().to_vec()),
                Value::U64(number) => (0x05, number.to_le_bytes().to_vec()),
                Value::Bool(is) => (0x08, vec![u8::from(*is)]),
                Value::I32(number) => (0x0C, number.to_le_bytes().to_vec()),
                Value::I64(number) => (0x0D, number.to_le_bytes().to_vec()),
                Value::Words(words) => (0x18, words.as_bytes().to_vec()),
                Value::Bytes(bytes) => (0x42, bytes.clone()),
            };
            out.push(kind);
            for part in [name.as_bytes(), &bytes] {
                out.extend((part.len() as u32).to_le_bytes());
                out.extend(part);
            }
        }
        out.push(0);
        out
    }
}
