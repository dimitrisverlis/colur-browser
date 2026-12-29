//! The codes of six digits that change every half a minute (TOTP, RFC 6238). The secret for them stands in the file as an address, in the way that
//! KeePassXC and the programs for the phone read it.

use base64::prelude::*;
use hmac::{Hmac, Mac};
use sha1::Sha1;
use sha2::{Sha256, Sha512};
use zeroize::Zeroizing;

#[derive(Debug, Clone, PartialEq)]
pub struct Codes {
    secret: Zeroizing<Vec<u8>>,
    digits: u32,
    period: u64,
    kind: Sum,
    /// Steam writes its codes with letters of its own.
    is_steam: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Sum {
    Sha1,
    Sha256,
    Sha512,
}

const STEAM: &[u8] = b"23456789BCDFGHJKMNPQRTVWXY";

fn base32(words: &str) -> Option<Vec<u8>> {
    let (mut all, mut held, mut bits) = (vec![], 0_u32, 0);
    for letter in words.bytes().filter(|letter| !matches!(letter, b' ' | b'-' | b'=')) {
        let value = match letter.to_ascii_uppercase() {
            letter @ b'A'..=b'Z' => letter - b'A',
            letter @ b'2'..=b'7' => letter - b'2' + 26,
            _ => return None,
        };
        held = held << 5 | u32::from(value);
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            all.push((held >> bits) as u8);
        }
    }
    (!all.is_empty()).then_some(all)
}

fn plain(words: &str) -> String {
    let mut bytes = words.bytes();
    let mut all = Vec::new();
    while let Some(byte) = bytes.next() {
        all.push(match byte {
            b'%' => {
                let two = [bytes.next(), bytes.next()].map(|digit| digit.and_then(|digit| (digit as char).to_digit(16)));
                match two {
                    [Some(first), Some(second)] => (first << 4 | second) as u8,
                    _ => b'%',
                }
            }
            b'+' => b' ',
            _ => byte,
        });
    }
    String::from_utf8_lossy(&all).into_owned()
}

impl Codes {
    /// From an address (`otpauth://totp/…?secret=…`), or from the bare secret that a site shows below its picture.
    pub fn read(words: &str) -> Option<Codes> {
        let words = words.trim();
        let mut codes = Codes { secret: Zeroizing::new(vec![]), digits: 6, period: 30, kind: Sum::Sha1, is_steam: false };
        let Some(rest) = words.strip_prefix("otpauth://").or_else(|| words.strip_prefix("OTPAUTH://")) else {
            codes.secret = Zeroizing::new(base32(words)?);
            // Fewer bytes than that are no secret but some other word.
            return (codes.secret.len() >= 5).then_some(codes);
        };
        let (place, asked) = rest.split_once('?')?;
        if !place.to_ascii_lowercase().starts_with("totp/") && !place.eq_ignore_ascii_case("totp") {
            return None;
        }
        for (name, value) in asked.split('&').filter_map(|part| part.split_once('=')) {
            let value = plain(value);
            match name.to_ascii_lowercase().as_str() {
                "secret" => codes.secret = Zeroizing::new(base32(&value)?),
                "digits" => codes.digits = value.parse().ok().filter(|digits| (4..=10).contains(digits))?,
                "period" => codes.period = value.parse().ok().filter(|period| *period > 0)?,
                "algorithm" => {
                    codes.kind = match value.to_ascii_uppercase().replace('-', "").as_str() {
                        "SHA1" | "HMACSHA1" => Sum::Sha1,
                        "SHA256" | "HMACSHA256" => Sum::Sha256,
                        "SHA512" | "HMACSHA512" => Sum::Sha512,
                        _ => return None,
                    }
                }
                "encoder" => codes.is_steam = value.eq_ignore_ascii_case("steam"),
                "issuer" if value == "Steam" => codes.is_steam = true,
                _ => {}
            }
        }
        (!codes.secret.is_empty()).then_some(codes)
    }

    /// The code at this second, and for how many more it counts.
    pub fn at(&self, now: i64) -> (String, u64) {
        let now = now.max(0) as u64;
        let step = (now / self.period).to_be_bytes();
        let sum = match self.kind {
            Sum::Sha1 => <Hmac<Sha1> as Mac>::new_from_slice(&self.secret).map(|sum| sum.chain_update(step).finalize().into_bytes().to_vec()),
            Sum::Sha256 => <Hmac<Sha256> as Mac>::new_from_slice(&self.secret).map(|sum| sum.chain_update(step).finalize().into_bytes().to_vec()),
            Sum::Sha512 => <Hmac<Sha512> as Mac>::new_from_slice(&self.secret).map(|sum| sum.chain_update(step).finalize().into_bytes().to_vec()),
        }
        .expect("any length is a key");
        let at = usize::from(sum[sum.len() - 1] & 15);
        let mut number = u32::from_be_bytes(sum[at..at + 4].try_into().unwrap()) & 0x7FFF_FFFF;
        let code = if self.is_steam {
            (0..5)
                .map(|_| {
                    let letter = STEAM[number as usize % STEAM.len()];
                    number /= STEAM.len() as u32;
                    letter as char
                })
                .collect()
        } else {
            format!("{:0width$}", u64::from(number) % 10_u64.pow(self.digits), width = self.digits as usize)
        };
        (code, self.period - now % self.period)
    }
}

