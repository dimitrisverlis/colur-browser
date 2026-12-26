//! Keeps passwords in one locked file, for the browser and for every other program on this computer (docs/passwords.md).

pub mod kdbx;
pub mod keeper;
pub mod make;
pub mod merge;
pub mod otp;
pub mod time;
pub mod vault;
