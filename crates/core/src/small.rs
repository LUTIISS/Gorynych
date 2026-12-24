//! Sound that has come from a phone in a quarter of its size: four bits for the difference to the sample before (IMA ADPCM). The
//! page makes it in `web/src/voice/small.ts`, which says why it is this and not Opus.

/// How far the next sample can be from the last one, in steps that grow with the sound.
const STEPS: [i32; 89] = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107,
    118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963,
    1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894,
    6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794,
    32767,
];
/// Where to go in them after a small difference and after a large one.
const MOVES: [i32; 8] = [-1, -1, -1, -1, 2, 4, 6, 8];

/// The samples of one piece: the first one in two bytes, the step it begins with, whether the last half byte means nothing,
/// and then two samples to a byte.
pub fn larger(small: &[u8]) -> Option<Vec<i16>> {
    if small.is_empty() {
        return Some(Vec::new());
    }
    let (&[first, second, step, odd], rest) = small.split_first_chunk()?;
    let mut last = i32::from(i16::from_le_bytes([first, second]));
    let mut step = usize::from(step);
    STEPS.get(step)?;
    let mut sound = Vec::with_capacity(1 + 2 * rest.len());
    sound.push(last as i16);
    for four in rest.iter().flat_map(|byte| [byte & 15, byte >> 4]) {
        let code = i32::from(four & 7);
        let change = (2 * code + 1) * STEPS[step] / 8;
        last = (last + if four & 8 == 0 { change } else { -change }).clamp(i16::MIN.into(), i16::MAX.into());
        step = (step as i32 + MOVES[code as usize]).clamp(0, STEPS.len() as i32 - 1) as usize;
        sound.push(last as i16);
    }
    if odd == 1 {
        sound.pop();
    }
    Some(sound)
}

#[cfg(test)]
mod tests {
    use super::larger;

    #[test]
    fn what_the_page_has_made_smaller_comes_back() {
        // The same example stands in `web/src/voice/small.test.ts`: 100, 160, 90, -700, -650, 12 and the loudest there is.
        assert_eq!(larger(&[100, 0, 52, 0, 0x80, 0x0b, 0x73]).unwrap(), [100, 232, 112, -654, -555, 78, 1311]);
        assert_eq!(larger(&[100, 0, 52, 1, 0x80, 0x0b, 0x73]).unwrap().len(), 6);
        assert_eq!(larger(&[0x18, 0xfc, 0, 0]).unwrap(), [-1000]);
        assert_eq!(larger(&[]).unwrap(), [0i16; 0]);
    }

    #[test]
    fn nonsense_is_no_sound_and_no_end_of_the_app() {
        assert_eq!(larger(&[1, 2]), None);
        assert_eq!(larger(&[0, 0, 89, 0, 1, 2]), None);
        assert_eq!(larger(&[0xff, 0x7f, 88, 0, 0x77, 0xff, 0x77, 0xff]).unwrap().len(), 9);
    }
}
