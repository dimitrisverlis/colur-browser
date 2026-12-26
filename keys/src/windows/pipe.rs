//! The way in. Lines go through a pipe that has a name, which only programs of the same person can open, and none over the network.

use super::guard;
use super::wide;
use std::fs::File;
use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED, HANDLE};
use windows::Win32::Security::SECURITY_ATTRIBUTES;
use windows::Win32::Storage::FileSystem::{
    CreateFileW, FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_GENERIC_READ, FILE_GENERIC_WRITE, FILE_SHARE_NONE, OPEN_EXISTING, PIPE_ACCESS_DUPLEX,
    SECURITY_IDENTIFICATION, SECURITY_SQOS_PRESENT,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeClientProcessId, GetNamedPipeServerProcessId, PeekNamedPipe, WaitNamedPipeW, PIPE_READMODE_BYTE,
    PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
};

const ROOM: u32 = 64 << 10;

/// With the usual number of Windows in it, so that others can tell a way in that is not there from one that is closed to them.
fn plain(error: windows::core::Error) -> io::Error {
    let code = error.code().0 as u32;
    if code >> 16 == 0x8007 {
        io::Error::from_raw_os_error((code & 0xFFFF) as i32)
    } else {
        error.into()
    }
}

/// Waits for the next one who wants to ask. As the first one it fails when another program has this name already.
pub fn wait(name: &str, is_first: bool) -> io::Result<File> {
    let who = guard::who()?;
    // For this person and nobody else, not over the network, and not for programs that Windows trusts less than a usual one.
    let rules = guard::rules(&format!("D:P(D;;GA;;;NU)(A;;GA;;;{who})S:(ML;;NW;;;ME)"))?;
    let attributes = SECURITY_ATTRIBUTES { nLength: size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: rules.0, bInheritHandle: false.into() };
    let first = if is_first { FILE_FLAG_FIRST_PIPE_INSTANCE } else { Default::default() };
    unsafe {
        let pipe = CreateNamedPipeW(
            &wide(name),
            PIPE_ACCESS_DUPLEX | first,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            ROOM,
            ROOM,
            0,
            Some(&attributes),
        );
        if pipe.is_invalid() {
            return Err(io::Error::last_os_error());
        }
        let file = File::from_raw_handle(pipe.0);
        match ConnectNamedPipe(pipe, None) {
            Err(error) if error.code() != ERROR_PIPE_CONNECTED.to_hresult() => Err(plain(error)),
            _ => Ok(file),
        }
    }
}

/// Opens it from the other side, and waits for its turn.
pub fn reach(name: &str) -> io::Result<File> {
    let words = wide(name);
    let end = Instant::now() + Duration::from_secs(5);
    loop {
        let opened = unsafe {
            CreateFileW(
                &words,
                (FILE_GENERIC_READ | FILE_GENERIC_WRITE).0,
                FILE_SHARE_NONE,
                None,
                OPEN_EXISTING,
                SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
                None,
            )
        };
        match opened {
            Ok(pipe) => return Ok(unsafe { File::from_raw_handle(pipe.0) }),
            Err(error) if error.code() == ERROR_PIPE_BUSY.to_hresult() && Instant::now() < end => {
                let _ = unsafe { WaitNamedPipeW(&words, 500) };
            }
            Err(error) => return Err(plain(error)),
        }
    }
}

/// All ways in that there are now, also those of other people and of other copies of this program.
pub fn all() -> Vec<String> {
    let list = std::fs::read_dir(r"\\.\pipe\");
    list.into_iter()
        .flatten()
        .flatten()
        .map(|one| format!(r"\\.\pipe\{}", one.file_name().to_string_lossy()))
        .filter(|name| name.starts_with(guard::PIPES))
        .collect()
}

fn handle(pipe: &File) -> HANDLE {
    HANDLE(pipe.as_raw_handle())
}

pub fn who_asks(pipe: &File) -> Option<u32> {
    let mut process = 0;
    unsafe { GetNamedPipeClientProcessId(handle(pipe), &mut process) }.ok().map(|()| process)
}

pub fn who_answers(pipe: &File) -> Option<u32> {
    let mut process = 0;
    unsafe { GetNamedPipeServerProcessId(handle(pipe), &mut process) }.ok().map(|()| process)
}

/// Whether the other side is still there.
pub fn is_open(pipe: &File) -> bool {
    unsafe { PeekNamedPipe(handle(pipe), None, 0, None, None, None) }.is_ok()
}
