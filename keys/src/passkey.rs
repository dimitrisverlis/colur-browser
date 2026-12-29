//! Passkeys: a pair of keys for one account of one site. The site has the one half, the other half stays here and only signs what the site asks. They
//! lie in the file the way that KeePassXC writes them, so its relatives on the phone sign in with the same ones.

use crate::kdbx::sha256;
use crate::programs::tidy;
use crate::vault::{Change, Field, Id, Item, Kind, Ours, Vault, SITE, TITLE, USER};
use base64::prelude::*;
use p256::elliptic_curve::sec1::ToSec1Point;
use p256::pkcs8::{DecodePrivateKey, EncodePrivateKey, LineEnding};
use rsa::pkcs1v15;
use serde::{Deserialize, Serialize};
use signature::{SignatureEncoding, Signer};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

const CREDENTIAL: &str = "KPEX_PASSKEY_CREDENTIAL_ID";
const KEY: &str = "KPEX_PASSKEY_PRIVATE_KEY_PEM";
const PARTY: &str = "KPEX_PASSKEY_RELYING_PARTY";
const NAME: &str = "KPEX_PASSKEY_USERNAME";
const HANDLE: &str = "KPEX_PASSKEY_USER_HANDLE";
/// Whether a copy may lie on other devices, and whether one does. A site wants to hear the same about it each time.
const MAY_TRAVEL: &str = "KPEX_PASSKEY_FLAG_BE";
const TRAVELS: &str = "KPEX_PASSKEY_FLAG_BS";
/// A secret from which a site gets a key for its own locks. KeePassDX calls it that.
const MORE: &str = "KPEX_PASSKEY_PRF";
/// How the first programs with passkeys called two of them.
const EARLIER: [(&str, &str); 2] = [(CREDENTIAL, "KPEX_PASSKEY_GENERATED_USER_ID"), (NAME, "KPXC_PASSKEY_USERNAME")];

/// The number that the rules for passkeys give to the one kind of key that every site knows.
const ES256: i64 = -7;

/// Bytes, which stand in the file and in the questions as letters that fit into an address.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Letters(pub Vec<u8>);

impl Letters {
    /// Some programs write them with other signs, or with something at the end.
    pub fn read(words: &str) -> Option<Letters> {
        let plain: String = words.trim().trim_end_matches('=').chars().map(|one| if one == '+' { '-' } else if one == '/' { '_' } else { one }).collect();
        BASE64_URL_SAFE_NO_PAD.decode(plain).ok().map(Letters)
    }
}

impl std::fmt::Display for Letters {
    fn fmt(&self, to: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        to.write_str(&BASE64_URL_SAFE_NO_PAD.encode(&self.0))
    }
}

impl Serialize for Letters {
    fn serialize<S: serde::Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        to.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Letters {
    fn deserialize<D: serde::Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        Letters::read(&String::deserialize(from)?).ok_or_else(|| serde::de::Error::custom("no letters"))
    }
}

/// One that is here, for whoever chooses. Nothing in it is secret.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Shown {
    /// The thing that it belongs to.
    pub id: Id,
    pub credential: Letters,
    pub user: String,
    pub title: String,
    pub changed: i64,
}

/// What a site wants when somebody makes a new one.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Wanted {
    /// The address to which it belongs. Whether this page may speak for it, the browser has checked.
    pub site: String,
    /// What the site calls itself.
    pub title: String,
    /// Its own number for the account, and the name under which a person knows it.
    pub handle: Letters,
    pub user: String,
    pub kinds: Vec<i64>,
    /// Those that the account has already. Two in one place help nobody.
    pub not: Vec<Letters>,
    pub more: Option<Vec<Letters>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Made {
    /// The thing in which it stands now.
    pub id: Id,
    pub credential: Letters,
    pub attestation: Letters,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<Vec<Letters>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Signed {
    pub credential: Letters,
    pub data: Letters,
    pub signature: Letters,
    pub handle: Letters,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<Vec<Letters>>,
}

/// One that somebody had before for the same account, and until when.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Before {
    pub credential: Letters,
    pub user: String,
    pub until: i64,
}

/// Why none was made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wrong {
    Exists,
    /// The site wants another kind of key.
    Kind,
}

