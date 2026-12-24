//! Face ID and its relatives (WebAuthn). The phone makes a pair of keys and keeps the secret one; it signs a fresh
//! question only after the person has been recognized. Here lies the open key, which is good for nothing but checking.
//!
//! Only what this service needs is understood: ES256 keys, no attestation, the person always verified.

use anyhow::{Context as _, Result, bail, ensure};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ciborium::Value as Cbor;
use p256::ecdsa::signature::Verifier as _;
use p256::ecdsa::{Signature, VerifyingKey};
use serde_json::Value;
use sha2::{Digest as _, Sha256};

const PRESENT: u8 = 0x01;
const VERIFIED: u8 = 0x04;
const HAS_KEY: u8 = 0x40;

/// Where the page is, as the browser and the phone see it.
#[derive(Clone, Debug)]
pub struct Place {
    /// `https://hq.example.com`
    pub origin: String,
    /// `hq.example.com`, with the port when it is not the usual one. What the browser writes into `Host`.
    pub host: String,
    /// The same without the port: a key belongs to a name.
    pub name: String,
}

impl Place {
    pub fn of(address: &str) -> Option<Self> {
        let origin = address.trim_end_matches('/').to_owned();
        let host = origin.strip_prefix("https://")?.to_owned();
        let name = match host.rsplit_once(':') {
            Some((name, port)) if port.parse::<u16>().is_ok() => name.to_owned(),
            _ => host.clone(),
        };
        Some(Self { origin, host, name })
    }
}

#[derive(Debug, PartialEq)]
pub struct NewKey {
    pub id: String,
    pub key: Vec<u8>,
    pub counter: u32,
}

pub fn encode(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

/// What a browser has sent does not fit. Only somebody who works on the app can do something with the words, so the page has
/// words of its own for it.
#[derive(Debug)]
pub struct BadKey(String);

impl std::fmt::Display for BadKey {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(&self.0)
    }
}

impl std::error::Error for BadKey {}

pub fn bad_key(problem: anyhow::Error) -> BadKey {
    BadKey(format!("{problem:#}"))
}

pub fn decode(text: &str) -> Result<Vec<u8>> {
    URL_SAFE_NO_PAD.decode(text.trim_end_matches('=')).context("bad base64")
}

/// The question that this answer belongs to. The rest of the client's words is checked here too.
pub fn question(client: &[u8], kind: &str, place: &Place) -> Result<String> {
    let client: Value = serde_json::from_slice(client).context("bad client data")?;
    ensure!(client["type"] == kind, "an answer to another kind of question");
    // The browser writes the origin itself, so a copy of the page elsewhere cannot use the key.
    ensure!(client["origin"] == place.origin.as_str(), "the answer is from another page");
    ensure!(client["crossOrigin"] != true, "the page was inside another page");
    Ok(client["challenge"].as_str().context("no challenge")?.to_owned())
}

struct Said<'a> {
    flags: u8,
    counter: u32,
    rest: &'a [u8],
}

fn authenticator<'a>(data: &'a [u8], place: &Place) -> Result<Said<'a>> {
    ensure!(data.len() >= 37, "authenticator data is too short");
    ensure!(data[..32] == Sha256::digest(place.name.as_bytes())[..], "a key of another site");
    let flags = data[32];
    ensure!(flags & PRESENT != 0 && flags & VERIFIED != 0, "the person was not verified");
    Ok(Said { flags, counter: u32::from_be_bytes(data[33..37].try_into()?), rest: &data[37..] })
}

pub fn new_key(attestation: &[u8], place: &Place) -> Result<NewKey> {
    let object: Cbor = ciborium::from_reader(attestation).context("bad attestation")?;
    let data =
        field(&object, &Cbor::Text("authData".into())).and_then(Cbor::as_bytes).context("no authenticator data")?;
    let said = authenticator(data, place)?;
    ensure!(said.flags & HAS_KEY != 0 && said.rest.len() > 18, "no key");
    let length = usize::from(u16::from_be_bytes([said.rest[16], said.rest[17]]));
    ensure!((1..=1023).contains(&length) && said.rest.len() > 18 + length, "bad key id");
    let (id, cose) = said.rest[18..].split_at(length);
    let cose: Cbor = ciborium::from_reader(cose).context("bad key")?;
    let number = |name: i64| field(&cose, &Cbor::Integer(name.into())).and_then(Cbor::as_integer).map(i128::from);
    ensure!((number(1), number(3), number(-1)) == (Some(2), Some(-7), Some(1)), "a kind of key that is not used here");
    let part = |name: i64| -> Result<&Vec<u8>> {
        let bytes = field(&cose, &Cbor::Integer(name.into())).and_then(Cbor::as_bytes).context("no point")?;
        ensure!(bytes.len() == 32, "bad point");
        Ok(bytes)
    };
    let key = [&[4u8][..], part(-2)?, part(-3)?].concat();
    VerifyingKey::from_sec1_bytes(&key).context("a point that is not on the curve")?;
    Ok(NewKey { id: encode(id), key, counter: said.counter })
}

