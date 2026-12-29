//! Reads the square codes in a picture, such as the one that a site shows for its one-time codes. Such a picture can come from anywhere. So this runs for a
//! moment in a program of its own (`--read-square`), which knows nothing of the passwords and ends right afterwards.

use crate::otp::moved;
use rqrr::PreparedImage;
use std::io::{self, Read, Write};

/// No picture is larger. The browser makes it smaller first (vault-square.mjs).
const MOST: u32 = 4096;
/// Nobody has more of them on one page.
const FEW: usize = 8;

/// `grey` has one byte for each point, line by line, and 0 is black.
pub fn read(width: usize, height: usize, grey: &[u8]) -> Vec<String> {
    if width < 21 || height < 21 || grey.len() != width * height {
        return vec![];
    }
    let mut found: Vec<String> = vec![];
    // Pages with dark colours often show them the other way round, and nobody finds the corners then.
    for is_dark in [false, true] {
        let mut picture = PreparedImage::prepare_from_greyscale(width, height, |x, y| {
            let point = grey[y * width + x];
            if is_dark {
                255 - point
            } else {
                point
            }
        });
        for grid in picture.detect_grids().into_iter().take(FEW) {
            let Ok((_, words)) = grid.decode() else { continue };
            // One of them can hold all accounts that somebody has in another program.
            let several = moved(&words);
            for one in if several.is_empty() { vec![words] } else { several } {
                if !found.contains(&one) {
                    found.push(one);
                }
            }
        }
        if !found.is_empty() {
            break;
        }
    }
    found
}

/// The width and the height as four bytes each, the smallest first, and then the points. Answers with a list of words.
pub fn answer(mut from: impl Read, mut to: impl Write) -> io::Result<()> {
    let mut number = || {
        let mut bytes = [0; 4];
        from.read_exact(&mut bytes)?;
        Ok::<u32, io::Error>(u32::from_le_bytes(bytes))
    };
    let (width, height) = (number()?, number()?);
    if width > MOST || height > MOST {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut grey = vec![0; width as usize * height as usize];
    from.read_exact(&mut grey)?;
    let found = read(width as usize, height as usize, &grey);
    writeln!(to, "{}", serde_json::to_string(&found).expect("they are only words"))?;
    to.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A code for a site, as its rows of points. It was made with another program.
    const ROWS: &str = include_str!("../tests/files/square.txt");
    const WORDS: &str = "otpauth://totp/Shop:maria?secret=JBSWY3DPEHPK3PXP&issuer=Shop";

    /// Drawn with so many points for each of its own, and with an empty edge around it.
    fn drawn(size: usize, dark: u8, light: u8) -> (usize, Vec<u8>) {
        let rows: Vec<&str> = ROWS.lines().collect();
        let width = (rows.len() + 8) * size;
        let is_dark = |x: usize, y: usize| {
            let (x, y) = ((x / size).checked_sub(4), (y / size).checked_sub(4));
            x.zip(y).and_then(|(x, y)| rows.get(y)?.as_bytes().get(x)).is_some_and(|point| *point == b'#')
        };
        let grey = (0..width * width).map(|at| if is_dark(at % width, at / width) { dark } else { light }).collect();
        (width, grey)
    }

    #[test]
    fn a_code_is_read_in_light_and_dark_colours_and_in_every_size() {
        for (size, dark, light) in [(3, 0, 255), (5, 40, 230), (9, 255, 20)] {
            let (width, grey) = drawn(size, dark, light);
            assert_eq!(read(width, width, &grey), [WORDS], "{size}");
            let mut asked = [(width as u32).to_le_bytes(), (width as u32).to_le_bytes()].concat();
            asked.extend(&grey);
            let mut said = vec![];
            answer(&asked[..], &mut said).unwrap();
            assert_eq!(serde_json::from_slice::<Vec<String>>(&said).unwrap(), [WORDS]);
        }
    }

    #[test]
    fn what_is_no_code_ends_at_once() {
        assert!(read(0, 0, &[]).is_empty() && read(100, 100, &[1, 2, 3]).is_empty());
        let mut number = 7_u32;
        let noise: Vec<u8> = (0..300 * 300)
            .map(|_| {
                number = number.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                (number >> 16) as u8
            })
            .collect();
        assert!(read(300, 300, &noise).is_empty());
        let huge = [u32::MAX.to_le_bytes(), 1_u32.to_le_bytes()].concat();
        assert!(answer(&huge[..], vec![]).is_err() && answer(&[1_u8, 2][..], vec![]).is_err());
    }
}
