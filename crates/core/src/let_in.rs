//! Who has let in whom. A phone that is lost may have let in others before anybody has noticed it, so whoever takes it off the list is asked
//! about those as well. The browser of a phone and its page on the Home Screen have one key, and here they are one.

use std::collections::BTreeMap;

use crate::store::DeviceRow;

/// Under this the store keeps, for each device, the one whose link it has come by.
pub const KEPT: &str = "let in by";
pub type By = BTreeMap<String, String>;

/// Those that have come by a link of this device, by a link of one of them, and so on. What has its own key is not named: it goes anyway.
pub fn brought_by(device: &DeviceRow, all: &[DeviceRow]) -> Vec<String> {
    let is_one = |one: &DeviceRow, other: &DeviceRow| {
        one.id == other.id || (one.passkey.is_some() && one.passkey == other.passkey)
    };
    let mut family: Vec<&DeviceRow> = all.iter().filter(|one| is_one(one, device)).collect();
    let mut brought = Vec::new();
    let mut next = 0;
    while let Some(parent) = family.get(next).copied() {
        next += 1;
        for child in all.iter().filter(|one| one.by.as_deref() == Some(&parent.id)) {
            if family.iter().any(|known| known.id == child.id) {
                continue;
            }
            brought.push(child.id.clone());
            family.extend(all.iter().filter(|one| is_one(one, child)));
        }
    }
    brought
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(id: &str, key: &str, by: &str) -> DeviceRow {
        let said = |word: &str| Some(word.to_owned()).filter(|word| !word.is_empty());
        let (created, seen) = (String::new(), String::new());
        DeviceRow { id: id.into(), name: id.into(), created, seen, mac: false, passkey: said(key), by: said(by) }
    }

    #[test]
    fn whoever_a_lost_phone_has_let_in_is_found_through_all_of_its_browsers() {
        let all = [
            device("safari", "phone", ""),
            device("home screen", "phone", "safari"),
            device("laptop", "laptop", "home screen"),
            device("laptop, another browser", "laptop", ""),
            device("a friend of the laptop", "x", "laptop, another browser"),
            device("tablet", "tablet", ""),
            device("no key", "", "tablet"),
            device("another without a key", "", ""),
        ];
        let brought = |at: usize| brought_by(&all[at], &all);
        for phone in [0, 1] {
            assert_eq!(brought(phone), ["laptop", "a friend of the laptop"], "its own two browsers go together anyway");
        }
        assert_eq!(brought(3), ["a friend of the laptop"]);
        assert_eq!((brought(5), brought(6), brought(7)), (vec!["no key".to_owned()], vec![], vec![]));
    }

    #[test]
    fn two_that_have_let_in_one_another_end() {
        // After a year with a new phone the old one is let in by it again.
        let all = [device("old", "a", "new"), device("new", "b", "old")];
        assert_eq!(brought_by(&all[0], &all), ["new"]);
    }
}
