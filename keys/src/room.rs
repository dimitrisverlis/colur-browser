//! The one place where the desk stands. Several programs ask at the same time, and all of them hear when something is different.

use crate::desk::Desk;
use serde_json::json;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Mutex, MutexGuard};

pub struct Room {
    desk: Mutex<Desk>,
    listeners: Mutex<Vec<Sender<()>>>,
}

impl Room {
    pub fn new(desk: Desk) -> Room {
        Room { desk: Mutex::new(desk), listeners: Mutex::new(vec![]) }
    }

    /// A question that ended in the middle of its work has not changed what is kept (keeper.rs), so the next one can go on.
    pub fn desk(&self) -> MutexGuard<'_, Desk> {
        self.desk.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    pub fn answer(&self, line: &str) -> String {
        let (answer, is_new) = self.desk().answer(line);
        if is_new {
            self.tell();
        }
        answer.to_string()
    }

    /// Whoever listens hears that there is something new, and asks for it.
    pub fn tell(&self) {
        self.listeners.lock().unwrap_or_else(|broken| broken.into_inner()).retain(|listener| listener.send(()).is_ok());
    }

    pub fn listen(&self) -> Receiver<()> {
        let (tell, hear) = channel();
        self.listeners.lock().unwrap_or_else(|broken| broken.into_inner()).push(tell);
        hear
    }

    /// What a listener is told.
    pub fn news(&self) -> String {
        json!({ "now": self.desk().state() }).to_string()
    }

    pub fn lock(&self) {
        let mut desk = self.desk();
        if desk.keeper.is_open() {
            desk.keeper.lock();
            drop(desk);
            self.tell();
        }
    }

    /// Looks whether the file was changed by somebody else, for example by a cloud after a change on the phone.
    pub fn look(&self) {
        let is_new = {
            let mut desk = self.desk();
            let is_new = desk.keeper.look();
            desk.ssh_keys();
            is_new
        };
        if is_new != Ok(false) {
            self.tell();
        }
    }
}