/// One as it stands in the file.
struct Passkey {
    credential: Letters,
    site: String,
    user: String,
    handle: Letters,
    key: Zeroizing<String>,
    /// The two signs about travelling, in their places.
    travel: u8,
    more: Option<Zeroizing<Vec<u8>>>,
}

fn read(mut fields: BTreeMap<String, Field>) -> Option<Passkey> {
    let mut take = |name: &str| {
        let earlier = EARLIER.iter().find(|(now, _)| *now == name).and_then(|(_, before)| fields.remove(*before));
        fields.remove(name).or(earlier).map(Field::into_words).filter(|words| !words.is_empty())
    };
    // Without a word about it a copy travels, as with the program from which the names are.
    let mut sign = |name: &str, place: u8| take(name).is_none_or(|words| words == "1" || words.eq_ignore_ascii_case("true")).then_some(place).unwrap_or(0);
    let travel = sign(MAY_TRAVEL, 0x08) | sign(TRAVELS, 0x10);
    Some(Passkey {
        credential: Letters::read(&take(CREDENTIAL)?)?,
        site: take(PARTY)?,
        user: take(NAME).unwrap_or_default(),
        handle: take(HANDLE).and_then(|words| Letters::read(&words)).unwrap_or_default(),
        key: Zeroizing::new(take(KEY)?),
        travel,
        more: take(MORE).and_then(|words| Letters::read(&words)).map(|bytes| Zeroizing::new(bytes.0)),
    })
}

/// Everything with a passkey for this site that somebody can sign in with, the newest first.
fn all(vault: &Vault, site: &str) -> Vec<(Item, Passkey)> {
    let mut all: Vec<_> = vault
        .items()
        .into_iter()
        .filter(|item| !item.is_gone && item.has.iter().any(|name| name == KEY))
        .filter_map(|item| Some((read(vault.fields(&item.id)?).filter(|passkey| passkey.site.eq_ignore_ascii_case(site))?, item)))
        .map(|(passkey, item)| (item, passkey))
        .collect();
    all.sort_by_key(|(item, _)| -item.changed);
    all
}

/// Which ones somebody can choose from. When the site names some, no other will do.
pub fn list(vault: &Vault, site: &str, only: &[Letters]) -> Vec<Shown> {
    all(vault, site)
        .into_iter()
        .filter(|(_, passkey)| only.is_empty() || only.contains(&passkey.credential))
        .map(|(item, passkey)| Shown {
            user: if passkey.user.is_empty() { item.user } else { passkey.user },
            id: item.id,
            credential: passkey.credential,
            title: item.title,
            changed: item.changed,
        })
        .collect()
}

/* ---- What a site gets to see */

/// The head of a value in the short notation that passkeys use: which kind it is, and how long.
fn head(kind: u8, length: usize) -> Vec<u8> {
    match length {
        0..24 => vec![kind << 5 | length as u8],
        24..256 => vec![kind << 5 | 24, length as u8],
        _ => [&[kind << 5 | 25][..], &(length as u16).to_be_bytes()].concat(),
    }
}

fn bytes(some: &[u8]) -> Vec<u8> {
    [head(2, some.len()), some.to_vec()].concat()
}

fn words(some: &str) -> Vec<u8> {
    [head(3, some.len()), some.as_bytes().to_vec()].concat()
}

/// For which site, that somebody was there and has said yes, whether they have shown a moment ago who they are, and that nobody counts how often.
fn data(site: &str, signs: u8, is_proved: bool) -> Vec<u8> {
    const WAS_THERE: u8 = 0x01;
    const IS_THEM: u8 = 0x04;
    let proof = if is_proved { IS_THEM } else { 0 };
    [&sha256(&[site.as_bytes()])[..], &[WAS_THERE | proof | signs], &[0; 4]].concat()
}

/// Two numbers on a curve, as every site expects them.
fn public(key: &p256::SecretKey) -> Vec<u8> {
    let point = key.public_key().to_sec1_point(false);
    let half = |half: Option<&[u8]>| bytes(half.expect("no key lies at infinity"));
    // Its kind (1: 2), what it signs with (3: ES256), its curve (-1: 1), and the two numbers (-2 and -3).
    [vec![0xA5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21], half(point.x().map(|x| &x[..])), vec![0x22], half(point.y().map(|y| &y[..]))].concat()
}

