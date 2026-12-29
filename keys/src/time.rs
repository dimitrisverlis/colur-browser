//! Times: in seconds since 1970, and as they stand in the file.

use base64::prelude::*;
use std::time::{SystemTime, UNIX_EPOCH};

/// The file counts from the first day of the year 1.
const BETWEEN: i64 = 62_135_596_800;

thread_local! {
    static STOPPED: std::cell::Cell<Option<i64>> = const { std::cell::Cell::new(None) };
}

/// A clock that stands still, for tests about what comes first.
#[doc(hidden)]
pub fn stop_at(when: Option<i64>) {
    STOPPED.set(when);
}

pub fn now() -> i64 {
    if let Some(when) = STOPPED.get() {
        return when;
    }
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs() as i64)
}

pub fn to_file(seconds: i64) -> String {
    BASE64_STANDARD.encode((seconds + BETWEEN).to_le_bytes())
}

/// Some programs write words there also in a new file.
pub fn from_file(words: &str) -> Option<i64> {
    let bytes = BASE64_STANDARD.decode(words.trim()).ok().and_then(|bytes| <[u8; 8]>::try_from(bytes).ok());
    bytes.map(|bytes| i64::from_le_bytes(bytes).saturating_sub(BETWEEN)).or_else(|| from_words(words))
}

/// 2026-12-26T21:05:09Z, perhaps with a part of a second or a time zone behind it.
pub fn from_words(words: &str) -> Option<i64> {
    let words = words.trim();
    let number = |from: usize, to: usize| words.get(from..to)?.parse::<i64>().ok();
    let parts = [number(0, 4)?, number(5, 7)?, number(8, 10)?, number(11, 13)?, number(14, 16)?, number(17, 19)?];
    if words.as_bytes().get(4) != Some(&b'-') || words.as_bytes().get(10) != Some(&b'T') {
        return None;
    }
    let [year, month, day, hour, minute, second] = parts;
    let zone = words[19..].trim_start_matches(|letter: char| letter == '.' || letter.is_ascii_digit());
    let ahead = match zone.as_bytes() {
        [] | [b'Z'] => 0,
        [sign @ (b'+' | b'-'), ..] => {
            let hours = zone.get(1..3)?.parse::<i64>().ok()?;
            let minutes = zone.get(4..6).map_or(Some(0), |two| two.parse::<i64>().ok())?;
            (hours * 60 + minutes) * if *sign == b'+' { 60 } else { -60 }
        }
        _ => return None,
    };
    Some(days(year, month, day) * 86_400 + hour * 3600 + minute * 60 + second - ahead)
}

/// The days from 1970 to this one. Years begin in March here, so that the day more of a leap year stands at the end.
fn days(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let of_year = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let (age, year) = (year.div_euclid(400), year.rem_euclid(400));
    age * 146_097 + year * 365 + year / 4 - year / 100 + of_year - 719_468
}

/// The other way round: 2026-12-26T21:05:09Z.
pub fn to_words(seconds: i64) -> String {
    let (day, rest) = (seconds.div_euclid(86_400) + 719_468, seconds.rem_euclid(86_400));
    // Ages of 400 years, and again years that begin in March.
    let (age, of_age) = (day.div_euclid(146_097), day.rem_euclid(146_097));
    let year = (of_age - of_age / 1460 + of_age / 36_524 - of_age / 146_096) / 365;
    let of_year = of_age - (365 * year + year / 4 - year / 100);
    let month = (5 * of_year + 2) / 153;
    let date = of_year - (153 * month + 2) / 5 + 1;
    let month = if month < 10 { month + 3 } else { month - 9 };
    let year = year + age * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{date:02}T{:02}:{:02}:{:02}Z", rest / 3600, rest / 60 % 60, rest % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_come_back_as_they_were() {
        assert_eq!(from_words("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(from_words("2024-02-29T12:30:05Z"), Some(1_709_209_805));
        assert_eq!(from_words("2024-02-29T14:30:05.123+02:00"), Some(1_709_209_805));
        assert_eq!(from_words("not a time"), None);
        for when in [0, 1_709_209_805, -5_000_000_000] {
            assert_eq!(from_file(&to_file(when)), Some(when));
        }
        assert_eq!(from_file("2024-02-29T12:30:05Z"), Some(1_709_209_805));
        assert_eq!(to_words(1_709_209_805), "2024-02-29T12:30:05Z");
        for day in (-719_000..800_000_i64).step_by(997) {
            let when = day * 86_400 + day.rem_euclid(86_400);
            assert_eq!(from_words(&to_words(when)), Some(when).filter(|_| to_words(when).len() == 20), "{}", to_words(when));
        }
    }
}
