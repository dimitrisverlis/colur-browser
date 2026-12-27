//! What another program says about the field in which the keyboard is, and about the page in which that field stands. It is asked with the part of
//! Windows that is there for screen readers. Mail programs, launchers and many others show pages of strangers in a window of their own, and only
//! here can anybody see which one it is. Where nothing is said nothing is taken for granted.

use super::front::Front;
use std::sync::mpsc::channel;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use windows::core::Result;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationValuePattern, TreeScope_Descendants, UIA_DocumentControlTypeId, UIA_EditControlTypeId,
    UIA_IsPasswordPropertyId, UIA_ValuePatternId,
};
use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GA_ROOT};

/// Whose words stand around the field.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum Page {
    /// Those of the program itself: a usual field of Windows without any page around it, or in a page out of its own files.
    Own,
    /// Those of a page, by its beginning: `https://shop.test`. When it stands inside of another one both are said, the inner one first (`INSIDE`): the
    /// other one can take the keyboard at any moment.
    Of(String),
    /// Nobody can tell.
    #[default]
    Unknown,
}

/// Between the name of a page and that of the one around it.
pub const INSIDE: &str = " / ";

#[derive(Debug, Clone, Default)]
pub struct Field {
    pub is_password: bool,
    /// It is a password, or something to type into in a window that asks for one. Only for whoever wants to know that: to look through a whole window
    /// takes long.
    pub is_for_signing_in: bool,
    pub place: RECT,
    pub page: Page,
}

impl Field {
    pub fn is(&self, other: &Field) -> bool {
        self.is_password == other.is_password && self.place == other.place && self.page == other.page
    }
}

/// Whether an address of a file leads to where a program keeps its own pages. Anybody can lay a page beside some programs, but not there.
fn is_own_file(address: &str, program: &str) -> bool {
    let mut path = vec![];
    let mut rest = address.trim_start_matches('/').bytes();
    while let Some(byte) = rest.next() {
        let digit = |byte: Option<u8>| byte.and_then(|byte| char::from(byte).to_digit(16)).map(|digit| digit as u8);
        match byte {
            b'%' => match (digit(rest.next()), digit(rest.next())) {
                (Some(high), Some(low)) => path.push(high << 4 | low),
                _ => return false,
            },
            b'/' => path.push(b'\\'),
            byte => path.push(byte),
        }
    }
    let Ok(path) = String::from_utf8(path) else { return false };
    let folder = program.rsplit_once('\\').map_or("", |(folder, _)| folder).to_lowercase();
    !folder.is_empty() && !path.contains("..") && path.to_lowercase().starts_with(&format!("{folder}\\resources\\"))
}

/// Whose page has this address. Nothing for one that belongs to whoever has put it there. `program` is the file of the program that shows it.
fn page_of(address: &str, program: &str) -> Option<Page> {
    /// Under these a program shows what somebody has sent.
    const LETTERS: [&str; 12] = ["imap", "imaps", "mailbox", "pop", "pop3", "news", "snews", "nntp", "ews", "jmap", "cid", "mid"];
    let address = address.trim();
    let address = address.strip_prefix("blob:").unwrap_or(address);
    let (kind, rest) = address.split_once(':')?;
    let kind = kind.to_ascii_lowercase();
    let is_kind = kind.starts_with(|letter: char| letter.is_ascii_lowercase()) && kind.chars().all(|letter| letter.is_ascii_alphanumeric() || "+-.".contains(letter));
    match kind.as_str() {
        "about" | "data" | "javascript" => None,
        "file" => Some(if is_own_file(rest, program) { Page::Own } else { Page::Unknown }),
        kind if !is_kind || LETTERS.contains(&kind) => Some(Page::Unknown),
        kind => {
            let place = rest.strip_prefix("//").unwrap_or_default().split(['/', '?', '#', '\\']).next();
            let host = place.and_then(|place| place.rsplit('@').next()).unwrap_or_default().to_lowercase();
            Some(if host.is_empty() || host.contains(char::is_whitespace) { Page::Unknown } else { Page::Of(format!("{kind}://{host}")) })
        }
    }
}

/// From the field upwards to every page around it.
unsafe fn page_around(automation: &IUIAutomation, field: &IUIAutomationElement, program: &str) -> Result<Page> {
    /// Real ones do not lie as deep as this.
    const MOST: usize = 300;
    let walker = automation.ControlViewWalker()?;
    let (mut at, mut names, mut is_own, mut is_page): (_, Vec<String>, _, _) = (field.clone(), vec![], false, false);
    for _ in 0..MOST {
        at = match walker.GetParentElement(&at) {
            Ok(above) => above,
            // Above the last one is nothing, and that is no trouble.
            Err(nothing) if nothing.code().is_ok() => {
                return Ok(match names.is_empty() {
                    false => Page::Of(names.join(INSIDE)),
                    true if is_own || !is_page => Page::Own,
                    true => Page::Unknown,
                })
            }
            Err(trouble) => return Err(trouble),
        };
        if at.CurrentControlType()? != UIA_DocumentControlTypeId {
            continue;
        }
        is_page = true;
        let address = at.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|value| value.CurrentValue()).unwrap_or_default().to_string();
        match page_of(&address, program) {
            Some(Page::Of(name)) if !names.contains(&name) => names.push(name),
            Some(Page::Of(_)) => {}
            Some(Page::Own) => is_own = true,
            Some(Page::Unknown) => return Ok(Page::Unknown),
            // Such a part belongs to the page around it.
            None => {}
        }
    }
    Ok(Page::Unknown)
}