/// A key for the site's own locks out of ours, always the same for the same question.
fn more_of(secret: Option<&[u8]>, asked: &Option<Vec<Letters>>) -> Option<Vec<Letters>> {
    use hmac::{Hmac, Mac};
    let secret = secret?;
    let one = |question: &Letters| {
        let salt = sha256(&[b"WebAuthn PRF\0", &question.0]);
        let mac = <Hmac<sha2::Sha256> as Mac>::new_from_slice(secret).expect("any length is a key").chain_update(salt);
        Letters(mac.finalize().into_bytes().to_vec())
    };
    Some(asked.as_ref()?.iter().take(2).map(one).collect())
}

fn sign(key: &str, what: &[u8]) -> Option<Vec<u8>> {
    if let Ok(key) = p256::SecretKey::from_pkcs8_pem(key).or_else(|_| p256::SecretKey::from_sec1_pem(key)) {
        let signature: p256::ecdsa::Signature = p256::ecdsa::SigningKey::from(key).sign(what);
        return Some(signature.to_der().as_bytes().to_vec());
    }
    // Two other kinds, which only other programs make.
    if let Ok(key) = ed25519_dalek::SigningKey::from_pkcs8_pem(key) {
        return Some(key.sign(what).to_bytes().to_vec());
    }
    let key = rsa::PrivateKey::from_pkcs8_pem(key).ok()?;
    pkcs1v15::SigningKey::<rsa::sha2::Sha256>::new(key).try_sign(what).ok().map(|signature| signature.to_vec())
}

/* ---- Making one, and signing in with it */

/// Whether a password for this address is one for the site that wants a passkey.
fn is_of(address: &str, site: &str) -> bool {
    let rest = address.split_once("://").map_or(address, |(_, rest)| rest);
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default().rsplit('@').next().unwrap_or_default().split(':').next().unwrap_or_default();
    let (host, site) = (host.to_lowercase(), site.to_lowercase());
    host == site || host.strip_suffix(&site).is_some_and(|rest| rest.ends_with('.'))
}

/// Which thing gets a new one: the one with an older passkey for the same account, or the password for it. Otherwise it becomes a thing of its own.
fn place(vault: &Vault, wanted: &Wanted) -> Option<Id> {
    if let Some((item, _)) = all(vault, &wanted.site).into_iter().find(|(_, passkey)| passkey.handle == wanted.handle) {
        return Some(item.id);
    }
    let name = wanted.user.trim();
    let mut fitting: Vec<_> = vault
        .items()
        .into_iter()
        .filter(|item| item.kind == Kind::Login && !item.is_gone && !item.has.iter().any(|name| name == KEY))
        .filter(|item| !name.is_empty() && item.user.trim().eq_ignore_ascii_case(name) && item.sites.iter().any(|site| is_of(site, &wanted.site)))
        .collect();
    fitting.sort_by_key(|item| -item.changed);
    fitting.into_iter().next().map(|item| item.id)
}

/// Whether a new one would take the place of one that somebody signs in with now.
pub fn takes_place(vault: &Vault, wanted: &Wanted) -> bool {
    can_make(vault, wanted).is_ok() && all(vault, &wanted.site).iter().any(|(_, passkey)| passkey.handle == wanted.handle)
}

/// Whether one can be made here for what the site wants.
pub fn can_make(vault: &Vault, wanted: &Wanted) -> Result<(), Wrong> {
    if !wanted.kinds.is_empty() && !wanted.kinds.contains(&ES256) {
        return Err(Wrong::Kind);
    }
    if all(vault, &wanted.site).iter().any(|(_, passkey)| wanted.not.contains(&passkey.credential)) {
        return Err(Wrong::Exists);
    }
    Ok(())
}

/// How it was before a new one was made, for when the page has gone and has never heard of that.
#[derive(Debug, Clone)]
pub struct Undo {
    id: Id,
    credential: Letters,
    /// What stood there about a passkey. Nothing when the whole thing was made for the new one. The history cannot say it: a file can have none.
    before: Option<BTreeMap<String, Field>>,
}

