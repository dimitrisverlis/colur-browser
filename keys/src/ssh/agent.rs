//! What ssh, Git and others ask of whoever keeps the keys: which ones there are, and a signature. A key itself never leaves
//! (draft-miller-ssh-agent). ssh also says with which server it is talking (PROTOCOL.agent of OpenSSH).

use signature::{Signer, Verifier};
use ssh_key::private::KeypairData;
use ssh_key::public::KeyData;
use ssh_key::{HashAlg, PrivateKey, PublicKey, Signature};

const FAILURE: u8 = 5;
const DONE: u8 = 6;
const WHICH: u8 = 11;
const THESE: u8 = 12;
const SIGN: u8 = 13;
const SIGNED: u8 = 14;
const MORE: u8 = 27;
const BIND: &str = "session-bind@openssh.com";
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
    /// The key of the server where they want to sign in, if ssh has proved that it is talking with that one.
    pub server: Option<KeyData>,
    pub from: Where,
}

/// Where a question comes from.
#[derive(Debug, Clone, PartialEq, Default)]
pub enum Where {
    #[default]
    Here,
    /// From a server. Somebody has signed in there with `ssh -A`, and whoever has that server can ask for signatures through ssh as long as that
    /// lasts.
    Afar(Option<KeyData>),
}

/// What is known about one connection to us, from what was said on it before.
#[derive(Debug, Default)]
pub struct Line {
    /// The key of the server, and the number of the conversation with it.
    bound: Option<(KeyData, Vec<u8>)>,
    from: Where,
}

impl Line {
    /// ssh says that as the first thing, before a server can say anything here. So nothing that comes later takes back that one asks.
    fn bind(&mut self, mut rest: &[u8]) -> Option<()> {
        let (host, session, proof) = (part(&mut rest)?, part(&mut rest)?.to_vec(), part(&mut rest)?);
        let is_from_afar = *rest.first()? != 0;
        let host = PublicKey::from_bytes(host).ok().map(|host| host.key_data().clone());
        let is_proved = Signature::try_from(proof).ok().zip(host.as_ref()).is_some_and(|(proof, host)| host.verify(&session, &proof).is_ok());
        let host = host.filter(|_| is_proved);
        if is_from_afar && self.from == Where::Here {
            self.from = Where::Afar(host.clone());
        }
        self.bound = host.map(|host| (host, session));
        self.bound.as_ref().map(drop)
    }