/// Many programs let another one that runs beside them draw their pages, in a window inside of their own (WebView2).
unsafe fn is_inside(automation: &IUIAutomation, field: &IUIAutomationElement, window: HWND) -> Result<bool> {
    let walker = automation.ControlViewWalker()?;
    let mut at = field.clone();
    loop {
        let own = at.CurrentNativeWindowHandle()?;
        if !own.is_invalid() {
            return Ok(GetAncestor(own, GA_ROOT) == window);
        }
        at = walker.GetParentElement(&at)?;
    }
}

unsafe fn look(window: HWND, process: u32, program: &str, is_about_all: bool) -> Result<Option<Field>> {
    let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
    let field = automation.GetFocusedElement()?;
    if field.CurrentProcessId()? as u32 != process && !is_inside(&automation, &field, window)? {
        return Ok(None);
    }
    let is_password = field.CurrentIsPassword()?.as_bool();
    let is_to_type_into = field.CurrentControlType()? == UIA_EditControlTypeId;
    let has_password = || -> Result<bool> {
        let one = automation.CreatePropertyCondition(UIA_IsPasswordPropertyId, &VARIANT::from(true))?;
        // Nothing found is an empty answer, which counts as trouble here.
        Ok(automation.ElementFromHandle(window)?.FindFirst(TreeScope_Descendants, &one).is_ok())
    };
    let page = match page_around(&automation, &field, program)? {
        // Whoever draws everything by themselves, and a page that is busy or was never asked before, show only an empty window.
        Page::Own if !is_to_type_into => Page::Unknown,
        page => page,
    };
    Ok(Some(Field { is_password, is_for_signing_in: is_password || is_about_all && is_to_type_into && has_password()?, place: field.CurrentBoundingRectangle()?, page }))
}

/// Programs that have been asked and have not answered yet. Some take long, and some never do.
static ASKED: Mutex<Vec<u32>> = Mutex::new(vec![]);

fn asked() -> MutexGuard<'static, Vec<u32>> {
    ASKED.lock().unwrap_or_else(|broken| broken.into_inner())
}

/// The field with the keyboard in the window of this program. Nobody waits longer than `most`, and nobody is asked again before they have answered.
/// `is_about_all` is for whoever also wants to know whether the rest of the window asks for a password.
pub fn field_of(front: &Front, most: Duration, is_about_all: bool) -> Option<Field> {
    let end = Instant::now() + most;
    let (window, process, program) = (front.window().0 as usize, front.process(), front.program.path.clone());
    loop {
        let mut all = asked();
        if !all.contains(&process) {
            all.push(process);
            break;
        }
        drop(all);
        if Instant::now() > end {
            return None;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    let done = move || asked().retain(|one| *one != process);
    let (tell, hear) = channel();
    let begun = std::thread::Builder::new().spawn(move || {
        let found = unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            look(HWND(window as *mut _), process, &program, is_about_all)
        };
        done();
        let _ = tell.send(found.ok().flatten());
    });
    if begun.is_err() {
        done();
        return None;
    }
    hear.recv_timeout(end.saturating_duration_since(Instant::now())).ok().flatten()
}

/// The same for whoever wants to know which page it is. A program that nobody has asked before needs a moment until it says anything.
pub fn told_by(front: &Front, most: Duration) -> Option<Field> {
    let end = Instant::now() + most;
    loop {
        let left = end.saturating_duration_since(Instant::now());
        let field = field_of(front, left, false);
        if left.is_zero() || field.as_ref().is_some_and(|field| field.page != Page::Unknown) {
            return field;
        }
        std::thread::sleep(Duration::from_millis(40).min(left));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_is_known_by_the_beginning_of_its_address() {
        const PROGRAM: &str = "C:\\Users\\a\\AppData\\Local\\Tool\\tool.exe";
        let of = |words: &str| Some(Page::Of(words.into()));
        for (address, page) in [
            ("https://Shop.test/login?next=https://bank.test", of("https://shop.test")),
            ("https://bank.test@evil.test/", of("https://evil.test")),
            ("https://evil.test\\@bank.test/", of("https://evil.test")),
            ("http://192.168.1.1:8080/", of("http://192.168.1.1:8080")),
            ("blob:https://shop.test/3f2a", of("https://shop.test")),
            ("app://-/index.html", of("app://-")),
            ("vscode-file://vscode-app/c:/a.html", of("vscode-file://vscode-app")),
            // Out of the files of the program itself, and from anywhere else.
            ("file:///C:/Users/a/AppData/Local/Tool/resources/app.asar/in%20dex.html", Some(Page::Own)),
            ("file:///C:/Users/a/AppData/Local/Tool/invoice.html", Some(Page::Unknown)),
            ("file:///C:/Users/a/AppData/Local/Tool/resources/%2e%2e/invoice.html", Some(Page::Unknown)),
            ("file:///C:/Users/a/Downloads/resources/invoice.html", Some(Page::Unknown)),
            // What somebody has sent.
            ("imap://maria@mail.test:993/fetch%3EUID%3E/INBOX%3E7", Some(Page::Unknown)),
            ("mailbox:///C:/Mail/Inbox?number=1", Some(Page::Unknown)),
            ("ms-appx-web:///index.html", Some(Page::Unknown)),
            ("C:\\\\evil.test\\a", Some(Page::Unknown)),
            // What a page has written by itself belongs to the page around it.
            ("about:srcdoc", None),
            ("data:text/html,hello", None),
            ("", None),
            ("A document of somebody", None),
        ] {
            assert_eq!(page_of(address, PROGRAM), page, "{address}");
        }
        assert_eq!(page_of("file:///resources/a.html", ""), Some(Page::Unknown));
    }
}