/// `is_proved` is whether somebody has shown a moment ago who they are.
pub fn make(vault: &mut Vault, wanted: &Wanted, is_proved: bool) -> (Made, Undo) {
    let wanted = &Wanted { title: tidy(&wanted.title), user: tidy(&wanted.user), ..wanted.clone() };
    let random = |count: usize| {
        let mut bytes = Zeroizing::new(vec![0; count]);
        getrandom::fill(&mut bytes).expect("Windows gives no random numbers");
        bytes
    };
    let key = std::iter::repeat_with(|| p256::SecretKey::from_slice(&random(32))).find_map(Result::ok).expect("almost any number is a key");
    let credential = Letters(random(32).to_vec());
    let secret = wanted.more.is_some().then(|| random(32));

    let plain = |value: &str| Field { value: value.into(), is_secret: false };
    let hidden = |value: &str| Field { value: value.into(), is_secret: true };
    let pem = key.to_pkcs8_pem(LineEnding::LF).expect("every key can be written");
    let mut change = Change {
        fields: [
            (CREDENTIAL, hidden(&credential.to_string())),
            (KEY, hidden(&pem)),
            (PARTY, plain(&wanted.site)),
            (NAME, plain(&wanted.user)),
            (HANDLE, hidden(&wanted.handle.to_string())),
            (MAY_TRAVEL, plain("1")),
            (TRAVELS, plain("1")),
            (MORE, hidden(&secret.as_ref().map_or(String::new(), |secret| Letters(secret.to_vec()).to_string()))),
            // Of an older one that this one takes the place of.
            (EARLIER[0].1, Field::default()),
            (EARLIER[1].1, Field::default()),
        ]
        .map(|(name, field)| (name.to_string(), field))
        .into(),
        ..Default::default()
    };
    let mut before = None;
    let id = match place(vault, wanted) {
        Some(id) => {
            before = vault.fields(&id).map(|fields| fields.into_iter().filter(|(name, _)| is_of_passkey(name)).collect());
            vault.change(&id, &change);
            id
        }
        None => {
            let title = if wanted.title.trim().is_empty() { &wanted.site } else { &wanted.title };
            change.fields.insert(TITLE.into(), plain(title));
            change.fields.insert(USER.into(), plain(&wanted.user));
            change.fields.insert(SITE.into(), plain(&format!("https://{}", wanted.site)));
            // What has nothing in it does not have to stand there.
            change.fields.retain(|_, field| !field.value.is_empty());
            vault.add(&change)
        }
    };

    const HAS_KEY: u8 = 0x40;
    // No word about the program that keeps it: sixteen times nothing.
    let about = [&[0; 16][..], &(credential.0.len() as u16).to_be_bytes(), &credential.0, &public(&key)].concat();
    let all = [data(&wanted.site, HAS_KEY | 0x18, is_proved), about].concat();
    let attestation = [vec![0xA3], words("fmt"), words("none"), words("attStmt"), vec![0xA0], words("authData"), bytes(&all)].concat();
    let undo = Undo { id: id.clone(), credential: credential.clone(), before };
    (Made { id, credential, attestation: Letters(attestation), more: more_of(secret.as_ref().map(|secret| &secret[..]), &wanted.more) }, undo)
}

/// Signs in to `site`, and only there. `sum` stands for everything that the site and the browser have said to each other.
pub fn answer(vault: &Vault, site: &str, credential: &Letters, sum: &[u8], more: &Option<Vec<Letters>>, is_proved: bool) -> Option<Signed> {
    let (_, passkey) = all(vault, site).into_iter().find(|(_, passkey)| passkey.credential == *credential)?;
    if sum.len() != 32 {
        return None;
    }
    // As the browser and the site write it. In the file it can stand with large letters.
    let data = data(&site.to_lowercase(), passkey.travel, is_proved);
    let signature = sign(&passkey.key, &[&data[..], sum].concat())?;
    Some(Signed {
        more: more_of(passkey.more.as_ref().map(|secret| &secret[..]), more),
        credential: passkey.credential,
        data: Letters(data),
        signature: Letters(signature),
        handle: passkey.handle,
    })
}

pub(crate) fn is_of_passkey(name: &str) -> bool {
    name.starts_with("KPEX_PASSKEY_") || name == EARLIER[1].1
}

/// The parts of a thing that no window needs to see, not even that of whoever they belong to: with them anybody could sign in from anywhere.
pub fn is_inner(name: &str) -> bool {
    name == KEY || name == MORE
}

