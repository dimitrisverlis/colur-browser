//! What ssh, Git and others ask of whoever keeps the keys: which ones there are, and a signature. A key itself never leaves
//! (draft-miller-ssh-agent).

use signature::Signer;
use ssh_key::private::KeypairData;
use ssh_key::public::KeyData;
use ssh_key::{HashAlg, PrivateKey, PublicKey, Signature};

const FAILURE: u8 = 5;
const WHICH: u8 = 11;
const THESE: u8 = 12;
const SIGN: u8 = 13;
const SIGNED: u8 = 14;
/// How an RSA key signs. Without either it would be SHA-1, which nobody should accept any more.
const WITH_256: u32 = 2;
const WITH_512: u32 = 4;

/// No question is longer than that. A commit is only signed by its sum.
pub const LONGEST: usize = 256 << 10;

/// One key as others may see it.
#[derive(Debug, Clone, PartialEq)]
pub struct Known {
    pub public: KeyData,
    pub name: String,
}

/// What somebody wants to have signed.
#[derive(Debug, Clone, PartialEq)]
pub struct Wanted {
    pub public: KeyData,
    pub what: What,
}

/// What it is for, as far as it says so.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum What {
    /// Signing in somewhere under this name.
    SignIn(String),
    /// A signature on something, with the word for its kind: `git` for a commit.
    Paper(String),
    Unknown,
}

pub trait Keys {
    fn known(&self) -> Vec<Known>;
    /// The key, after somebody has said yes. Nothing when they have not.
    fn give(&self, wanted: &Wanted) -> Option<PrivateKey>;
}

/// The next part: its length, and then so many bytes.
fn part<'a>(rest: &mut &'a [u8]) -> Option<&'a [u8]> {
    let (length, after) = rest.split_first_chunk::<4>()?;
    let (part, after) = after.split_at_checked(u32::from_be_bytes(*length) as usize)?;
    *rest = after;
    Some(part)
}

fn text(rest: &mut &[u8]) -> Option<String> {
    Some(String::from_utf8_lossy(part(rest)?).into_owned())
}

fn put(answer: &mut Vec<u8>, part: &[u8]) {
    answer.extend((part.len() as u32).to_be_bytes());
    answer.extend(part);
}

/// Looks into the bytes that are to be signed. Whoever asks could write anything there, but it is what gets signed.
fn what_is(data: &[u8]) -> What {
    if let Some(mut rest) = data.strip_prefix(b"SSHSIG") {
        return text(&mut rest).map_or(What::Unknown, What::Paper);
    }
    let sign_in = || {
        let mut rest = data;
        let _session = part(&mut rest)?;
        // SSH_MSG_USERAUTH_REQUEST
        rest = rest.strip_prefix(&[50])?;
        text(&mut rest)
    };
    sign_in().map_or(What::Unknown, What::SignIn)
}

fn sign(key: &PrivateKey, data: &[u8], how: u32) -> Option<Signature> {
    match key.key_data() {
        KeypairData::Rsa(pair) => {
            let kind = if how & WITH_512 != 0 || how & WITH_256 == 0 { HashAlg::Sha512 } else { HashAlg::Sha256 };
            (pair, Some(kind)).try_sign(data).ok()
        }
        _ => key.try_sign(data).ok(),
    }
}

fn these(all: &[Known]) -> Option<Vec<u8>> {
    let mut answer = vec![THESE];
    answer.extend((all.len() as u32).to_be_bytes());
    for one in all {
        put(&mut answer, &PublicKey::from(one.public.clone()).to_bytes().ok()?);
        put(&mut answer, one.name.as_bytes());
    }
    Some(answer)
}

fn signed(keys: &impl Keys, mut rest: &[u8]) -> Option<Vec<u8>> {
    let (public, data) = (part(&mut rest)?, part(&mut rest)?);
    let how = u32::from_be_bytes(*rest.first_chunk()?);
    let public = PublicKey::from_bytes(public).ok()?.key_data().clone();
    let key = keys.give(&Wanted { public: public.clone(), what: what_is(data) })?;
    if key.public_key().key_data() != &public {
        return None;
    }
    let mut answer = vec![SIGNED];
    put(&mut answer, &Vec::<u8>::try_from(sign(&key, data, how)?).ok()?);
    Some(answer)
}

/// One question without its length, and the answer without its length.
pub fn answer(keys: &impl Keys, question: &[u8]) -> Vec<u8> {
    let answer = match question.split_first() {
        Some((&WHICH, _)) => these(&keys.known()),
        Some((&SIGN, rest)) => signed(keys, rest),
        // Adding and removing keys, and everything newer.
        _ => None,
    };
    answer.unwrap_or_else(|| vec![FAILURE])
}
