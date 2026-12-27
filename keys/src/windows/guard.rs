//! Who may ask, and that nobody reads along. None of this stops a program that runs with the rights of the same person and means it badly. It
//! stops whatever only comes by, and other people on the same computer.

use super::wide;
use crate::kdbx::sha256;
use std::path::{Path, PathBuf};
use windows::core::{Owned, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, HLOCAL, WAIT_TIMEOUT};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, GetNamedSecurityInfoW, GetSecurityInfo, SetSecurityInfo, SDDL_REVISION_1,
    SE_FILE_OBJECT, SE_KERNEL_OBJECT,
};
use windows::Win32::Security::{
    GetSecurityDescriptorDacl, GetTokenInformation, TokenUser, ACL, DACL_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION, PROTECTED_DACL_SECURITY_INFORMATION,
    PSECURITY_DESCRIPTOR, PSID, TOKEN_QUERY, TOKEN_USER,
};
use windows::Win32::System::Diagnostics::Debug::{SetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::ErrorReporting::{WerSetFlags, WER_FAULT_REPORTING_FLAG_NOHEAP};
use windows::Win32::System::SystemInformation::GetSystemWindowsDirectoryW;
use windows::Win32::System::Threading::{
    CreateProcessW, GetCurrentProcess, GetProcessTimes, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
    CREATE_BREAKAWAY_FROM_JOB, DETACHED_PROCESS, PROCESS_INFORMATION, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
    PROCESS_TERMINATE, STARTUPINFOW,
};

/// The number by which Windows knows this person.
pub fn who() -> windows::core::Result<String> {
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
        let mut size = 0;
        let _ = GetTokenInformation(token, TokenUser, None, 0, &mut size);
        // As large numbers, so that the parts lie where Windows expects them.
        let mut room = vec![0_u64; size as usize / 8 + 1];
        let asked = GetTokenInformation(token, TokenUser, Some(room.as_mut_ptr().cast()), size, &mut size);
        let _ = CloseHandle(token);
        asked?;
        let mut words = PWSTR::null();
        ConvertSidToStringSidW((*room.as_ptr().cast::<TOKEN_USER>()).User.Sid, &mut words)?;
        let _owned = Owned::new(HLOCAL(words.0.cast()));
        Ok(words.to_string()?)
    }
}

/// Whether this part of Windows was made by the same person.
pub fn is_mine(object: HANDLE) -> bool {
    unsafe {
        let (mut owner, mut rules) = (PSID::default(), PSECURITY_DESCRIPTOR::default());
        let asked = GetSecurityInfo(object, SE_KERNEL_OBJECT, OWNER_SECURITY_INFORMATION, Some(&mut owner), None, None, None, Some(&mut rules));
        if asked.is_err() {
            return false;
        }
        let _rules = Owned::new(HLOCAL(rules.0));
        let mut words = PWSTR::null();
        if ConvertSidToStringSidW(owner, &mut words).is_err() {
            return false;
        }
        let _words = Owned::new(HLOCAL(words.0.cast()));
        words.to_string().is_ok_and(|words| who().is_ok_and(|mine| mine == words))
    }
}

/// All ways in to somebody's passwords have names that begin like this.
pub const PIPES: &str = r"\\.\pipe\keys.";
/// And those of tests like this. The browser never asks there, so nobody can wait for it with one that answers everybody.
const TRIES: &str = r"\\.\pipe\keys-try.";

/// The name of the way in. Each folder with settings has one of its own.
pub fn name_of_pipe(home: &Path, is_of_person: bool) -> String {
    let sum = sha256(&[who().unwrap_or_default().as_bytes(), home.to_string_lossy().to_lowercase().as_bytes()]);
    let short: String = sum[..12].iter().map(|byte| format!("{byte:02x}")).collect();
    format!("{}{short}", if is_of_person { PIPES } else { TRIES })
}

/// Whether this place lies in that folder, however somebody has written it. One that cannot be looked up counts as inside.
pub fn is_within(place: &Path, folder: &Path) -> bool {
    // It may not be there yet, but some part of the way to it is.
    let real = |path: &Path| {
        let there = path.ancestors().find(|one| one.exists())?;
        let rest = path.strip_prefix(there).ok()?;
        let whole = std::fs::canonicalize(there).ok()?.join(rest);
        let is_plain = !rest.components().any(|part| matches!(part, std::path::Component::ParentDir));
        is_plain.then(|| PathBuf::from(whole.to_string_lossy().to_lowercase()))
    };
    match (std::path::absolute(place).ok().and_then(|place| real(&place)), real(folder)) {
        // Name by name: `keys2` does not lie in `keys`, and it does not matter how many strokes stand at the end.
        (Some(place), Some(folder)) => place.starts_with(&folder),
        _ => true,
    }
}

/// Rules for who may do what, from the short way in which Windows writes them.
pub fn rules(words: &str) -> windows::core::Result<Owned<HLOCAL>> {
    let mut rules = PSECURITY_DESCRIPTOR::default();
    unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(&wide(words), SDDL_REVISION_1, &mut rules, None)?;
        Ok(Owned::new(HLOCAL(rules.0)))
    }
}

