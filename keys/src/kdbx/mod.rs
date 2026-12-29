//! Reading and writing the locked file. It is of the kind that KeePass and its relatives use (KDBX 4), so programs for the phone open it too.
//!
//! A person must never lose anything that another program has put into it. So the whole tree of the file is kept as it was read, also what
//! nothing here knows, and only what somebody has changed changes.

mod blocks;
mod dictionary;
mod header;
mod inner;
mod key;
mod old;
mod tree;

pub use dictionary::{Dictionary, Value};
pub use header::{Cipher, Kdf};
pub use key::Composite;
pub use tree::{read_plain, Element, Part};

use header::Header;
pub(crate) use key::sha256;
use zeroize::Zeroizing;

/// Why a file cannot be read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Wrong {
    /// It is something else.
    NotOne,
    /// The password does not open it. In an old file (before KDBX 4) this can also mean that it is damaged.
    Key,
    Damaged(&'static str),
    /// It needs something that nobody has taught us.
    Unknown(String),
    /// To open it would take minutes, or more memory than a computer has.
    TooMuch,
}

impl std::fmt::Display for Wrong {
    fn fmt(&self, to: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Wrong::NotOne => write!(to, "this is no file with passwords"),
            Wrong::Key => write!(to, "the password does not open this file"),
            Wrong::Damaged(what) => write!(to, "the file is damaged: {what}"),
            Wrong::Unknown(what) => write!(to, "the file needs {what}"),
            Wrong::TooMuch => write!(to, "the file asks for too much work"),
        }
    }
}

impl std::error::Error for Wrong {}

pub type Result<T> = std::result::Result<T, Wrong>;

/// What a file may hold, all together. Real ones stay far below that, also those of a whole office. One that was made to fill the memory or to
/// keep the program busy ends here.
pub mod most {
    /// So large it may lie on the disk.
    pub const FILE: u64 = 128 << 20;
    /// All that is locked in it, unpacked.
    pub const OPEN: u64 = 256 << 20;
    /// The words in its tree, without the files beside them.
    pub const WORDS: usize = 64 << 20;
    /// The parts of its tree. Each takes some memory, however little stands in it.
    pub const PARTS: usize = 3_000_000;
}

/// A file that lies inside, such as an SSH key.
#[derive(Clone, PartialEq, Eq)]
pub struct Binary {
    /// Other programs should keep it locked in their memory.
    pub is_secret: bool,
    pub bytes: Zeroizing<Vec<u8>>,
}

/// Whether it takes only a few seconds to open this file, or not much longer than `ours`. For one of the time before KDBX 4 nobody can say.
pub fn is_quick(bytes: &[u8], ours: &Kdf) -> bool {
    let is_old = bytes.len() >= 12 && bytes[..4] == SIGNATURE && u16::from_le_bytes([bytes[10], bytes[11]]) < 4;
    let most = QUICK.max(ours.work().saturating_mul(2));
    !is_old && bytes.get(12..).and_then(|rest| Header::read(rest).ok()).is_none_or(|(header, _)| header.kdf.work() <= most)
}

/// Three seconds or so, measured as `Kdf::work`.
const QUICK: u64 = 4 << 20;

/// Whether it is no more work to open this one than `ours`, for a file that nobody has asked us to open.
pub fn is_as_quick(bytes: &[u8], ours: &Kdf) -> bool {
    is_quick(bytes, ours) && bytes.get(12..).and_then(|rest| Header::read(rest).ok()).is_some_and(|(header, _)| header.kdf.work() <= ours.work())
}

/// Everything in the file, open.
#[derive(Clone)]
pub struct File {
    pub version: (u16, u16),
    pub cipher: Cipher,
    pub is_packed: bool,
    pub kdf: Kdf,
    /// What other programs have written into the open part of the file.
    pub public: Option<Dictionary>,
    pub binaries: Vec<Binary>,
    /// `<KeePassFile>` with all that is in it.
    pub tree: Element,
}

const SIGNATURE: [u8; 4] = 0x9AA2_D903_u32.to_le_bytes();
const SECOND: [u8; 4] = 0xB54B_FB67_u32.to_le_bytes();

impl File {
    /// Opens a file, also one of the time before KDBX 4.
    pub fn open(bytes: &[u8], key: &Composite) -> Result<File> {
        if bytes.len() < 12 || bytes[..4] != SIGNATURE || bytes[4..8] != SECOND {
            return Err(Wrong::NotOne);
        }
        let version = (u16::from_le_bytes([bytes[10], bytes[11]]), u16::from_le_bytes([bytes[8], bytes[9]]));
        match version.0 {
            2 | 3 => old::open(bytes, version, key),
            4 => File::open_new(bytes, version, key),
            _ => Err(Wrong::Unknown(format!("version {}.{}", version.0, version.1))),
        }
    }

