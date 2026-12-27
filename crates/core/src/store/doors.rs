//! Who may come in: the devices and the other Macs with their keys, the links that let one in, and where news for them go.

use anyhow::Result;
use rusqlite::{OptionalExtension as _, Row, params};

use super::{Store, Writing, now, seconds};
use crate::let_in;

/// Where the browser of a device takes news, and what they are sealed with.
#[derive(Clone, PartialEq, Debug)]
pub struct PushTo {
    pub endpoint: String,
    pub key: Vec<u8>,
    pub secret: Vec<u8>,
}

/// Who is behind a request, as far as the store knows. Times are in seconds.
pub struct Presence {
    pub device: String,
    pub passkey: Option<String>,
    pub born: i64,
    pub proven: i64,
    pub used: i64,
}

fn presence(row: &Row) -> rusqlite::Result<Presence> {
    let (device, passkey) = (row.get(0)?, row.get(1)?);
    Ok(Presence { device, passkey, born: row.get(2)?, proven: row.get(3)?, used: row.get(4)? })
}

pub struct DeviceRow {
    pub id: String,
    pub name: String,
    pub created: String,
    pub seen: String,
    /// Another Gorynych, and not a browser.
    pub mac: bool,
    pub passkey: Option<String>,
    /// The device whose link it has come by. It may be gone itself.
    pub by: Option<String>,
}

/// A link that was good. With this it is used up.
pub struct Opened {
    /// The device that has made it, or the name of the window.
    pub by: Option<String>,
}

impl Store {
    fn let_in_by(&self) -> Result<let_in::By> {
        Ok(self.own(let_in::KEPT)?.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default())
    }

    pub fn open_links(&self) -> Result<Vec<String>> {
        let now = jiff::Timestamp::now().as_second();
        self.all("SELECT code FROM link WHERE expires >= ?", [now], |row| row.get(0))
    }

    /// The key of another Gorynych, for as long as it is let in here.
    pub fn mac_of(&self, device: &str) -> Result<Option<Vec<u8>>> {
        let sql = "SELECT mac FROM device WHERE id = ? AND mac IS NOT NULL";
        Ok(self.one(sql, [device], |row| row.get(0)).optional()?)
    }

    pub fn device_of(&self, token: &str) -> Result<Option<Presence>> {
        Ok(self
            .one("SELECT id, passkey, born, proven, used FROM device WHERE token = ?", [token], presence)
            .optional()?)
    }

    pub fn presence(&self, device: &str) -> Result<Option<Presence>> {
        Ok(self
            .one("SELECT id, passkey, born, proven, used FROM device WHERE id = ?", [device], presence)
            .optional()?)
    }

    pub fn passkey(&self, id: &str) -> Result<Option<(Vec<u8>, u32)>> {
        let read = |row: &Row| Ok((row.get(0)?, row.get(1)?));
        Ok(self.one("SELECT key, counter FROM passkey WHERE id = ?", [id], read).optional()?)
    }

    pub fn devices(&self) -> Result<Vec<DeviceRow>> {
        let sql = "SELECT id, name, created, seen, mac IS NOT NULL, passkey FROM device ORDER BY seen DESC";
        let mut all = self.all(sql, [], |row| {
            Ok(DeviceRow {
                id: row.get(0)?,
                name: row.get(1)?,
                created: row.get(2)?,
                seen: row.get(3)?,
                mac: row.get(4)?,
                passkey: row.get(5)?,
                by: None,
            })
        })?;
        let mut by = self.let_in_by()?;
        all.iter_mut().for_each(|device| device.by = by.remove(&device.id));
        Ok(all)
    }

    pub fn pushes(&self) -> Result<Vec<(String, PushTo)>> {
        self.all("SELECT device, endpoint, key, secret FROM push ORDER BY device", [], |row| {
            Ok((row.get(0)?, PushTo { endpoint: row.get(1)?, key: row.get(2)?, secret: row.get(3)? }))
        })
    }
}