/// Other programs may see that this one runs, and wait for its end, but not look into its memory. When it falls over, no report has any of that
/// memory in it.
pub fn hide() {
    unsafe {
        SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
        let _ = WerSetFlags(WER_FAULT_REPORTING_FLAG_NOHEAP);
        // PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE and SYNCHRONIZE for this person and for whoever may install programs here,
        // everything for Windows itself.
        let Ok(rules) = who().and_then(|who| rules(&format!("D:P(A;;0x101001;;;{who})(A;;0x101001;;;BA)(A;;GA;;;SY)"))) else { return };
        let (mut list, mut is_there, mut is_usual) = (std::ptr::null_mut::<ACL>(), windows::core::BOOL(0), windows::core::BOOL(0));
        if GetSecurityDescriptorDacl(PSECURITY_DESCRIPTOR(rules.0), &mut is_there, &mut list, &mut is_usual).is_ok() && is_there.as_bool() {
            let _ = SetSecurityInfo(
                GetCurrentProcess(),
                SE_KERNEL_OBJECT,
                DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                None,
                None,
                Some(list),
                None,
            );
        }
    }
}

/// Starts this program once more, on its own: it gets nothing of what this one has open, and does not end together with it.
pub fn start_alone(words: &[std::ffi::OsString]) -> std::io::Result<()> {
    let own = std::env::current_exe()?;
    let line = std::iter::once(own.as_os_str())
        .chain(words.iter().map(|word| word.as_os_str()))
        .map(|word| format!("\"{}\"", word.to_string_lossy()))
        .collect::<Vec<_>>()
        .join(" ");
    let start = |flags| unsafe {
        let mut line: Vec<u16> = line.encode_utf16().chain([0]).collect();
        let how = STARTUPINFOW { cb: size_of::<STARTUPINFOW>() as u32, ..Default::default() };
        let mut new = PROCESS_INFORMATION::default();
        CreateProcessW(&wide(&own.to_string_lossy()), Some(PWSTR(line.as_mut_ptr())), None, None, false, flags, None, None, &how, &mut new)?;
        let _ = (CloseHandle(new.hThread), CloseHandle(new.hProcess));
        windows::core::Result::Ok(())
    };
    // Whoever has started the browser may end everything that belongs to it. This one belongs to nobody, where that is allowed.
    Ok(start(DETACHED_PROCESS | CREATE_BREAKAWAY_FROM_JOB).or_else(|_| start(DETACHED_PROCESS))?)
}

/// The file from which this program was started.
pub fn program_of(process: u32) -> Option<PathBuf> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let mut room = vec![0_u16; 32_768];
        let mut length = room.len() as u32;
        let asked = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(room.as_mut_ptr()), &mut length);
        let _ = CloseHandle(process);
        asked.ok()?;
        Some(PathBuf::from(String::from_utf16_lossy(&room[..length as usize])))
    }
}

/// When a program was started, in the numbers of Windows.
pub fn began(process: u32) -> Option<u64> {
    unsafe {
        let process = Owned::new(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?);
        let (mut began, mut rest) = (FILETIME::default(), [FILETIME::default(); 3]);
        let [ended, own, theirs] = &mut rest;
        GetProcessTimes(*process, &mut began, ended, own, theirs).ok()?;
        Some(u64::from(began.dwHighDateTime) << 32 | u64::from(began.dwLowDateTime))
    }
}

/// Who has started this program. When that one has ended Windows gives its number to somebody else, who is younger then.
pub fn parent_of(process: u32) -> Option<u32> {
    unsafe {
        let all = Owned::new(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?);
        let mut one = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut found = None;
        let mut is_more = Process32FirstW(*all, &mut one).is_ok();
        while is_more && found.is_none() {
            found = (one.th32ProcessID == process).then_some(one.th32ParentProcessID);
            is_more = Process32NextW(*all, &mut one).is_ok();
        }
        found.filter(|&parent| parent != 0 && parent != process && began(parent) <= began(process) && began(parent).is_some())
    }
}

/// The folder of Windows itself, into which only whoever may install programs can write, with a few exceptions (`is_of_windows`).
fn windows_folder() -> Option<PathBuf> {
    let mut room = [0_u16; 512];
    let length = unsafe { GetSystemWindowsDirectoryW(Some(&mut room)) } as usize;
    (length > 0 && length < room.len()).then(|| PathBuf::from(String::from_utf16_lossy(&room[..length])))
}

/// Whether this is a part of Windows: it lies there, and belongs to the one who installs Windows. Most of these files are not signed one by one.
pub fn is_of_windows(path: &Path) -> bool {
    const INSTALLER: &str = "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464";
    let is_there = windows_folder().is_some_and(|folder| path.to_string_lossy().to_lowercase().starts_with(&format!("{}\\", folder.to_string_lossy().to_lowercase())));
    is_there
        && unsafe {
            let (mut owner, mut rules) = (PSID::default(), PSECURITY_DESCRIPTOR::default());
            let words = wide(&path.to_string_lossy());
            if GetNamedSecurityInfoW(&words, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, Some(&mut owner), None, None, None, &mut rules).is_err() {
                return false;
            }
            let _rules = Owned::new(HLOCAL(rules.0));
            let mut words = PWSTR::null();
            if ConvertSidToStringSidW(owner, &mut words).is_err() {
                return false;
            }
            let _words = Owned::new(HLOCAL(words.0.cast()));
            words.to_string().is_ok_and(|words| words == INSTALLER)
        }
}

