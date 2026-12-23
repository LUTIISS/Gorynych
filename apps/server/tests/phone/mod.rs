//! A phone for tests: it makes keys and signs like a real one.

use ciborium::Value as Cbor;
use p256::ecdsa::signature::Signer as _;
use p256::ecdsa::{Signature, SigningKey};
use serde_json::json;
use sha2::{Digest as _, Sha256};

pub const PRESENT: u8 = 0x01;
pub const VERIFIED: u8 = 0x04;
const HAS_KEY: u8 = 0x40;

pub struct Phone {
    secret: SigningKey,
    pub id: Vec<u8>,
    pub flags: u8,
    pub counter: u32,
}

pub fn client(kind: &str, challenge: &str, origin: &str) -> Vec<u8> {
    json!({ "type": kind, "challenge": challenge, "origin": origin, "crossOrigin": false }).to_string().into_bytes()
}

impl Phone {
    pub fn new(seed: u8) -> Self {
        Self {
            secret: SigningKey::from_slice(&[seed; 32]).unwrap(),
            id: vec![seed; 20],
            flags: PRESENT | VERIFIED,
            counter: 0,
        }
    }

    fn data(&self, host: &str) -> Vec<u8> {
        [&Sha256::digest(host.as_bytes())[..], &[self.flags], &self.counter.to_be_bytes()].concat()
    }

    pub fn attestation(&self, host: &str) -> Vec<u8> {
        let point = self.secret.verifying_key().to_encoded_point(false);
        let int = |n: i64| Cbor::Integer(n.into());
        let cose = Cbor::Map(vec![
            (int(1), int(2)),
            (int(3), int(-7)),
            (int(-1), int(1)),
            (int(-2), Cbor::Bytes(point.x().unwrap().to_vec())),
            (int(-3), Cbor::Bytes(point.y().unwrap().to_vec())),
        ]);
        let mut data = self.data(host);
        data[32] |= HAS_KEY;
        data.extend([0; 16]);
        data.extend((self.id.len() as u16).to_be_bytes());
        data.extend(&self.id);
        ciborium::into_writer(&cose, &mut data).unwrap();
        let object = Cbor::Map(vec![
            (Cbor::Text("fmt".into()), Cbor::Text("none".into())),
            (Cbor::Text("attStmt".into()), Cbor::Map(Vec::new())),
            (Cbor::Text("authData".into()), Cbor::Bytes(data)),
        ]);
        let mut bytes = Vec::new();
        ciborium::into_writer(&object, &mut bytes).unwrap();
        bytes
    }

    /// Authenticator data and signature.
    pub fn sign(&self, client: &[u8], host: &str) -> (Vec<u8>, Vec<u8>) {
        let data = self.data(host);
        let signed = [&data[..], &Sha256::digest(client)[..]].concat();
        let signature: Signature = self.secret.sign(&signed);
        (data, signature.to_der().as_bytes().to_vec())
    }
}
