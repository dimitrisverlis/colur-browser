//! What the computer does for us: Windows Hello, and a clipboard that forgets.

use super::guard::pointer;
use super::wide;
use crate::desk::Machine;
use crate::kdbx::sha256;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Once;
use std::time::Duration;
use windows::core::HSTRING;
use windows::Security::Credentials::{KeyCredentialCreationOption, KeyCredentialManager, KeyCredentialRetrievalResult, KeyCredentialStatus};
use windows::Security::Cryptography::CryptographicBuffer;
use windows::Win32::Foundation::{GlobalFree, HANDLE};
use windows::Win32::System::Com::CoIncrementMTAUsage;
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardSequenceNumber, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VK_MENU};
use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, GetForegroundWindow, SetForegroundWindow};
use zeroize::Zeroizing;

pub struct Windows {
    /// How this is called in the lists of Windows.
    pub name: String,
}

const CF_UNICODETEXT: u32 = 13;
/// How long something secret stays on the clipboard.
const STAYS: Duration = Duration::from_secs(30);

/// For a test: it asks nobody for a finger and does not touch the clipboard, but says where ssh finds its keys.
pub struct ForTests;

impl Machine for ForTests {
    fn ssh_pipe(&self) -> Option<String> {
        super::agent::pipe_now()
    }

    fn are_keys_taken(&self) -> bool {
        super::tray::are_keys_taken()
    }

    fn has_keys(&self) -> bool {
        super::tray::has_keys()
    }
}

impl Machine for Windows {
    fn can_hello(&self) -> bool {
        begin();
        KeyCredentialManager::IsSupportedAsync().and_then(|asked| asked.join()).unwrap_or(false)
    }

    fn hello(&self, question: &[u8], is_new: bool) -> Option<Zeroizing<[u8; 32]>> {
        begin();
        in_front();
        self.sign(question, is_new).inspect_err(|error| eprintln!("Windows Hello: {error}")).ok().flatten()
    }

    fn forget_hello(&self) {
        begin();
        if let Ok(asked) = KeyCredentialManager::DeleteAsync(&HSTRING::from(&self.name)) {
            let _ = asked.join();
        }
    }

    fn ssh_pipe(&self) -> Option<String> {
        super::agent::pipe_now()
    }

    fn is_ssh_taken(&self) -> bool {
        super::agent::is_taken()
    }

    fn are_keys_taken(&self) -> bool {
        super::tray::are_keys_taken()
    }

    fn has_keys(&self) -> bool {
        super::tray::has_keys()
    }

    fn copy(&self, words: &str) -> bool {
        let Some(number) = put(words) else { return false };
        LAST.store(number, Ordering::SeqCst);
        std::thread::spawn(move || {
            std::thread::sleep(STAYS);
            // Whatever somebody has copied since then stays.
            if LAST.load(Ordering::SeqCst) == number {
                forget();
            }
        });
        true
    }
}

/// Windows takes these parts of it out of the memory again when the last thread that has begun with them ends, although we still remember
/// where they were. So this counts for as long as the program lives, and for all threads.
fn begin() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| drop(unsafe { CoIncrementMTAUsage() }));
}

impl Windows {
    /// The key for this never leaves the chip of the computer. It signs, and the same words get the same signature each time.
    fn sign(&self, question: &[u8], is_new: bool) -> windows::core::Result<Option<Zeroizing<[u8; 32]>>> {
        let name = HSTRING::from(&self.name);
        let found: KeyCredentialRetrievalResult = if is_new {
            KeyCredentialManager::RequestCreateAsync(&name, KeyCredentialCreationOption::ReplaceExisting)?.join()?
        } else {
            KeyCredentialManager::OpenAsync(&name)?.join()?
        };
        if found.Status()? != KeyCredentialStatus::Success {
            return Ok(None);
        }
        let signed = found.Credential()?.RequestSignAsync(&CryptographicBuffer::CreateFromByteArray(question)?)?.join()?;
        if signed.Status()? != KeyCredentialStatus::Success {
            return Ok(None);
        }
        let mut bytes = windows::core::Array::<u8>::new();
        CryptographicBuffer::CopyToByteArray(&signed.Result()?, &mut bytes)?;
        let bytes = Zeroizing::new(bytes.to_vec());
        Ok((bytes.len() >= 64).then(|| Zeroizing::new(sha256(&[&bytes]))))
    }
}

/// The question of Windows Hello can open behind the window in front, because this program has none of its own. A key that is pressed and let
/// go gives it the right to bring it to the front.
fn in_front() {
    std::thread::spawn(|| {
        let class = wide("Credential Dialog Xaml Host");
        for _ in 0..60 {
            std::thread::sleep(Duration::from_millis(100));
            unsafe {
                let Ok(window) = FindWindowW(pointer(&class), None) else { continue };
                if GetForegroundWindow() == window {
                    return;
                }
                keybd_event(VK_MENU.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
                keybd_event(VK_MENU.0 as u8, 0, KEYEVENTF_KEYUP, 0);
                let _ = SetForegroundWindow(window);
            }
        }
    });
}

/* ---- The clipboard */

static LAST: AtomicU32 = AtomicU32::new(0);

fn open() -> bool {
    (0..20).any(|_| {
        let is_open = unsafe { OpenClipboard(None) }.is_ok();
        if !is_open {
            std::thread::sleep(Duration::from_millis(25));
        }
        is_open
    })
}

fn give(kind: u32, bytes: &[u8]) -> bool {
    unsafe {
        let Ok(place) = GlobalAlloc(GMEM_MOVEABLE, bytes.len()) else { return false };
        let to = GlobalLock(place);
        if to.is_null() {
            let _ = GlobalFree(Some(place));
            return false;
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), to.cast(), bytes.len());
        let _ = GlobalUnlock(place);
        SetClipboardData(kind, Some(HANDLE(place.0))).inspect_err(|_| drop(GlobalFree(Some(place)))).is_ok()
    }
}

/// Gives back the number that Windows gives to what lies there now.
fn put(words: &str) -> Option<u32> {
    if !open() {
        return None;
    }
    unsafe {
        let _ = EmptyClipboard();
        let bytes = Zeroizing::new(words.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect::<Vec<u8>>());
        let is_there = give(CF_UNICODETEXT, &bytes);
        // The list of Windows with what was copied (Windows V) and its cloud leave this out, and so do most other programs of that kind.
        for name in ["ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard"] {
            give(RegisterClipboardFormatW(&wide(name)), &[0; 4]);
        }
        let _ = CloseClipboard();
        is_there.then(|| GetClipboardSequenceNumber())
    }
}

/// Only what we have put there ourselves goes.
pub fn forget() {
    let last = LAST.swap(0, Ordering::SeqCst);
    unsafe {
        if last != 0 && GetClipboardSequenceNumber() == last && open() {
            let _ = EmptyClipboard();
            let _ = CloseClipboard();
        }
    }
}
