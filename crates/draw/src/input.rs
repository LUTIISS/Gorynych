//! The file, as it was opened by the core. It is not read as a whole: of a hundred megabytes a page needs a few.

use std::ptr::null_mut;

use crate::No;

pub fn input() -> Result<&'static [u8], No> {
    // SAFETY: a struct of plain numbers, filled in by the call.
    let mut about: libc::stat = unsafe { std::mem::zeroed() };
    // SAFETY: it only writes into that struct.
    let is_there = unsafe { libc::fstat(0, &mut about) } == 0;
    let size = usize::try_from(about.st_size).unwrap_or_default();
    if !is_there || size == 0 {
        return Err(No::Broken);
    }
    // SAFETY: only for reading, and for as long as this process lives. If somebody makes the file shorter meanwhile, macOS
    // ends the process, and the core asks again.
    let at = unsafe { libc::mmap(null_mut(), size, libc::PROT_READ, libc::MAP_PRIVATE, 0, 0) };
    if at == libc::MAP_FAILED {
        return Err(No::Broken);
    }
    // SAFETY: so many bytes lie there, nobody here writes to them, and they are never given back.
    Ok(unsafe { std::slice::from_raw_parts(at.cast(), size) })
}
