//! One sheet of a table of Excel or of others like it, as JSON: the words of its cells as they look there, with what is bold, what
//! has a colour and what stands at the right.

use std::io::Cursor;

use calamine::{Data, Reader as _, SheetType, SheetVisible, Sheets, StyleRange, open_workbook_auto_from_rs};
use serde_json::{Value, json};

use crate::No;
use crate::format::{Language, Moment, general, moment, number};

/// Nobody reads more in a browser.
const MOST_ROWS: usize = 5000;
const MOST_COLUMNS: usize = 200;
/// In letters.
const LONGEST: usize = 4000;

pub fn sheet(bytes: &'static [u8], place: usize, language: Language) -> Result<Vec<u8>, No> {
    if is_locked(bytes) {
        return Err(No::Locked);
    }
    let mut book: Sheets<Cursor<&[u8]>> = open_workbook_auto_from_rs(Cursor::new(bytes)).map_err(|_| No::Broken)?;
    let seen = book.sheets_metadata().iter().filter(|one| one.visible == SheetVisible::Visible);
    let names: Vec<String> = seen.filter(|one| one.typ == SheetType::WorkSheet).map(|one| one.name.clone()).collect();
    let name = names.get(place).ok_or(No::Broken)?;
    let cells = book.worksheet_range(name).map_err(|_| No::Broken)?;
    // Only the newer files tell about looks.
    let looks = book.worksheet_style(name).unwrap_or_else(|_| StyleRange::empty());
    let (Some((top, left)), Some((bottom, right))) = (cells.start(), cells.end()) else {
        return written(&json!({ "sheets": names, "rows": [] }));
    };
    let all = bottom as usize + 1;
    let across = (right as usize + 1).min(MOST_COLUMNS);
    let mut rows = Vec::new();
    for row in 0..all.min(MOST_ROWS) as u32 {
        let mut line: Vec<Value> = (0..across as u32)
            .map(|column| {
                let value = (row >= top && column >= left).then(|| cells.get_value((row, column))).flatten();
                cell(value.unwrap_or(&Data::Empty), &looks, (row, column), language)
            })
            .collect();
        while line.last().is_some_and(|cell| cell == "") {
            line.pop();
        }
        rows.push(line);
    }
    let mut said = json!({ "sheets": names, "rows": rows });
    if all > MOST_ROWS {
        said["more"] = (all - MOST_ROWS).into();
    }
    written(&said)
}

fn written(said: &Value) -> Result<Vec<u8>, No> {
    serde_json::to_vec(said).map_err(|_| No::Broken)
}

/// Office puts a file with a password into a box of its own.
pub fn is_locked(bytes: &[u8]) -> bool {
    let name: Vec<u8> = "EncryptedPackage".encode_utf16().flat_map(u16::to_le_bytes).collect();
    bytes.starts_with(&[0xd0, 0xcf, 0x11, 0xe0]) && bytes.windows(name.len()).any(|part| part == name)
}

fn cell(value: &Data, looks: &StyleRange, at: (u32, u32), language: Language) -> Value {
    let look = looks.get(at);
    let code = look.and_then(|look| look.number_format.as_ref()).map_or("", |format| format.format_code.as_str());
    let (text, is_number) = match value {
        Data::Empty => (String::new(), false),
        Data::String(text) => (text.chars().take(LONGEST).collect(), false),
        Data::Int(value) => (number(*value as f64, code, language), true),
        Data::Float(value) => (number(*value, code, language), true),
        Data::Bool(value) => (if *value { "TRUE" } else { "FALSE" }.into(), false),
        Data::DateTime(value) => {
            let (year, month, day, hour, minute, second, _) = value.to_ymd_hms_milli();
            let at: Moment = (year, month, day, hour, minute, second);
            (moment(at, value.as_f64(), code, language), true)
        }
        Data::DateTimeIso(text) | Data::DurationIso(text) => (text.clone(), true),
        Data::Error(problem) => (problem.to_string(), false),
    };
    let text = if text.is_empty() && is_number && code.is_empty() { general(0.0, language) } else { text };
    let is_bold = look.and_then(|look| look.font.as_ref()).is_some_and(|font| font.is_bold());
    let color = |color: calamine::Color| format!("#{:02x}{:02x}{:02x}", color.red, color.green, color.blue);
    let fill =
        look.and_then(|look| look.fill.as_ref()).and_then(|fill| fill.get_color()).filter(|color| !color.is_white());
    if !is_bold && !is_number && fill.is_none() {
        return text.into();
    }
    let mut said = json!({ "text": text });
    if is_bold {
        said["bold"] = true.into();
    }
    if is_number {
        said["end"] = true.into();
    }
    if let Some(fill) = fill {
        said["fill"] = color(fill).into();
        if let Some(ink) = look.and_then(|look| look.font.as_ref()).and_then(|font| font.color) {
            said["ink"] = color(ink).into();
        }
    }
    said
}