    /// The server for whose conversation this is.
    fn server_of(&self, data: &[u8]) -> Option<KeyData> {
        let (host, session) = self.bound.as_ref()?;
        let mut rest = data;
        (part(&mut rest)? == session).then(|| host.clone())
    }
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

fn signed(keys: &impl Keys, line: &Line, mut rest: &[u8]) -> Option<Vec<u8>> {
    let (public, data) = (part(&mut rest)?, part(&mut rest)?);
    let how = u32::from_be_bytes(*rest.first_chunk()?);
    let public = PublicKey::from_bytes(public).ok()?.key_data().clone();
    let what = what_is(data);
    let server = if matches!(what, What::SignIn(_)) { line.server_of(data) } else { None };
    let key = keys.give(&Wanted { public: public.clone(), what, server, from: line.from.clone() })?;
    if key.public_key().key_data() != &public {
        return None;
    }
    let mut answer = vec![SIGNED];
    put(&mut answer, &Vec::<u8>::try_from(sign(&key, data, how)?).ok()?);
    Some(answer)
}

/// Says with which server it is talking.
fn bound(line: &mut Line, mut rest: &[u8]) -> Option<Vec<u8>> {
    if part(&mut rest)? != BIND.as_bytes() {
        return None;
    }
    line.bind(rest).map(|()| vec![DONE])
}

/// One question without its length, and the answer without its length.
pub fn answer(keys: &impl Keys, line: &mut Line, question: &[u8]) -> Vec<u8> {
    let answer = match question.split_first() {
        Some((&WHICH, _)) => these(&keys.known()),
        Some((&SIGN, rest)) => signed(keys, line, rest),
        Some((&MORE, rest)) => bound(line, rest),
        // Adding and removing keys, and everything newer.
        _ => None,
    };
    answer.unwrap_or_else(|| vec![FAILURE])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::key::make;
    use std::cell::RefCell;

    /// Gives everything, and remembers what it was asked.
    struct All(PrivateKey, RefCell<Vec<Wanted>>);

    impl Keys for All {
        fn known(&self) -> Vec<Known> {
            vec![Known { public: self.0.public_key().key_data().clone(), name: "one".into() }]
        }
        fn give(&self, wanted: &Wanted) -> Option<PrivateKey> {
            self.1.borrow_mut().push(wanted.clone());
            Some(self.0.clone())
        }
    }

    fn parts(all: &[&[u8]]) -> Vec<u8> {
        let mut bytes = vec![];
        all.iter().for_each(|part| put(&mut bytes, part));
        bytes
    }

    fn bind(host: &PrivateKey, session: &[u8], proof: &[u8], is_from_afar: bool) -> Vec<u8> {
        let proof = Vec::<u8>::try_from(host.try_sign(proof).unwrap()).unwrap();
        [&[MORE][..], &parts(&[BIND.as_bytes(), &host.public_key().to_bytes().unwrap(), session, &proof]), &[u8::from(is_from_afar)]].concat()
    }

    fn sign_in(key: &PrivateKey, session: &[u8], user: &str) -> Vec<u8> {
        let public = key.public_key().to_bytes().unwrap();
        let data = [&parts(&[session])[..], &[50], &parts(&[user.as_bytes(), b"ssh-connection", b"publickey"]), &[1], &parts(&[b"ssh-ed25519", &public])].concat();
        [&[SIGN][..], &parts(&[&public, &data]), &[0; 4]].concat()
    }

    #[test]
    fn it_knows_with_which_server_ssh_is_talking() {
        let (keys, host, other) = (All(make("maria"), RefCell::default()), make("host"), make("other"));
        let of = |host: &PrivateKey| Some(host.public_key().key_data().clone());
        let last = || keys.1.borrow().last().unwrap().clone();
        let mut line = Line::default();
        assert_eq!(answer(&keys, &mut line, &sign_in(&keys.0, b"first", "git"))[0], SIGNED);
        assert_eq!((last().what, last().server, last().from), (What::SignIn("git".into()), None, Where::Here));

        assert_eq!(answer(&keys, &mut line, &bind(&host, b"first", b"first", false)), [DONE]);
        answer(&keys, &mut line, &sign_in(&keys.0, b"first", "git"));
        assert_eq!((last().server, last().from), (of(&host), Where::Here));
        // For another conversation than the one that was named, and with a proof for another one.
        answer(&keys, &mut line, &sign_in(&keys.0, b"second", "git"));
        assert_eq!(last().server, None);
        assert_eq!(answer(&keys, &mut line, &bind(&other, b"second", b"first", false)), [FAILURE]);
        answer(&keys, &mut line, &sign_in(&keys.0, b"second", "git"));
        assert_eq!(last().server, None);

        // A server asks. Whatever it says afterwards, it stays one.
        let mut line = Line::default();
        answer(&keys, &mut line, &bind(&host, b"first", b"first", true));
        answer(&keys, &mut line, &bind(&other, b"second", b"second", false));
        answer(&keys, &mut line, &sign_in(&keys.0, b"second", "root"));
        assert_eq!((last().server, last().from), (of(&other), Where::Afar(of(&host))));
        // Also without a proof that we understand.
        let mut line = Line::default();
        assert_eq!(answer(&keys, &mut line, &bind(&host, b"first", b"another", true)), [FAILURE]);
        answer(&keys, &mut line, &sign_in(&keys.0, b"first", "root"));
        assert_eq!(last().from, Where::Afar(None));
    }
}
