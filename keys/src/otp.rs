//! The codes of six digits that change every half a minute (TOTP, RFC 6238). The secret for them stands in the file as an address, in the way that
//! KeePassXC and the programs for the phone read it.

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