/// Checks a signed answer and gives the new count of the key.
pub fn check(client: &[u8], data: &[u8], signature: &[u8], key: &[u8], counter: u32, place: &Place) -> Result<u32> {
    let said = authenticator(data, place)?;
    let signed = [data, &Sha256::digest(client)[..]].concat();
    let signature = Signature::from_der(signature).context("bad signature")?;
    VerifyingKey::from_sec1_bytes(key)?.verify(&signed, &signature).context("the signature does not match")?;
    // Keys that Apple keeps in sync always say zero. One that counts and goes back has been copied.
    if (said.counter, counter) != (0, 0) && said.counter <= counter {
        bail!("the key counts backwards");
    }
    Ok(said.counter)
}

fn field<'a>(map: &'a Cbor, name: &Cbor) -> Option<&'a Cbor> {
    map.as_map()?.iter().find(|(key, _)| key == name).map(|(_, value)| value)
}

#[cfg(test)]
#[path = "../tests/phone/mod.rs"]
mod phone;

#[cfg(test)]
mod tests {
    use super::phone::{PRESENT, Phone, client};
    use super::*;

    fn place() -> Place {
        Place::of("https://hq.example.com/").unwrap()
    }

    fn known(phone: &Phone) -> NewKey {
        new_key(&phone.attestation("hq.example.com"), &place()).unwrap()
    }

    #[test]
    fn a_phone_is_known_by_its_key() {
        let phone = Phone::new(7);
        let key = known(&phone);
        assert_eq!(key.id, encode(&phone.id));
        let client = client("webauthn.get", "q", "https://hq.example.com");
        assert_eq!(question(&client, "webauthn.get", &place()).unwrap(), "q");
        let (data, signature) = phone.sign(&client, "hq.example.com");
        assert_eq!(check(&client, &data, &signature, &key.key, 0, &place()).unwrap(), 0);
    }

    #[test]
    fn a_key_belongs_to_the_name_whatever_the_port() {
        let place = Place::of("https://hq.example.com:8443").unwrap();
        assert_eq!((place.host.as_str(), place.name.as_str()), ("hq.example.com:8443", "hq.example.com"));
        let phone = Phone::new(7);
        let key = new_key(&phone.attestation("hq.example.com"), &place).unwrap();
        let client = client("webauthn.get", "q", "https://hq.example.com:8443");
        assert!(question(&client, "webauthn.get", &place).is_ok());
        let (data, signature) = phone.sign(&client, "hq.example.com");
        assert!(check(&client, &data, &signature, &key.key, 0, &place).is_ok());
        assert!(Place::of("http://hq.example.com").is_none(), "without encryption there is no way in from outside");
    }

    #[test]
    fn another_phone_or_changed_words_do_not_pass() {
        let key = known(&Phone::new(7));
        let words = client("webauthn.get", "q", "https://hq.example.com");
        let (data, signature) = Phone::new(8).sign(&words, "hq.example.com");
        assert!(check(&words, &data, &signature, &key.key, 0, &place()).is_err());
        let (data, signature) = Phone::new(7).sign(&words, "hq.example.com");
        let other = client("webauthn.get", "other", "https://hq.example.com");
        assert!(check(&other, &data, &signature, &key.key, 0, &place()).is_err());
        let mut changed = data.clone();
        changed[36] = 9;
        assert!(check(&words, &changed, &signature, &key.key, 0, &place()).is_err());
    }

    #[test]
    fn a_copy_of_the_page_on_another_address_gets_nothing() {
        for (kind, origin) in [("webauthn.get", "https://hq.example.co"), ("webauthn.create", "https://hq.example.com")]
        {
            assert!(question(&client(kind, "q", origin), "webauthn.get", &place()).is_err(), "{kind} {origin}");
        }
        let words = client("webauthn.get", "q", "https://hq.example.com");
        let phone = Phone::new(7);
        let (data, signature) = phone.sign(&words, "evil.example");
        assert!(check(&words, &data, &signature, &known(&phone).key, 0, &place()).is_err());
        assert!(new_key(&phone.attestation("evil.example"), &place()).is_err());
    }

    #[test]
    fn a_phone_that_did_not_look_at_the_person_does_not_pass() {
        let mut phone = Phone::new(7);
        let key = known(&phone);
        phone.flags = PRESENT;
        let words = client("webauthn.get", "q", "https://hq.example.com");
        let (data, signature) = phone.sign(&words, "hq.example.com");
        assert!(check(&words, &data, &signature, &key.key, 0, &place()).is_err());
        assert!(new_key(&phone.attestation("hq.example.com"), &place()).is_err());
    }

    #[test]
    fn a_copied_key_is_noticed_by_its_count() {
        let mut phone = Phone::new(7);
        let key = known(&phone);
        let words = client("webauthn.get", "q", "https://hq.example.com");
        phone.counter = 5;
        let (data, signature) = phone.sign(&words, "hq.example.com");
        assert_eq!(check(&words, &data, &signature, &key.key, 4, &place()).unwrap(), 5);
        assert!(check(&words, &data, &signature, &key.key, 5, &place()).is_err());
    }

    #[test]
    fn rubbish_is_refused_and_never_breaks_anything() {
        let phone = Phone::new(7);
        let good = phone.attestation("hq.example.com");
        for cut in 0..good.len() {
            assert!(new_key(&good[..cut], &place()).is_err(), "{cut}");
        }
        for data in [&b""[..], &[0; 36], &[0xff; 400]] {
            assert!(check(b"{}", data, data, data, 0, &place()).is_err());
            assert!(new_key(data, &place()).is_err());
        }
    }
}