/// The frame around programs out of the store of Windows. Another file with this name is not that one.
pub fn is_frame(path: &Path) -> bool {
    windows_folder().is_some_and(|folder| is_same(path, &folder.join("System32").join("ApplicationFrameHost.exe")))
}

fn is_same(one: &Path, other: &Path) -> bool {
    one.as_os_str().eq_ignore_ascii_case(other.as_os_str())
}

/// Whether this is our own program.
pub fn is_own(process: u32) -> bool {
    program_of(process).is_some_and(|path| std::env::current_exe().is_ok_and(|own| is_same(&path, &own)))
}

/// Whether it was our own program before a new version took its place. The updater puts such a file aside, in the same folder or in one below it.
pub fn is_older(process: u32) -> bool {
    let folder = std::env::current_exe().ok().and_then(|own| own.parent().map(|folder| format!("{}\\", folder.to_string_lossy().to_lowercase())));
    folder.is_some_and(|folder| program_of(process).is_some_and(|path| path.to_string_lossy().to_lowercase().starts_with(&folder)))
}

/// Waits until it has gone, and does not wait longer than that.
pub fn end(process: u32, most: std::time::Duration) {
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_TERMINATE, false, process) else { return };
        if WaitForSingleObject(process, most.as_millis() as u32) == WAIT_TIMEOUT {
            let _ = TerminateProcess(process, 0);
            WaitForSingleObject(process, 1000);
        }
        let _ = CloseHandle(process);
    }
}

/// Whether this is our own program, started by the browser that lies beside it.
pub fn is_from_browser(process: u32) -> bool {
    is_own(process) && parent_of(process).and_then(program_of).is_some_and(|path| browser().is_some_and(|browser| is_same(&path, &browser)))
}

/// The browser beside this program: `colur.exe` beside `colur-keys.exe`.
pub fn browser() -> Option<PathBuf> {
    let own = std::env::current_exe().ok()?;
    let name = own.file_stem()?.to_str()?.strip_suffix("-keys")?.to_string();
    Some(own.with_file_name(format!("{name}.exe"))).filter(|path| path.exists())
}

/// A name for Windows' own functions.
pub(crate) fn pointer(words: &windows::core::HSTRING) -> PCWSTR {
    PCWSTR(words.as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_belongs_to_windows_is_known_and_a_copy_of_it_is_not() {
        let system = windows_folder().unwrap().join("System32");
        assert!(is_of_windows(&system.join("cmd.exe")) && is_of_windows(&system.join("notepad.exe")));
        assert!(is_frame(&system.join("applicationframehost.EXE")));
        let copy = std::env::temp_dir().join(format!("ApplicationFrameHost-{}.exe", std::process::id()));
        std::fs::copy(system.join("cmd.exe"), &copy).unwrap();
        assert!(!is_of_windows(&copy) && !is_frame(&copy));
        assert!(!is_frame(&std::env::temp_dir().join("ApplicationFrameHost.exe")));
        std::fs::remove_file(copy).unwrap();
    }

    #[test]
    fn whoever_has_started_something_is_older_than_that() {
        let own = std::process::id();
        let mut child = std::process::Command::new("cmd").args(["/c", "pause"]).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::null()).spawn().unwrap();
        assert_eq!(parent_of(child.id()), Some(own));
        assert!(began(own) < began(child.id()));
        let _ = child.kill();
        let _ = child.wait();
    }

    #[test]
    fn a_place_inside_is_known_however_it_is_written() {
        let around = std::env::temp_dir().join(format!("guard-{}", std::process::id()));
        let folder = around.join("Keys");
        std::fs::create_dir_all(folder.join("alice")).unwrap();
        std::fs::create_dir_all(around.join("Keys2")).unwrap();
        let words = folder.to_string_lossy().into_owned();
        let inside = [
            folder.clone(),
            folder.join("alice"),
            folder.join("alice").join("not").join("yet"),
            PathBuf::from(format!("{words}\\alice\\")),
            PathBuf::from(format!("{}/ALICE", words.to_uppercase())),
            PathBuf::from(format!(r"\\?\{words}\alice")),
            around.join("Keys2").join("..").join("Keys").join("alice"),
        ];
        for place in inside {
            assert!(is_within(&place, &folder), "{}", place.display());
        }
        for place in [around.clone(), around.join("Keys2"), around.join("Keys2").join("Keys"), std::env::temp_dir()] {
            assert!(!is_within(&place, &folder), "{}", place.display());
        }
        // A folder that is not there yet has nothing in it, but its place is known.
        assert!(is_within(&around.join("later").join("bob"), &around.join("later")));
        std::fs::remove_dir_all(&around).unwrap();
    }
}