    fn open_new(bytes: &[u8], version: (u16, u16), key: &Composite) -> Result<File> {
        let (header, length) = Header::read(&bytes[12..])?;
        let end = 12 + length;
        let sums = bytes.get(end..end + 64).ok_or(Wrong::Damaged("it ends too early"))?;
        // Before the work, or one wrong number there could make it last for hours.
        if !key::same(&key::sha256(&[&bytes[..end]]), &sums[..32]) {
            return Err(Wrong::Damaged("its beginning was changed"));
        }
        let secrets = key.secrets(&header.kdf, &header.seed)?;
        if !key::same(&secrets.sum_of_header(&bytes[..end]), &sums[32..]) {
            return Err(Wrong::Key);
        }
        let (tree, binaries) = File::inside(&header, &secrets, &bytes[end + 64..])?;
        tree.weigh()?;
        Ok(File { version, cipher: header.cipher, is_packed: header.is_packed, kdf: header.kdf, public: header.public, binaries, tree })
    }

    /// The bytes of the file as it is now. Everything by which it is locked is new each time, except for how much work it takes to open it. What
    /// comes out is opened again at once: a file that does not come back as it was is never given to anybody.
    pub fn write(&self, key: &Composite) -> Result<Vec<u8>> {
        // One that is too large to be opened again must not be written either.
        self.tree.weigh()?;
        let header = Header::fresh(self.cipher, self.is_packed, &self.kdf, self.public.clone());
        // An old file is written anew as KDBX 4.
        let version = if self.version.0 == 4 { self.version } else { (4, 0) };
        let mut out = Vec::new();
        out.extend(SIGNATURE);
        out.extend(SECOND);
        out.extend(version.1.to_le_bytes());
        out.extend(version.0.to_le_bytes());
        header.write(&mut out);

        let secrets = key.secrets(&header.kdf, &header.seed)?;
        let (sum, seal) = (key::sha256(&[&out]), secrets.sum_of_header(&out));
        out.extend(sum);
        out.extend(seal);

        let mut open = Zeroizing::new(Vec::new());
        let stream = inner::write(&self.binaries, &mut open);
        tree::write(&self.tree, stream, &mut open);
        let packed = if self.is_packed { inner::pack(&open) } else { open };
        let end = out.len();
        blocks::write(&header.cipher.lock(&secrets.cipher, &header.nonce, &packed), &secrets, &mut out);
        let (tree, binaries) = File::inside(&header, &secrets, &out[end..])?;
        if tree != self.tree || binaries != self.binaries {
            return Err(Wrong::Damaged("it does not come back as it was"));
        }
        if out.len() as u64 > most::FILE {
            return Err(Wrong::TooMuch);
        }
        Ok(out)
    }

    fn inside(header: &Header, secrets: &key::Secrets, bytes: &[u8]) -> Result<(Element, Vec<Binary>)> {
        let locked = blocks::read(bytes, secrets)?;
        let packed = header.cipher.open(&secrets.cipher, &header.nonce, &locked)?;
        let open = if header.is_packed { inner::unpack(&packed, most::OPEN)? } else { packed };
        let (stream, binaries, length) = inner::read(&open)?;
        Ok((tree::read(&open[length..], stream)?, binaries))
    }
}

/// Bytes that nobody can guess.
pub(crate) fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).expect("Windows gives no random numbers");
    bytes
}

/// Reads numbers and pieces one after the other, and says when there is not enough left.
pub(crate) struct Reader<'a> {
    bytes: &'a [u8],
    pub at: usize,
}

impl<'a> Reader<'a> {
    pub fn new(bytes: &'a [u8]) -> Self {
        Reader { bytes, at: 0 }
    }
    pub fn take(&mut self, count: usize) -> Result<&'a [u8]> {
        let end = self.at.checked_add(count).filter(|&end| end <= self.bytes.len()).ok_or(Wrong::Damaged("it ends too early"))?;
        let part = &self.bytes[self.at..end];
        self.at = end;
        Ok(part)
    }
    pub fn u8(&mut self) -> Result<u8> {
        Ok(self.take(1)?[0])
    }
    pub fn u16(&mut self) -> Result<u16> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }
    pub fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
}