/// Those that this thing had before, the newest first.
pub fn before(vault: &Vault, id: &str) -> Vec<Before> {
    let now = vault.fields(id).and_then(read).map(|passkey| passkey.credential);
    let unheard = vault.ours(id).unwrap_or_default().unheard;
    let mut all: Vec<Before> = vec![];
    for (until, fields) in vault.earlier(id) {
        let Some(passkey) = read(fields) else { continue };
        let is_known = !unheard.contains(&passkey.credential.to_string());
        if is_known && Some(&passkey.credential) != now.as_ref() && all.iter().all(|one| one.credential != passkey.credential) {
            all.push(Before { credential: passkey.credential, user: passkey.user, until });
        }
    }
    all
}

/// Puts what stands about a passkey in these fields into the thing, and nothing of what stood there until now.
fn put(vault: &mut Vault, id: &str, fields: &BTreeMap<String, Field>, ours: Option<Ours>) -> bool {
    let Some(now) = vault.fields(id) else { return false };
    let names = now.keys().chain(fields.keys()).filter(|name| is_of_passkey(name));
    let fields = names.map(|name| (name.clone(), fields.get(name).cloned().unwrap_or_default())).collect();
    vault.change(id, &Change { fields, ours, ..Default::default() })
}

/// Whether it is the one of this thing now, and not one of the earlier ones.
pub fn counts(vault: &Vault, id: &str, credential: &Letters) -> bool {
    vault.fields(id).and_then(read).is_some_and(|passkey| passkey.credential == *credential)
}

/// One from before counts again: some sites have not taken the new one, and know only that one.
pub fn bring_back(vault: &mut Vault, id: &str, credential: &Letters) -> bool {
    let found = vault.earlier(id).into_iter().map(|(_, fields)| fields).find(|fields| read(fields.clone()).is_some_and(|passkey| passkey.credential == *credential));
    found.is_some_and(|fields| put(vault, id, &fields, None))
}

/// The page has gone before it heard of this one. So everything is as it was before that, and nobody is ever shown a passkey that no site knows.
pub fn take_back(vault: &mut Vault, undo: &Undo) -> bool {
    let Undo { id, credential, before } = undo;
    if vault.fields(id).and_then(read).is_none_or(|passkey| passkey.credential != *credential) {
        return false;
    }
    match before {
        Some(fields) => {
            let mut ours = vault.ours(id).unwrap_or_default();
            ours.unheard.push(credential.to_string());
            put(vault, id, fields, Some(ours))
        }
        // It was made for this one alone, unless something else has come into it since.
        None if has_only_that(vault, id) => vault.erase(id),
        None => put(vault, id, &BTreeMap::new(), None),
    }
}

impl Undo {
    pub fn is_for(&self, id: &str, credential: &Letters) -> bool {
        self.id == id && self.credential == *credential
    }
}

/// Whether a thing has nothing beside its passkey but what every one has.
fn has_only_that(vault: &Vault, id: &str) -> bool {
    vault.fields(id).is_some_and(|fields| fields.iter().all(|(name, field)| is_of_passkey(name) || [TITLE, USER, SITE].contains(&name.as_str()) || field.value.is_empty()))
}

