//! Whether the mouse still reaches him. The same creature of another app stops hearing it after some hours, a sleep or another display,
//! and nothing but a restart helps. So macOS is asked now and then who would get a press on him, and when he would not he is made
//! anew: that costs nothing and nobody sees it.

/// Who would get a press at some place.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Under {
    Him,
    /// Something that lies over him: a menu, a notice, the picture of a locked Mac.
    Above,
    /// What lies behind him, as if he were not there.
    Behind,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Verdict {
    /// He is well, or nobody can say at this moment.
    Fine,
    /// He gets presses also where there is only air around him, and keeps them from the windows behind.
    Leaks,
    /// He has to be made anew.
    Deaf,
}

/// One answer may come in the middle of a change. Only two that say the same count.
#[derive(Default)]
pub struct Pulse(u8);

impl Pulse {
    /// `him`: at his body. `air`: at a place of his square where nothing is drawn.
    pub fn feel(&mut self, him: Under, air: Under) -> Verdict {
        match (him, air) {
            (Under::Behind, _) if self.0 > 0 => {
                self.0 = 0;
                return Verdict::Deaf;
            }
            (Under::Behind, _) => self.0 += 1,
            (Under::Him, Under::Him) => {
                self.0 = 0;
                return Verdict::Leaks;
            }
            (Under::Him, _) => self.0 = 0,
            (Under::Above, _) => {}
        }
        Verdict::Fine
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Under::{Above, Behind, Him};
    use Verdict::{Deaf, Fine, Leaks};

    fn felt(answers: &[(Under, Under)]) -> Vec<Verdict> {
        let mut pulse = Pulse::default();
        answers.iter().map(|(him, air)| pulse.feel(*him, *air)).collect()
    }

    #[test]
    fn whoever_does_not_hear_the_mouse_twice_in_a_row_is_made_anew() {
        assert_eq!(felt(&[(Him, Behind), (Behind, Behind), (Behind, Behind), (Him, Behind)]), [Fine, Fine, Deaf, Fine]);
        assert_eq!(felt(&[(Behind, Behind), (Him, Behind), (Behind, Behind)]), [Fine, Fine, Fine], "not in a row");
        // Again and again when it does not help, and not at every look.
        assert_eq!(felt(&[(Behind, Behind); 4]), [Fine, Deaf, Fine, Deaf]);
    }

    #[test]
    fn something_that_lies_over_him_says_nothing_about_him() {
        assert_eq!(felt(&[(Above, Above); 3]), [Fine; 3]);
        assert_eq!(felt(&[(Behind, Behind), (Above, Behind), (Behind, Behind)]), [Fine, Fine, Deaf]);
    }

    /// On macOS 27.2 a real window has answered `Him` and `Behind`: there the mouse goes through where nothing is drawn. macOS 14, the
    /// oldest one that the app opens on, was not at hand. If it keeps the mouse there the answer is `Him` twice, and that is `Leaks`: from
    /// then on `Stage::follow` looks where the pointer is, and he takes the mouse only while it is on him.
    #[test]
    fn it_is_seen_when_the_air_around_him_keeps_the_mouse() {
        assert_eq!(felt(&[(Him, Him), (Him, Above), (Him, Behind)]), [Leaks, Fine, Fine]);
    }
}
