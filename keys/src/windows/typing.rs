//! Types into the window in front in the place of somebody, letter by letter, and only as long as it is still the same window.

use super::front::Front;
use std::thread::sleep;
use std::time::{Duration, Instant};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, VIRTUAL_KEY, VK_CONTROL,
    VK_LWIN, VK_MENU, VK_RETURN, VK_RWIN, VK_SHIFT, VK_SPACE, VK_TAB,
};
use windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow;

/// Why it has stopped. Whatever was typed until then stays there.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stopped {
    /// Somebody has turned to another window.
    Away,
    /// Windows has let none of it through.
    Refused,
    /// The next field is not the one for the password.
    Elsewhere,
}

/// Some programs lose letters that come faster.
const BETWEEN: Duration = Duration::from_millis(6);
/// Going from one field to the next can take a page a moment.
const AFTER_KEY: Duration = Duration::from_millis(90);

/// The keys with which somebody has just asked for it, or with which other letters would mean something else.
const HELD: [VIRTUAL_KEY; 7] = [VK_CONTROL, VK_SHIFT, VK_MENU, VK_LWIN, VK_RWIN, VK_SPACE, VK_RETURN];

fn key(key: VIRTUAL_KEY, letter: u16, how: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: key, wScan: letter, dwFlags: how, ..Default::default() } } }
}

fn send(keys: &[INPUT]) -> Result<(), Stopped> {
    let sent = unsafe { SendInput(keys, size_of::<INPUT>() as i32) };
    if sent as usize == keys.len() {
        Ok(())
    } else {
        Err(Stopped::Refused)
    }
}

/// Down and up again: what this letter is, or the key for going on.
fn strokes(letter: char) -> Vec<INPUT> {
    let pressed = |one: VIRTUAL_KEY| vec![key(one, 0, KEYBD_EVENT_FLAGS(0)), key(one, 0, KEYEVENTF_KEYUP)];
    match letter {
        '\t' => pressed(VK_TAB),
        _ => letter
            .encode_utf16(&mut [0; 2])
            .iter()
            .flat_map(|&part| [key(VIRTUAL_KEY(0), part, KEYEVENTF_UNICODE), key(VIRTUAL_KEY(0), part, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)])
            .collect(),
    }
}

fn is_held(key: VIRTUAL_KEY) -> bool {
    let state = unsafe { GetAsyncKeyState(i32::from(key.0)) };
    state < 0
}

/// Waits until somebody has let go of them, and lets go in their place when that takes too long.
fn let_go() -> Result<(), Stopped> {
    let end = Instant::now() + Duration::from_secs(2);
    while HELD.into_iter().any(is_held) && Instant::now() < end {
        sleep(Duration::from_millis(10));
    }
    let held: Vec<_> = HELD.into_iter().filter(|&one| is_held(one)).map(|one| key(one, 0, KEYEVENTF_KEYUP)).collect();
    if held.is_empty() {
        Ok(())
    } else {
        send(&held)
    }
}

/// Goes back to that window, and waits until it has the keyboard.
pub fn go_to(to: &Front) -> Result<(), Stopped> {
    let end = Instant::now() + Duration::from_secs(1);
    let _ = unsafe { SetForegroundWindow(to.window()) };
    while !to.is_still() {
        if Instant::now() > end {
            return Err(Stopped::Away);
        }
        sleep(Duration::from_millis(15));
    }
    let_go()?;
    // The window has the keyboard, but the field in it can need a moment more.
    sleep(AFTER_KEY);
    Ok(())
}

/// Types there. A tab goes to the next field.
pub fn write(words: &str, to: &Front) -> Result<(), Stopped> {
    for letter in words.chars() {
        if !to.is_still() {
            return Err(Stopped::Away);
        }
        send(&strokes(letter))?;
        sleep(if letter.is_control() { AFTER_KEY } else { BETWEEN });
    }
    Ok(())
}