/// Takes it off a thing. Whatever has nothing else goes to the deleted ones, from where it can come back.
pub fn remove(vault: &mut Vault, id: &str, bin: &str) -> bool {
    let Some(fields) = vault.fields(id) else { return false };
    let names: Vec<_> = fields.keys().filter(|name| is_of_passkey(name)).cloned().collect();
    if names.is_empty() {
        return false;
    }
    if has_only_that(vault, id) {
        return vault.remove(id, bin);
    }
    vault.change(id, &Change { fields: names.into_iter().map(|name| (name, Field::default())).collect(), ..Default::default() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::PASSWORD;
    use signature::Verifier;

    /// The one, without the way back.
    fn make(vault: &mut Vault, wanted: &Wanted, is_proved: bool) -> Made {
        super::make(vault, wanted, is_proved).0
    }

    fn wanted() -> Wanted {
        Wanted { site: "example.com".into(), title: "Example".into(), handle: Letters(vec![1, 2, 3]), user: "maria".into(), kinds: vec![-8, -7, -257], ..Default::default() }
    }

    fn login(vault: &mut Vault, user: &str, site: &str) -> Id {
        let plain = |value: &str| Field { value: value.into(), is_secret: false };
        vault.add(&Change {
            fields: [(TITLE, "One"), (USER, user), (SITE, site), (PASSWORD, "secret")].map(|(name, value)| (name.to_string(), plain(value))).into(),
            ..Default::default()
        })
    }

    /// Somebody has saved a password for the same account while the page was still thinking about it.
    #[test]
    fn taking_one_back_takes_nothing_else_away() {
        let mut vault = Vault::new("a");
        let (made, undo) = super::make(&mut vault, &wanted(), true);
        let password = |value: &str| Change { fields: [(PASSWORD.to_string(), Field { value: value.into(), is_secret: true })].into(), ..Default::default() };
        assert!(vault.change(&made.id, &password("just saved")));
        assert!(take_back(&mut vault, &undo));
        let fields = vault.fields(&made.id).unwrap();
        assert_eq!((fields[PASSWORD].value.as_str(), counts(&vault, &made.id, &made.credential)), ("just saved", false));
        assert!(list(&vault, "example.com", &[]).is_empty());
        // Without that nothing is left of it.
        let (made, undo) = super::make(&mut Vault::new("b"), &wanted(), true);
        let mut other = Vault::new("b");
        assert!(!take_back(&mut other, &undo) && other.fields(&made.id).is_none());
    }

    /// What a site does: it takes the key out of what it got, and later it looks whether the signature is from there.
    fn key_in(attestation: &Letters) -> p256::ecdsa::VerifyingKey {
        let all = &attestation.0;
        let at = all.windows(3).rposition(|three| three == [0x21, 0x58, 0x20]).unwrap();
        let point = [&[4][..], &all[at + 3..at + 35], &all[at + 38..at + 70]].concat();
        p256::ecdsa::VerifyingKey::from_sec1_bytes(&point).unwrap()
    }

    #[test]
    fn a_site_knows_its_person_again() {
        let mut vault = Vault::new("a");
        let made = make(&mut vault, &wanted(), true);
        assert_eq!(made.credential.0.len(), 32);
        // fmt "none", attStmt {}, authData with a length of two bytes or one.
        assert!(made.attestation.0.starts_with(b"\xA3\x63fmt\x64none\x67attStmt\xA0\x68authData\x58"));
        let data = &made.attestation.0[made.attestation.0.len() - 164..];
        assert_eq!(data[..32], sha256(&[b"example.com"])[..]);
        assert_eq!(data[32], 0x5D, "was there, is them, may travel, travels, brings a key");
        assert_eq!(data[33..53], [0; 20], "no count, and no word about us");
        assert_eq!(data[53..55], [0, 32]);
        assert_eq!(data[55..87], made.credential.0[..]);

        let sum = [7; 32];
        let signed = answer(&vault, "example.com", &made.credential, &sum, &None, true).unwrap();
        assert_eq!(signed.data.0.len(), 37);
        assert_eq!(signed.data.0[32], 0x1D);
        assert_eq!(signed.handle, wanted().handle);
        let signature = p256::ecdsa::Signature::from_der(&signed.signature.0).unwrap();
        let what = [&signed.data.0[..], &sum].concat();
        key_in(&made.attestation).verify(&what, &signature).expect("the site believes it");

        assert!(answer(&vault, "example.org", &made.credential, &sum, &None, true).is_none(), "it is for no other site");
        assert!(answer(&vault, "example.com", &made.credential, &sum[..31], &None, true).is_none());
        assert!(answer(&vault, "example.com", &Letters(vec![1]), &sum, &None, true).is_none());
    }

    #[test]
    fn it_stands_with_the_password_of_the_same_account() {
        let mut vault = Vault::new("a");
        let (other, same) = (login(&mut vault, "nikos", "https://example.com/"), login(&mut vault, "Maria", "https://www.example.com:8080/login?a=b"));
        login(&mut vault, "maria", "https://notexample.com/");
        let made = make(&mut vault, &wanted(), true);
        assert_eq!(made.id, same);
        assert_eq!(vault.fields(&same).unwrap()[PASSWORD].value, "secret");
        // Another one for the same account takes its place, and how it was stays in the history.
        let next = make(&mut vault, &wanted(), true);
        assert_eq!(next.id, same);
        assert_ne!(next.credential, made.credential);
        assert_eq!(list(&vault, "example.com", &[]).len(), 1);
        assert_eq!(vault.earlier(&same)[0].1[CREDENTIAL].value, made.credential.to_string());
        // Another account becomes a thing of its own.
        let third = make(&mut vault, &Wanted { user: "eleni".into(), handle: Letters(vec![9]), ..wanted() }, true);
        assert!(![&other, &same].contains(&&third.id));
        let fields = vault.fields(&third.id).unwrap();
        assert_eq!([TITLE, USER, SITE].map(|name| fields[name].value.as_str()), ["Example", "eleni", "https://example.com"]);
        assert!(!fields.contains_key(MORE));
        let names: Vec<_> = list(&vault, "EXAMPLE.com", &[]).into_iter().map(|one| one.user).collect();
        assert_eq!(names.len(), 2);
        assert_eq!(list(&vault, "example.com", std::slice::from_ref(&third.credential)).len(), 1);
        assert!(list(&vault, "example.com", &[Letters(vec![1])]).is_empty());

        assert_eq!(can_make(&vault, &Wanted { not: vec![third.credential.clone()], ..wanted() }), Err(Wrong::Exists));
        assert_eq!(can_make(&vault, &Wanted { kinds: vec![-257], ..wanted() }), Err(Wrong::Kind));
        assert_eq!(can_make(&vault, &Wanted { kinds: vec![], ..wanted() }), Ok(()));

        // It goes, and the password stays. Where nothing else was, the thing goes too.
        assert!(remove(&mut vault, &same, "Bin") && remove(&mut vault, &third.id, "Bin"));
        assert!(!remove(&mut vault, &other, "Bin"));
        assert!(list(&vault, "example.com", &[]).is_empty());
        let items = vault.items();
        assert!(!items.iter().find(|item| item.id == same).unwrap().is_gone && items.iter().find(|item| item.id == third.id).unwrap().is_gone);
    }

    #[test]
    fn keys_of_other_programs_sign_too() {
        let mut vault = Vault::new("a");
        let secret = |value: &str| Field { value: value.into(), is_secret: true };
        let mut put = |key: &str, travels: Option<&str>| {
            let mut fields: BTreeMap<String, Field> = [("KPEX_PASSKEY_GENERATED_USER_ID", "AQI="), (KEY, key), (PARTY, "example.com"), (HANDLE, "_-8")]
                .map(|(name, value)| (name.to_string(), secret(value)))
                .into();
            fields.extend(travels.map(|words| (MAY_TRAVEL.to_string(), secret(words))));
            let id = vault.add(&Change { fields, ..Default::default() });
            let signed = answer(&vault, "example.com", &Letters(vec![1, 2]), &[3; 32], &None, true);
            vault.erase(&id);
            signed
        };
        let first = ed25519_dalek::SigningKey::from_bytes(&[5; 32]);
        // As every program writes such a key: what kind it is, and then the key.
        let written = BASE64_STANDARD.encode([&b"\x30\x2E\x02\x01\x00\x30\x05\x06\x03\x2B\x65\x70\x04\x22\x04\x20"[..], &[5; 32]].concat());
        let pem = |end: &str| ["-----BEGIN PRIVATE KEY-----", &written, "-----END PRIVATE KEY-----", ""].join(end);
        let signed = put(&pem("\n"), None).unwrap();
        assert_eq!((signed.data.0[32], signed.handle), (0x1D, Letters(vec![0xFF, 0xEF])));
        let signature = ed25519_dalek::Signature::from_slice(&signed.signature.0).unwrap();
        first.verifying_key().verify(&[&signed.data.0[..], &[3; 32]].concat(), &signature).unwrap();
        assert_eq!(put(&pem("\r\n"), Some("0")).unwrap().data.0[32], 0x15);
        assert!(put("no key", None).is_none());
    }

    #[test]
    fn a_site_gets_the_same_key_for_its_locks_each_time() {
        let mut vault = Vault::new("a");
        let asked = Some(vec![Letters(b"one".to_vec()), Letters(b"two".to_vec())]);
        let made = make(&mut vault, &Wanted { more: asked.clone(), ..wanted() }, true);
        let more = made.more.unwrap();
        assert!(more.len() == 2 && more[0] != more[1] && more[0].0.len() == 32);
        assert_eq!(answer(&vault, "example.com", &made.credential, &[0; 32], &asked, true).unwrap().more, Some(more));
        assert_eq!(answer(&vault, "example.com", &made.credential, &[0; 32], &None, true).unwrap().more, None);
    }

    #[test]
    fn a_site_hears_whether_somebody_has_shown_who_they_are() {
        let mut vault = Vault::new("a");
        let made = make(&mut vault, &wanted(), false);
        assert_eq!(made.attestation.0[made.attestation.0.len() - 132], 0x59);
        let flags = |is_proved| answer(&vault, "example.com", &made.credential, &[0; 32], &None, is_proved).unwrap().data.0[32];
        assert_eq!((flags(false), flags(true)), (0x19, 0x1D));
    }

    #[test]
    fn a_new_one_that_no_site_has_heard_of_leaves_nothing_behind() {
        let mut vault = Vault::new("a");
        let same = login(&mut vault, "maria", "https://example.com");
        // Beside a password, for nobody else, and in the place of an older one.
        let (first, undo_first) = super::make(&mut vault, &wanted(), true);
        assert!(!takes_place(&Vault::new("b"), &wanted()) && takes_place(&vault, &wanted()));
        let (second, undo) = super::make(&mut vault, &wanted(), true);
        assert!(undo.is_for(&same, &second.credential) && !undo.is_for(&same, &first.credential));
        assert!(!take_back(&mut vault, &undo_first), "it is another one by now");
        assert!(take_back(&mut vault, &undo));
        assert_eq!(list(&vault, "example.com", &[])[0].credential, first.credential);
        assert_eq!(before(&vault, &same), [], "nobody is shown one that no site knows");
        assert!(!takes_place(&vault, &Wanted { not: vec![first.credential.clone()], ..wanted() }), "the site does not want a second one");
        let (third, undo) = super::make(&mut vault, &Wanted { user: "eleni".into(), handle: Letters(vec![9]), ..wanted() }, true);
        assert!(take_back(&mut vault, &undo));
        assert!(vault.items().iter().all(|item| item.id != third.id));
    }

    /// Some people have told KeePass to keep nothing of how something was before.
    #[test]
    fn also_without_any_history_nothing_else_goes() {
        let mut vault = Vault::new("a");
        vault.file.tree.child_mut("Meta").set("HistoryMaxItems", "0");
        let same = login(&mut vault, "maria", "https://example.com");
        let (_, undo) = super::make(&mut vault, &wanted(), true);
        assert!(vault.earlier(&same).is_empty());
        assert!(take_back(&mut vault, &undo));
        assert_eq!(vault.fields(&same).unwrap()[PASSWORD].value, "secret");
        assert!(list(&vault, "example.com", &[]).is_empty());
        // And of two the first one is there again.
        let (first, _) = super::make(&mut vault, &wanted(), true);
        let (_, undo) = super::make(&mut vault, &wanted(), true);
        assert!(take_back(&mut vault, &undo));
        assert_eq!(list(&vault, "example.com", &[])[0].credential, first.credential);
    }

    #[test]
    fn an_older_one_can_count_again() {
        let mut vault = Vault::new("a");
        let (first, second) = (make(&mut vault, &wanted(), true), make(&mut vault, &wanted(), true));
        assert_eq!(before(&vault, &second.id).into_iter().map(|one| one.credential).collect::<Vec<_>>(), [first.credential.clone()]);
        assert!(bring_back(&mut vault, &second.id, &first.credential));
        assert_eq!(list(&vault, "example.com", &[]).into_iter().map(|one| one.credential).collect::<Vec<_>>(), [first.credential.clone()]);
        assert!(answer(&vault, "example.com", &first.credential, &[0; 32], &None, true).is_some());
        assert_eq!(before(&vault, &second.id)[0].credential, second.credential);
        assert!(!bring_back(&mut vault, &second.id, &Letters(vec![1])));
    }

    #[test]
    fn a_page_cannot_fill_the_file_or_the_window_with_its_words() {
        let mut vault = Vault::new("a");
        let long = format!("a\u{202E}b\n{}", "word ".repeat(1_000_000));
        let made = make(&mut vault, &Wanted { title: long.clone(), user: long, ..wanted() }, true);
        let fields = vault.fields(&made.id).unwrap();
        assert!(fields[TITLE].value.starts_with("ab word") && fields[TITLE].value.chars().count() <= 100, "{}", fields[TITLE].value);
        assert!(fields[USER].value.chars().count() <= 100 && fields[NAME].value.chars().count() <= 100);
    }
}
