//! Everything that only Windows has: the way in for the browser (pipe.rs), the finger and the clipboard (machine.rs), the picture beside the
//! clock (tray.rs), and who may ask at all (guard.rs).

pub mod agent;
pub mod beside;
pub mod field;
pub mod front;
pub mod guard;
pub mod look;
pub mod machine;
pub mod panel;
pub mod pick;
pub mod pipe;
pub mod tray;
pub mod typing;

use windows::core::HSTRING;

/// Words for Windows, with the zero at the end.
pub(crate) fn wide(words: &str) -> HSTRING {
    HSTRING::from(words)
}
