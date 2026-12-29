//! Keeps the passwords of whoever wants that, for the browser (docs/passwords.md). Each kind of system has a way of its own to do that. On Windows it stays
//! when the browser closes, and types into other programs too. On a Mac and on Linux it is there for the browser that has started it, and ends with it.
#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(windows)]
#[path = "program_windows.rs"]
mod program;
#[cfg(unix)]
#[path = "program_unix.rs"]
mod program;

fn main() {
    program::main();
}
