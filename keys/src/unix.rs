//! What a Mac and Linux do for us: that nobody else can read our files or look into the memory, and that only one of us holds the file of a person.

use crate::desk::Machine;
use std::fs::{DirBuilder, File, OpenOptions};
use std::io;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI32, Ordering};
use std::time::Duration;

/// One that ends with the browser. It is not there any more when the clipboard has to forget something, so the browser looks after that.
pub struct Child;

impl Machine for Child {
    fn leaves_copying(&self) -> bool {
        true
    }
}

/// Everything that is made from now on belongs to this person alone, no picture of the memory is ever written down, and no other program of the same
/// person may look into it. None of this stops a program that takes the place of the browser.
pub fn hide() {
    unsafe {
        libc::umask(0o077);
        let none = libc::rlimit { rlim_cur: 0, rlim_max: 0 };
        libc::setrlimit(libc::RLIMIT_CORE, &none);
        #[cfg(target_os = "linux")]
        libc::prctl(libc::PR_SET_DUMPABLE, 0, 0, 0, 0);
        #[cfg(target_os = "macos")]
        libc::ptrace(libc::PT_DENY_ATTACH, 0, std::ptr::null_mut(), 0);
    }
}

/// The folder in which each person has one of their own. `name` is that of the browser.
pub fn all_homes(name: &str) -> Option<PathBuf> {
    let home = || std::env::var_os("HOME").map(PathBuf::from).filter(|home| home.is_absolute());
    let data = if cfg!(target_os = "macos") {
        home()?.join("Library").join("Application Support")
    } else {
        // The rules for that say that a path which is not a whole one does not count.
        std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|data| data.is_absolute()).or_else(|| Some(home()?.join(".local").join("share")))?
    };
    Some(data.join(name).join("Keys"))
}

/// Makes the folder, for this person alone.
pub fn make_home(home: &Path) -> io::Result<()> {
    DirBuilder::new().recursive(true).mode(0o700).create(home)
}

/// As long as this is there nobody else holds the file of the same person.
pub struct Alone(#[allow(dead_code)] File);
static HELD: AtomicI32 = AtomicI32::new(-1);

/// Waits for the one before: a browser that has only just closed can still be locking.
pub fn be_alone(home: &Path, patience: Duration) -> io::Result<Alone> {
    let file = OpenOptions::new().create(true).truncate(false).write(true).mode(0o600).open(home.join("held"))?;
    let end = std::time::Instant::now() + patience;
    loop {
        // It ends by itself with the program, however that ends.
        if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } == 0 {
            HELD.store(file.as_raw_fd(), Ordering::SeqCst);
            return Ok(Alone(file));
        }
        let error = io::Error::last_os_error();
        if error.kind() != io::ErrorKind::WouldBlock || std::time::Instant::now() > end {
            return Err(error);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// How long this program has worked so far, all of its threads together. A drive that does not answer takes nothing of that, a main password that is made to take
/// long does.
pub fn worked() -> Duration {
    let mut time = libc::timespec { tv_sec: 0, tv_nsec: 0 };
    unsafe { libc::clock_gettime(libc::CLOCK_PROCESS_CPUTIME_ID, &mut time) };
    Duration::new(time.tv_sec as u64, time.tv_nsec as u32)
}

/// Ends at once, whatever is still going on. A thread that waits for a drive can keep a program there until that drive answers, although it never goes on
/// afterwards. So whatever somebody else waits for is let go of before: the lines to the browser, and the file by which the next one knows that it is alone.
pub fn end_now() -> ! {
    unsafe {
        let held = HELD.load(Ordering::SeqCst);
        if held >= 0 {
            libc::flock(held, libc::LOCK_UN);
        }
        for line in 0..3 {
            libc::close(line);
        }
        libc::_exit(1)
    }
}
