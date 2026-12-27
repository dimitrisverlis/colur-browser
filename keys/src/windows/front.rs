//! Which program is in front of somebody, and whether it is still the same one a moment later.

use super::guard::program_of;
use super::wide;
use crate::programs::Program;
use std::path::{Path, PathBuf};
use windows::core::{w, Owned, BOOL, HSTRING, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM};
use windows::Win32::Security::Cryptography::{CertGetNameStringW, CERT_NAME_SIMPLE_DISPLAY_TYPE};
use windows::Win32::Security::WinTrust::{
    WTHelperGetProvCertFromChain, WTHelperGetProvSignerFromChain, WTHelperProvDataFromStateData, WinVerifyTrust, WINTRUST_ACTION_GENERIC_VERIFY_V2,
    WINTRUST_DATA, WINTRUST_DATA_0, WINTRUST_FILE_INFO, WTD_CACHE_ONLY_URL_RETRIEVAL, WTD_CHOICE_FILE, WTD_REVOKE_NONE, WTD_STATEACTION_CLOSE,
    WTD_STATEACTION_VERIFY, WTD_UI_NONE,
};
use windows::Win32::Security::{GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenIntegrityLevel, TOKEN_MANDATORY_LABEL, TOKEN_QUERY};
use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, EnumWindows, GetForegroundWindow, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible,
};

/// The window in which somebody was at that moment.
#[derive(Debug, Clone, PartialEq)]
pub struct Front {
    window: isize,
    process: u32,
    pub program: Program,
    /// It runs with more rights than we have, and Windows lets nobody below type into it.
    pub is_above: bool,
}

/// The same before anybody has looked who that is. Reading a large program takes a moment.
pub struct Seen {
    window: isize,
    process: u32,
    path: PathBuf,
}

fn process_of(window: HWND) -> u32 {
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    process
}

/// Programs out of the store of Windows stand in the window of another one, which only holds the frame.
fn inside(window: HWND, frame: u32) -> u32 {
    unsafe extern "system" fn look(window: HWND, found: LPARAM) -> BOOL {
        let found = unsafe { &mut *(found.0 as *mut (u32, u32)) };
        let process = process_of(window);
        if process != found.0 {
            found.1 = process;
        }
        (found.1 == 0).into()
    }
    let mut found = (frame, 0);
    let _ = unsafe { EnumChildWindows(Some(window), Some(look), LPARAM((&raw mut found) as isize)) };
    if found.1 == 0 {
        frame
    } else {
        found.1
    }
}