/* ---- Moving out of Google Authenticator. It puts several secrets at once into one square code, in a small language of Google's own (protocol buffers): each
 * piece says its number and its kind, and then how long it is or its value. */

/// Nobody has more of them in one picture.
const MOST: usize = 100;

struct Pieces<'a>(&'a [u8]);

enum Piece<'a> {
    Number(u64),
    Bytes(&'a [u8]),
}

impl<'a> Pieces<'a> {
    fn number(&mut self) -> Option<u64> {
        let mut all = 0_u64;
        for at in 0..10 {
            let (&byte, rest) = self.0.split_first()?;
            self.0 = rest;
            all |= u64::from(byte & 0x7F).checked_shl(at * 7)?;
            if byte & 0x80 == 0 {
                return Some(all);
            }
        }
        None
    }

    fn take(&mut self, count: usize) -> Option<&'a [u8]> {
        let (piece, rest) = self.0.split_at_checked(count)?;
        self.0 = rest;
        Some(piece)
    }
}

impl<'a> Iterator for Pieces<'a> {
    type Item = (u64, Piece<'a>);

    /// Ends also at the first one that makes no sense.
    fn next(&mut self) -> Option<Self::Item> {
        let head = self.number()?;
        let piece = match head & 7 {
            0 => Piece::Number(self.number()?),
            1 => Piece::Bytes(self.take(8)?),
            2 => {
                let length = self.number()?;
                Piece::Bytes(self.take(usize::try_from(length).ok()?)?)
            }
            5 => Piece::Bytes(self.take(4)?),
            _ => return None,
        };
        Some((head >> 3, piece))
    }
}

fn to_base32(bytes: &[u8]) -> String {
    const LETTERS: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bit = |at: usize| bytes.get(at / 8).is_some_and(|byte| byte >> (7 - at % 8) & 1 == 1);
    (0..bytes.len() * 8).step_by(5).map(|from| LETTERS[(from..from + 5).fold(0, |all, at| all << 1 | usize::from(bit(at)))] as char).collect()
}

/// A word of somebody's for a place in an address.
fn quoted(words: &str) -> String {
    words.bytes().map(|byte| if byte.is_ascii_alphanumeric() || b"-_.~@".contains(&byte) { (byte as char).to_string() } else { format!("%{byte:02X}") }).collect()
}

/// Each account out of such a picture, as the address that all others know (`Codes::read`). Only those that go by the time: the others count, and that would
/// not fit any more after the first use elsewhere.
pub fn moved(words: &str) -> Vec<String> {
    let Some(data) = words.trim().strip_prefix("otpauth-migration://offline?").and_then(|asked| asked.split('&').find_map(|part| part.strip_prefix("data="))) else { return vec![] };
    let Ok(bytes) = BASE64_STANDARD_NO_PAD.decode(plain(data).replace(' ', "+").trim_end_matches('=')).map(Zeroizing::new) else { return vec![] };
    let accounts = Pieces(&bytes).filter_map(|(number, piece)| if let (1, Piece::Bytes(one)) = (number, piece) { Some(one) } else { None });
    accounts.take(MOST).filter_map(one_moved).collect()
}

fn one_moved(bytes: &[u8]) -> Option<String> {
    let (mut secret, mut name, mut issuer, mut kind, mut digits, mut counts) = (&[][..], String::new(), String::new(), "SHA1", 6, false);
    for (number, piece) in Pieces(bytes) {
        match (number, piece) {
            (1, Piece::Bytes(bytes)) => secret = bytes,
            (2, Piece::Bytes(bytes)) => name = String::from_utf8_lossy(bytes).into_owned(),
            (3, Piece::Bytes(bytes)) => issuer = String::from_utf8_lossy(bytes).into_owned(),
            (4, Piece::Number(which)) => kind = *["SHA1", "SHA1", "SHA256", "SHA512"].get(which as usize)?,
            (5, Piece::Number(2)) => digits = 8,
            (6, Piece::Number(which)) => counts = which == 1,
            _ => {}
        }
    }
    if secret.is_empty() || counts {
        return None;
    }
    let mut address = format!("otpauth://totp/{}?secret={}", quoted(if name.is_empty() { &issuer } else { &name }), to_base32(secret));
    for (name, value, usual) in [("issuer", quoted(&issuer), ""), ("algorithm", kind.into(), "SHA1"), ("digits", digits.to_string(), "6")] {
        if value != usual {
            address += &format!("&{name}={value}");
        }
    }
    Some(address)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The examples that stand in RFC 6238.
    #[test]
    fn the_codes_are_those_of_the_rule() {
        let secrets = ["12345678901234567890", "12345678901234567890123456789012", "1234567890123456789012345678901234567890123456789012345678901234"];
        for (kind, secret, codes) in [
            (Sum::Sha1, secrets[0], ["94287082", "07081804", "14050471", "89005924", "69279037", "65353130"]),
            (Sum::Sha256, secrets[1], ["46119246", "68084774", "67062674", "91819424", "90698825", "77737706"]),
            (Sum::Sha512, secrets[2], ["90693936", "25091201", "99943326", "93441116", "38618901", "47863826"]),
        ] {
            let all = Codes { secret: Zeroizing::new(secret.into()), digits: 8, period: 30, kind, is_steam: false };
            for (when, code) in [59, 1_111_111_109, 1_111_111_111, 1_234_567_890, 2_000_000_000, 20_000_000_000].into_iter().zip(codes) {
                assert_eq!(all.at(when).0, code);
            }
        }
    }

    #[test]
    fn many_come_out_of_one_picture() {
        let piece = |number: u8, bytes: &[u8]| [&[number << 3 | 2, bytes.len() as u8], bytes].concat();
        let number = |at: u8, value: u8| vec![at << 3, value];
        let one = [piece(1, b"Hello!\xDE\xAD\xBE\xEF"), piece(2, "maria@shop.test".as_bytes()), piece(3, b"The Shop"), number(4, 1), number(5, 1), number(6, 2)].concat();
        let two = [piece(1, b"12345678901234567890"), piece(2, "Μαρία".as_bytes()), number(4, 2), number(5, 2), number(6, 2), number(7, 0)].concat();
        let counting = [piece(1, b"1234567890"), piece(2, b"old"), number(6, 1)].concat();
        let all = [piece(1, &one), piece(1, &two), piece(1, &counting), number(2, 1)].concat();
        let address = format!("otpauth-migration://offline?data={}", quoted(&BASE64_STANDARD.encode(&all)));
        let found = moved(&address);
        assert_eq!(found[0], "otpauth://totp/maria@shop.test?secret=JBSWY3DPEHPK3PXP&issuer=The%20Shop");
        assert_eq!(found[1], "otpauth://totp/%CE%9C%CE%B1%CF%81%CE%AF%CE%B1?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=SHA256&digits=8");
        assert_eq!(found.len(), 2, "one that counts would not fit any more");
        assert!(found.iter().all(|address| Codes::read(address).is_some()));
        // Cut off anywhere, and with anything in it, it ends without a word.
        for length in 0..all.len() {
            moved(&format!("otpauth-migration://offline?data={}", quoted(&BASE64_STANDARD.encode(&all[..length]))));
            let mut odd = all.clone();
            odd[length] ^= 0xFF;
            moved(&format!("otpauth-migration://offline?data={}", quoted(&BASE64_STANDARD.encode(&odd))));
        }
        assert!(moved("otpauth-migration://offline?data=%%%").is_empty() && moved("otpauth://totp/a?secret=AB").is_empty());
    }

    #[test]
    fn addresses_and_bare_secrets_are_read() {
        let bare = Codes::read("jbsw y3dp-ehpk 3pxp").unwrap();
        assert_eq!(bare, Codes::read("otpauth://totp/Shop:maria?secret=JBSWY3DPEHPK3PXP&issuer=Shop").unwrap());
        assert_eq!(bare.at(0), ("282760".into(), 30));
        assert_eq!(bare.at(59).1, 1);
        let other = Codes::read("otpauth://totp/a%20b?secret=JBSWY3DPEHPK3PXP&algorithm=SHA512&digits=8&period=60").unwrap();
        assert_eq!((other.digits, other.period, other.kind), (8, 60, Sum::Sha512));
        let steam = Codes::read("otpauth://totp/Steam?secret=JBSWY3DPEHPK3PXP&issuer=Steam").unwrap();
        assert_eq!(steam.at(0).0.len(), 5);
        for odd in
            ["", "hello!", "otpauth://hotp/a?secret=JBSWY3DPEHPK3PXP", "otpauth://totp/a?digits=6", "otpauth://totp/a?secret=JBSWY3DPEHPK3PXP&digits=99", "AB"]
        {
            assert!(Codes::read(odd).is_none(), "{odd}");
        }
    }
}