impl Writing<'_> {
    /// `device`: who has made it. It goes with the device.
    pub fn add_link(&self, code: &str, expires: i64, device: Option<&str>) -> Result<()> {
        self.db.execute("DELETE FROM link WHERE expires < ?", [jiff::Timestamp::now().as_second()])?;
        self.db.execute("INSERT INTO link(code, expires, device) VALUES(?, ?, ?)", params![code, expires, device])?;
        Ok(())
    }

    /// `None`: the code was no good. It is gone after this, good or not.
    pub fn use_link(&self, code: &str) -> Result<Option<Opened>> {
        let sql = "DELETE FROM link WHERE code = ? RETURNING expires, device";
        let read = |row: &Row| Ok((row.get(0)?, Opened { by: row.get(1)? }));
        let link: Option<(i64, Opened)> = self.one(sql, [code], read).optional()?;
        Ok(link.filter(|(expires, _)| *expires >= seconds()).map(|(_, opened)| opened))
    }

    /// Whatever has come by a link of the Mac itself, from its window or from a browser there, has nobody to go with. Only a device from outside
    /// has a key.
    pub fn keep_who_let_in(&self, device: &str, Opened { by }: Opened) -> Result<()> {
        let ids = |of: &str| self.all(of, [], |row| row.get::<_, String>(0));
        let there = ids("SELECT id FROM device")?;
        let far = ids("SELECT id FROM device WHERE passkey IS NOT NULL")?;
        let mut kept = self.let_in_by()?;
        kept.retain(|one, _| there.contains(one) && one != device);
        if let Some(by) = by.filter(|by| far.contains(by)) {
            kept.insert(device.to_owned(), by);
        }
        self.keep_own(let_in::KEPT, &serde_json::to_vec(&kept)?)
    }

    pub fn add_device(&self, id: &str, name: &str, token: &str, passkey: Option<&str>) -> Result<()> {
        let now = now();
        let sql = "INSERT INTO device(id, name, token, created, seen, passkey, born) VALUES(?, ?, ?, ?, ?, ?, ?)";
        self.db.execute(sql, params![id, name, token, now, now, passkey, seconds()])?;
        Ok(())
    }

    /// Gives the id that it has from now on. One that comes once more is the same as before: with a second id something of it would
    /// stay when the person takes it off the list. No cookie leads to it, what stands there for one is no hash of anything.
    pub fn add_mac(&self, id: &str, name: &str, key: &[u8]) -> Result<String> {
        let now = now();
        let again = "UPDATE device SET name = ?, seen = ? WHERE mac = ? RETURNING id";
        if let Some(known) = self.one(again, params![name, now, key], |row| row.get(0)).optional()? {
            return Ok(known);
        }
        let sql = "INSERT INTO device(id, name, token, created, seen, born, mac) VALUES(?, ?, ?, ?, ?, ?, ?)";
        self.db.execute(sql, params![id, name, format!("mac {id}"), now, now, seconds(), key])?;
        Ok(id.to_owned())
    }

    pub fn seen_device(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE device SET seen = ?, used = ? WHERE id = ?", params![now(), seconds(), id])?;
        Ok(())
    }

    /// The person has just shown a face, a finger or the code of the device. With `token` its cookie is replaced.
    pub fn prove_device(&self, id: &str, passkey: &str, token: Option<&str>) -> Result<()> {
        let sql = "UPDATE device SET passkey = ?, proven = ?, used = ?, token = coalesce(?, token) WHERE id = ?";
        self.db.execute(sql, params![passkey, seconds(), seconds(), token, id])?;
        Ok(())
    }

    pub fn add_passkey(&self, id: &str, key: &[u8], counter: u32) -> Result<()> {
        self.db.execute("INSERT INTO passkey(id, key, counter) VALUES(?, ?, ?)", params![id, key, counter])?;
        Ok(())
    }

    pub fn count_passkey(&self, id: &str, counter: u32) -> Result<()> {
        self.db.execute("UPDATE passkey SET counter = ? WHERE id = ?", params![counter, id])?;
        Ok(())
    }

    pub fn set_push(&self, device: &str, to: Option<&PushTo>) -> Result<()> {
        self.whole(|| {
            self.db.execute("DELETE FROM push WHERE device = ?", [device])?;
            if let Some(PushTo { endpoint, key, secret }) = to {
                // A page that was installed anew is another device with the same address.
                self.db.execute("DELETE FROM push WHERE endpoint = ?", [endpoint])?;
                let sql = "INSERT INTO push(device, endpoint, key, secret) VALUES(?, ?, ?, ?)";
                self.db.execute(sql, params![device, endpoint, key, secret])?;
            }
            Ok(())
        })
    }

    /// Also everything that has come in with the same key: on an iPhone the browser and the installed page are two
    /// devices with one key, and a lost phone is lost with both. Gives the devices that are gone.
    pub fn remove_device(&self, id: &str) -> Result<Vec<String>> {
        let key: Option<String> =
            self.db.query_row("SELECT passkey FROM device WHERE id = ?", [id], |row| row.get(0)).optional()?.flatten();
        // Half of it would be a lost phone that stands on no list any more and still gets what agents write.
        self.whole(|| {
            let gone: Vec<String> =
                self.all("DELETE FROM device WHERE id = ? OR passkey = ? RETURNING id", params![id, key], |row| {
                    row.get(0)
                })?;
            self.db.execute("DELETE FROM passkey WHERE id = ?", [&key])?;
            for device in &gone {
                self.db.execute("DELETE FROM link WHERE device = ?", [device])?;
                self.set_push(device, None)?;
            }
            Ok(gone)
        })
    }

    /// Whoever comes from outside makes a key in the first minutes, and another Mac brings one.
    pub fn forget_devices_without_a_key(&self) -> Result<()> {
        let gone = "SELECT id FROM device WHERE passkey IS NULL AND mac IS NULL";
        self.db.execute(&format!("DELETE FROM link WHERE device IN ({gone})"), [])?;
        self.db.execute(&format!("DELETE FROM push WHERE device IN ({gone})"), [])?;
        self.db.execute("DELETE FROM device WHERE passkey IS NULL AND mac IS NULL", [])?;
        Ok(())
    }
}