impl Seen {
    /// Nothing when nobody is in any window, or in one of our own.
    pub fn now() -> Option<Seen> {
        let window = unsafe { GetForegroundWindow() };
        let mut process = process_of(window);
        if window.is_invalid() || process == 0 || process == std::process::id() {
            return None;
        }
        let mut path = program_of(process)?;
        if path.file_name().is_some_and(|name| name.eq_ignore_ascii_case("ApplicationFrameHost.exe")) {
            process = inside(window, process);
            path = program_of(process)?;
        }
        Some(Seen { window: window.0 as isize, process, path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn look(self) -> Front {
        self.look_with(None)
    }

    /// The same for whoever has looked at that file before.
    pub fn look_with(self, known: Option<Program>) -> Front {
        let is_above = level_of(self.process) > level_of(std::process::id());
        Front { window: self.window, process: self.process, program: known.unwrap_or_else(|| about(&self.path)), is_above }
    }
}

impl Front {
    pub fn window(&self) -> HWND {
        HWND(self.window as *mut _)
    }

    pub fn process(&self) -> u32 {
        self.process
    }

    /// Asked before each letter: whoever has turned to another window meanwhile does not want them there.
    pub fn is_still(&self) -> bool {
        let window = unsafe { GetForegroundWindow() };
        window.0 as isize == self.window && (process_of(window) == self.process || inside(window, process_of(window)) == self.process)
    }
}

/// The higher the more rights. What nobody may look at is above.
fn level_of(process: u32) -> u32 {
    unsafe {
        let own = process == std::process::id();
        let handle = if own { Ok(GetCurrentProcess()) } else { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process) };
        let Ok(handle) = handle else { return u32::MAX };
        let mut token = HANDLE::default();
        let opened = OpenProcessToken(handle, TOKEN_QUERY, &mut token);
        if !own {
            let _ = CloseHandle(handle);
        }
        if opened.is_err() {
            return u32::MAX;
        }
        let _token = Owned::new(token);
        let mut room = [0_u64; 16];
        let mut size = 0;
        if GetTokenInformation(token, TokenIntegrityLevel, Some(room.as_mut_ptr().cast()), size_of_val(&room) as u32, &mut size).is_err() {
            return u32::MAX;
        }
        let sid = (*room.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        *GetSidSubAuthority(sid, u32::from(*GetSidSubAuthorityCount(sid)) - 1)
    }
}

/// Everything of a program that somebody can see and that has a title.
pub fn windows_of(process: u32) -> Vec<HWND> {
    unsafe extern "system" fn look(window: HWND, found: LPARAM) -> BOOL {
        let (process, all) = unsafe { &mut *(found.0 as *mut (u32, Vec<HWND>)) };
        if process_of(window) == *process && unsafe { IsWindowVisible(window).as_bool() && GetWindowTextLengthW(window) > 0 } {
            all.push(window);
        }
        true.into()
    }
    let mut found = (process, vec![]);
    let _ = unsafe { EnumWindows(Some(look), LPARAM((&raw mut found) as isize)) };
    found.1
}

/// What a file says about itself.
pub fn about(path: &Path) -> Program {
    let file = path.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let words = path.to_string_lossy().into_owned();
    let own_name = described(&words).unwrap_or_else(|| path.file_stem().unwrap_or_default().to_string_lossy().into_owned());
    Program { name: own_name, file, publisher: publisher(&words), path: words }
}

/// The name that Windows shows for it, for example in the list of what is running.
fn described(path: &str) -> Option<String> {
    unsafe {
        let path = wide(path);
        let size = GetFileVersionInfoSizeW(&path, None);
        let mut room = vec![0_u8; size as usize];
        GetFileVersionInfoW(&path, None, size, room.as_mut_ptr().cast()).ok()?;
        let ask = |what: PCWSTR| {
            let (mut place, mut length) = (std::ptr::null_mut(), 0);
            (VerQueryValueW(room.as_ptr().cast(), what, &mut place, &mut length).as_bool() && length > 0).then_some((place, length))
        };
        let (place, _) = ask(w!("\\VarFileInfo\\Translation"))?;
        let [language, page] = *place.cast::<[u16; 2]>();
        ["FileDescription", "ProductName"].into_iter().find_map(|name| {
            let (place, length) = ask(PCWSTR(HSTRING::from(format!("\\StringFileInfo\\{language:04x}{page:04x}\\{name}")).as_ptr()))?;
            let words = String::from_utf16_lossy(std::slice::from_raw_parts(place.cast(), length as usize));
            Some(words.trim_end_matches('\0').trim().to_string()).filter(|words| !words.is_empty())
        })
    }
}

/// Who has signed it, if the file is still as they have signed it. Nothing is fetched from the internet for that.
pub fn publisher(path: &str) -> Option<String> {
    unsafe {
        let path = wide(path);
        let mut file = WINTRUST_FILE_INFO { cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32, pcwszFilePath: PCWSTR(path.as_ptr()), ..Default::default() };
        let mut how = WINTRUST_DATA {
            cbStruct: size_of::<WINTRUST_DATA>() as u32,
            dwUIChoice: WTD_UI_NONE,
            fdwRevocationChecks: WTD_REVOKE_NONE,
            dwUnionChoice: WTD_CHOICE_FILE,
            Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
            dwStateAction: WTD_STATEACTION_VERIFY,
            dwProvFlags: WTD_CACHE_ONLY_URL_RETRIEVAL,
            ..Default::default()
        };
        let mut what = WINTRUST_ACTION_GENERIC_VERIFY_V2;
        let nobody = HWND(-1_isize as *mut _);
        let is_right = WinVerifyTrust(nobody, &mut what, (&raw mut how).cast()) == 0;
        let name = || {
            let data = WTHelperProvDataFromStateData(how.hWVTStateData);
            let signer = WTHelperGetProvSignerFromChain(data, 0, false, 0);
            let certificate = (!signer.is_null()).then(|| WTHelperGetProvCertFromChain(signer, 0)).filter(|one| !one.is_null())?;
            let mut room = [0_u16; 256];
            let length = CertGetNameStringW((*certificate).pCert, CERT_NAME_SIMPLE_DISPLAY_TYPE, 0, None, Some(&mut room)) as usize;
            Some(String::from_utf16_lossy(&room[..length.saturating_sub(1)])).filter(|name| !name.is_empty())
        };
        let name = if is_right { name() } else { None };
        how.dwStateAction = WTD_STATEACTION_CLOSE;
        WinVerifyTrust(nobody, &mut what, (&raw mut how).cast());
        name
    }
}
