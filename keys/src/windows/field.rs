//! What another program says about the field in which the keyboard is, and about the page in which that field stands. It is asked with the part of
//! Windows that is there for screen readers. Mail programs, launchers and many others show pages of strangers in a window of their own, and only
//! here can anybody see which one it is.

use super::front::Front;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::time::{Duration, Instant};
use windows::core::Result;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationValuePattern, TreeScope_Descendants, UIA_DocumentControlTypeId, UIA_EditControlTypeId,
    UIA_IsPasswordPropertyId, UIA_ValuePatternId,
};

/// Whose words stand around the field.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum Page {
    /// Those of the program itself.
    #[default]
    Own,
    /// Those of a page on the internet, by its beginning: `https://shop.test`.
    Of(String),
    /// It is a page, and nobody says which one.
    Unknown,
}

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

/// Whose page has this address. Nothing for one that belongs to whoever has put it there.
fn page_of(address: &str) -> Option<Page> {
    let address = address.trim();
    let address = address.strip_prefix("blob:").unwrap_or(address);
    let (kind, rest) = address.split_once(':')?;
    match kind.to_ascii_lowercase().as_str() {
        kind @ ("http" | "https") => {
            let host = rest.trim_start_matches('/').split(['/', '?', '#', '\\']).next()?.rsplit('@').next()?.to_lowercase();
            (!host.is_empty()).then(|| Page::Of(format!("{kind}://{host}")))
        }
        "about" | "data" | "javascript" => None,
        // Its own files, or a way that only this program knows.
        _ => Some(Page::Own),
    }
}

/// From the field upwards to the page around it. A page can stand inside of another one, and then the inner one counts.
unsafe fn page_around(automation: &IUIAutomation, field: &IUIAutomationElement) -> Result<Page> {
    /// Real ones do not lie as deep as this.
    const MOST: usize = 100;
    let walker = automation.ControlViewWalker()?;
    let (mut at, mut found) = (field.clone(), Page::Own);
    for _ in 0..MOST {
        let Ok(above) = walker.GetParentElement(&at) else { return Ok(found) };
        at = above;
        if at.CurrentControlType()? != UIA_DocumentControlTypeId {
            continue;
        }
        let address = at.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|value| value.CurrentValue()).unwrap_or_default().to_string();
        match page_of(&address) {
            Some(page) => return Ok(page),
            None => found = Page::Unknown,
        }
    }
    Ok(Page::Unknown)
}

unsafe fn look(window: HWND, process: u32, is_about_all: bool) -> Result<Option<Field>> {
    let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
    let field = automation.GetFocusedElement()?;
    if field.CurrentProcessId()? as u32 != process {
        return Ok(None);
    }
    let is_password = field.CurrentIsPassword()?.as_bool();
    let has_password = || -> Result<bool> {
        let one = automation.CreatePropertyCondition(UIA_IsPasswordPropertyId, &VARIANT::from(true))?;
        // Nothing found is an empty answer, which counts as trouble here.
        Ok(automation.ElementFromHandle(window)?.FindFirst(TreeScope_Descendants, &one).is_ok())
    };
    let is_for_signing_in = is_password || is_about_all && field.CurrentControlType()? == UIA_EditControlTypeId && has_password()?;
    Ok(Some(Field { is_password, is_for_signing_in, place: field.CurrentBoundingRectangle()?, page: page_around(&automation, &field)? }))
}

/// The field with the keyboard in the window of this program. Some take long to answer, and some never do: nobody waits longer than `most`, and they are
/// not asked again before they have answered. `is_about_all` is for whoever also wants to know whether the rest of the window asks for a password.
pub fn field_of(front: &Front, most: Duration, is_about_all: bool) -> Option<Field> {
    static IS_ASKING: AtomicBool = AtomicBool::new(false);
    let end = Instant::now() + most;
    while IS_ASKING.swap(true, Ordering::SeqCst) {
        if Instant::now() > end {
            return None;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    let (tell, hear) = channel();
    let (window, process) = (front.window().0 as usize, front.process());
    let begun = std::thread::Builder::new().spawn(move || {
        let found = unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            look(HWND(window as *mut _), process, is_about_all)
        };
        IS_ASKING.store(false, Ordering::SeqCst);
        let _ = tell.send(found.ok().flatten());
    });
    if begun.is_err() {
        IS_ASKING.store(false, Ordering::SeqCst);
        return None;
    }
    hear.recv_timeout(end.saturating_duration_since(Instant::now())).ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_is_known_by_the_beginning_of_its_address() {
        let of = |words: &str| Some(Page::Of(words.into()));
        for (address, page) in [
            ("https://Shop.test/login?next=https://bank.test", of("https://shop.test")),
            ("https://bank.test@evil.test/", of("https://evil.test")),
            ("https://evil.test\\@bank.test/", of("https://evil.test")),
            ("http://192.168.1.1:8080/", of("http://192.168.1.1:8080")),
            ("blob:https://shop.test/3f2a", of("https://shop.test")),
            ("file:///C:/Program Files/Tool/index.html", Some(Page::Own)),
            ("app://-/index.html", Some(Page::Own)),
            // What a page has written by itself belongs to the page around it.
            ("about:srcdoc", None),
            ("data:text/html,hello", None),
            ("", None),
            ("A document of somebody", None),
        ] {
            assert_eq!(page_of(address), page, "{address}");
        }
    }
}
