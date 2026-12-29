//! Keeps passwords in one locked file, for the browser and for every other program on this computer (docs/passwords.md).

pub mod desk;
pub mod kdbx;
pub mod keeper;
pub mod make;
pub mod merge;
pub mod otp;
pub mod passkey;
pub mod programs;
pub mod retired;
pub mod room;
pub mod ssh;
pub mod time;
pub mod vault;
pub mod watch;
#[cfg(unix)]
pub mod unix;
#[cfg(windows)]
pub mod windows;
