//! Tables that are plain text: CSV with commas, semicolons or tabs. Those of Excel are read by the drawer (`crates/draw`).

use serde::Serialize;

/// One sheet of a table, for a page. `rows` has words, or words with their looks (docs/api.md).
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Table {
    pub sheets: Vec<String>,
    pub rows: Vec<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<usize>,
}

/// Nobody reads more in a browser, and a phone could not hold it.
const MOST_ROWS: usize = 5000;
const MOST_COLUMNS: usize = 200;
/// In letters. A cell can hold a whole book.
const LONGEST: usize = 4000;

/// The sign between the cells: the one that the first lines have the most of, and each as many as the others.
fn between(text: &str) -> char {
    let lines: Vec<&str> = text.lines().filter(|line| !line.trim().is_empty()).take(20).collect();
    let score = |sign: char| {
        let counts: Vec<usize> = lines.iter().map(|line| outside_quotes(line, sign)).collect();
        let first = counts.first().copied().unwrap_or_default();
        let alike = counts.iter().filter(|count| **count == first && first > 0).count();
        (alike, first)
    };
    [';', '\t', ',', '|'].into_iter().max_by_key(|sign| score(*sign)).filter(|sign| score(*sign).1 > 0).unwrap_or(',')
}

fn outside_quotes(line: &str, sign: char) -> usize {
    let mut is_quoted = false;
    line.chars()
        .filter(|letter| {
            is_quoted ^= *letter == '"';
            !is_quoted && *letter == sign
        })
        .count()
}

/// `name` tells whether it says itself that tabs stand between the cells.
pub(crate) fn of_text(name: &str, text: &str) -> Table {
    // Excel writes the sign into the first line, for itself.
    let (sign, text) = match text.strip_prefix("sep=").and_then(|rest| rest.split_once('\n')) {
        Some((sign, rest)) => (sign.chars().next().unwrap_or(','), rest),
        None if crate::kinds::end_of(name) == "tsv" => ('\t', text),
        None => (between(text), text),
    };
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut more = 0;
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut count = 0;
    let mut is_quoted = false;
    let mut letters = text.chars().peekable();
    let mut end_row = |row: &mut Vec<String>, rows: &mut Vec<Vec<String>>| {
        if row.iter().all(String::is_empty) && row.len() < 2 {
            row.clear();
        } else if rows.len() < MOST_ROWS {
            rows.push(std::mem::take(row));
        } else {
            row.clear();
            more += 1;
        }
    };
    loop {
        let letter = letters.next();
        match letter {
            Some('"') if is_quoted && letters.peek() == Some(&'"') => {
                letters.next();
                cell.push('"');
            }
            Some('"') if is_quoted || cell.is_empty() => is_quoted = !is_quoted,
            Some(letter) if is_quoted || (letter != sign && letter != '\n' && letter != '\r') => {
                count += 1;
                if count <= LONGEST {
                    cell.push(letter);
                }
            }
            Some('\r') if letters.peek() == Some(&'\n') => {}
            ended => {
                let one = std::mem::take(&mut cell);
                count = 0;
                if row.len() < MOST_COLUMNS {
                    row.push(one);
                }
                if ended != Some(sign) {
                    end_row(&mut row, &mut rows);
                }
                if ended.is_none() {
                    break;
                }
            }
        }
    }
    Table { sheets: Vec::new(), rows, more: (more > 0).then_some(more) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(name: &str, text: &str) -> Vec<Vec<String>> {
        of_text(name, text).rows
    }

    #[test]
    fn a_table_of_plain_text_is_read_whoever_has_written_it() {
        assert_eq!(rows("a.csv", "a,b\n1,2\n"), [["a", "b"], ["1", "2"]]);
        // In Russia the comma belongs to the numbers.
        assert_eq!(rows("a.csv", "Имя;Цена\r\nЁлка;1 200,50\r\n"), [["Имя", "Цена"], ["Ёлка", "1 200,50"]]);
        assert_eq!(rows("a.tsv", "a\tb,c\n"), [["a", "b,c"]]);
        assert_eq!(rows("a.csv", "sep=;\na;b,c\n"), [["a", "b,c"]]);
        // Quotes hold together what belongs together, a line with it.
        assert_eq!(
            rows("a.csv", "a,\"b, \"\"c\"\"\nd\",e\n\n1,2,3"),
            [vec!["a", "b, \"c\"\nd", "e"], vec!["1", "2", "3"]]
        );
        assert_eq!(rows("a.csv", "5\" screen,1\n"), [["5\" screen", "1"]]);
        assert_eq!(rows("a.csv", "one\ntwo"), [["one"], ["two"]]);
        assert_eq!(rows("a.csv", ""), Vec::<Vec<String>>::new());
        assert_eq!(rows("a.csv", "a,,\n,,\n"), [["a", "", ""], ["", "", ""]]);
    }

    #[test]
    fn of_a_table_without_end_the_beginning_is_given_and_the_rest_is_counted() {
        let table = of_text("a.csv", &"1,2\n".repeat(MOST_ROWS + 7));
        assert_eq!((table.rows.len(), table.more), (MOST_ROWS, Some(7)));
        let wide = of_text("a.csv", &",".repeat(100_000));
        assert_eq!(wide.rows[0].len(), MOST_COLUMNS);
        let long = of_text("a.csv", &"я".repeat(1_000_000));
        assert_eq!(long.rows[0][0].chars().count(), LONGEST);
    }
}
