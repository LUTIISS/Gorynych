//! Reads a command the way a shell does, as far as it takes to know which programs would run, with which words, and what
//! they would write to. Nothing is run here, and what only a running shell can know stays a `$`.

/// What happens, in the order in which it happens.
#[derive(Clone, Debug, PartialEq)]
pub enum Step {
    /// A shell of its own begins, as inside `(...)` and `$(...)`. A `cd` in it ends with it.
    Enter,
    Leave,
    Run(Command),
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Command {
    /// Without their quotes.
    pub words: Vec<String>,
    /// The files that `>` leads to.
    pub writes: Vec<String>,
    /// The texts it is given with `<<` and `<<<`.
    pub given: Vec<String>,
    /// The files that it is given with `<`.
    pub reads: Vec<String>,
    /// It gets what the one before it says: `a | b`.
    pub piped: bool,
}

/// Stands in a word for what a command inside it would say.
pub const UNKNOWN: &str = "$()";

/// Brackets in brackets. Nobody writes more of them, and every one costs a piece of the stack.
const DEEPEST: usize = 40;
/// What `{a,b}{c,d}` may grow into.
const MOST_WORDS: usize = 200;

/// `None` when a quote or a bracket is never closed: then it cannot be told what would run.
pub fn read(text: &str) -> Option<Vec<Step>> {
    let mut reader = Reader::new(text, 0);
    reader.commands(None)?;
    Some(reader.steps)
}

struct Reader<'a> {
    rest: &'a str,
    /// Where the next line really begins, when the text of a `<<EOF` in this line stands before it.
    next_line: Option<&'a str>,
    steps: Vec<Step>,
    depth: usize,
}

/// What the word after a sign is.
enum Next {
    Word,
    WrittenTo,
    ReadFrom,
    Given,
}

impl<'a> Reader<'a> {
    fn new(rest: &'a str, depth: usize) -> Self {
        Self { rest, next_line: None, steps: Vec::new(), depth }
    }

    fn peek(&self) -> Option<char> {
        self.rest.chars().next()
    }

    fn take(&mut self) -> Option<char> {
        let letter = self.peek()?;
        self.rest = &self.rest[letter.len_utf8()..];
        Some(letter)
    }

    fn take_if(&mut self, start: &str) -> bool {
        let after = self.rest.strip_prefix(start);
        self.rest = after.unwrap_or(self.rest);
        after.is_some()
    }

    fn deeper<T>(&mut self, read: impl FnOnce(&mut Self) -> Option<T>) -> Option<T> {
        self.depth += 1;
        let said = if self.depth > DEEPEST { None } else { read(self) };
        self.depth -= 1;
        said
    }

    /// Commands up to the bracket that ends them, or up to the end of everything.
    fn commands(&mut self, end: Option<char>) -> Option<()> {
        let (mut command, mut next) = (Command::default(), Next::Word);
        loop {
            let Some(letter) = self.peek() else {
                self.finish(&mut command);
                return end.is_none().then_some(());
            };
            if end == Some(letter) {
                self.take();
                self.finish(&mut command);
                return Some(());
            }
            match letter {
                '\n' => {
                    self.take();
                    self.rest = self.next_line.take().unwrap_or(self.rest);
                    self.finish(&mut command);
                }
                _ if letter.is_whitespace() => _ = self.take(),
                // The line goes on in the next one.
                '\\' if self.take_if("\\\n") => {}
                '#' => self.rest = self.rest.find('\n').map_or("", |at| &self.rest[at..]),
                '&' if self.take_if("&>>") || self.take_if("&>") => next = Next::WrittenTo,
                '|' if !self.rest.starts_with("||") => {
                    self.take();
                    self.take_if("&");
                    self.finish(&mut command);
                    command.piped = true;
                }
                // A bracket that nobody has opened belongs to a `case`.
                ';' | '&' | '|' | ')' => {
                    self.take();
                    if letter == '|' {
                        self.take();
                    }
                    self.finish(&mut command);
                    command.piped = false;
                }
                '(' => {
                    // `name() { ... }`: the name is no command with the words that follow.
                    self.finish(&mut command);
                    self.take();
                    if self.rest.starts_with('(') {
                        self.arithmetic()?;
                    } else {
                        self.inside(Some(')'))?;
                    }
                }
                '<' | '>' if !self.rest[1..].starts_with('(') => next = self.sign(&mut command)?,
                _ => {
                    let words = self.word(end)?;
                    // `2>`: the number belongs to the sign.
                    let is_number = |word: &String| word.chars().all(|letter| letter.is_ascii_digit());
                    if self.rest.starts_with(['<', '>']) && words.iter().all(is_number) {
                        continue;
                    }
                    match std::mem::replace(&mut next, Next::Word) {
                        Next::Word => command.words.extend(words),
                        Next::WrittenTo => command.writes.extend(words),
                        Next::Given => command.given.extend(words),
                        Next::ReadFrom => command.reads.extend(words),
                    }
                    if command.words == ["[["] {
                        self.comparison(&mut command)?;
                    }
                }
            }
        }
    }

    fn finish(&mut self, command: &mut Command) {
        // Between `|` and its command there may be a new line.
        let Command { words, writes, given, reads, .. } = &*command;
        if ![words, writes, given, reads].iter().all(|all| all.is_empty()) {
            self.steps.push(Step::Run(std::mem::take(command)));
        }
    }

    /// `>` and `<` in all their forms. Tells what the next word is.
    fn sign(&mut self, command: &mut Command) -> Option<Next> {
        if self.take_if("<<<") {
            return Some(Next::Given);
        }
        if self.take_if("<<") {
            command.given.push(self.text()?);
            return Some(Next::Word);
        }
        // `2>&1` and `>&-` write nowhere, and `>& file` does.
        if self.take_if(">&") || self.take_if("<&") {
            let after = self.rest.trim_start_matches(|letter: char| letter.is_ascii_digit() || letter == '-');
            let is_number = after.len() < self.rest.len();
            self.rest = after;
            return Some(if is_number { Next::Word } else { Next::WrittenTo });
        }
        if [">>", ">|", "<>", ">"].iter().any(|sign| self.take_if(sign)) {
            return Some(Next::WrittenTo);
        }
        self.take();
        Some(Next::ReadFrom)
    }

    /// The lines after this one, up to the word that stands after `<<`.
    fn text(&mut self) -> Option<String> {
        let has_tabs = self.take_if("-");
        self.rest = self.rest.trim_start_matches([' ', '\t']);
        let is_only_text = self.rest.starts_with(['\'', '"', '\\']);
        let end = self.word(None)?.pop()?;
        let mut lines = match self.next_line {
            Some(lines) => lines,
            None => &self.rest[self.rest.find('\n')? + 1..],
        };
        let mut text = Vec::new();
        self.next_line = Some("");
        while !lines.is_empty() {
            let (line, after) = lines.split_once('\n').unwrap_or((lines, ""));
            let mark = if has_tabs { line.trim_start_matches('\t') } else { line };
            // `EOF)` ends it as well: the shell of macOS looks for the bracket first.
            let more = mark.strip_prefix(end.as_str()).filter(|more| more.is_empty() || more.starts_with(')'));
            if let Some(more) = more {
                self.next_line = Some(if more.is_empty() { after } else { &lines[line.len() - more.len()..] });
                break;
            }
            text.push(line);
            lines = after;
        }
        let text = text.join("\n");
        if !is_only_text {
            // In such a text the shell still runs what stands in `$(...)`.
            let mut reader = Reader::new(&text, self.depth + 1);
            reader.quoted(None)?;
            self.steps.append(&mut reader.steps);
        }
        Some(text)
    }

    /// `[[ a > b ]]` only compares.
    fn comparison(&mut self, command: &mut Command) -> Option<()> {
        while !self.take_if("]]") {
            if self.peek()?.is_whitespace() || self.rest.starts_with([';', '&', '|', '(', ')', '<', '>']) {
                self.take();
            } else {
                command.words.extend(self.word(None)?);
            }
        }
        command.words.push("]]".into());
        Some(())
    }

    /// One word, or several when it has `{a,b}` in it.
    fn word(&mut self, end: Option<char>) -> Option<Vec<String>> {
        let mut word = String::new();
        while let Some(letter) = self.peek() {
            let is_command = matches!(letter, '<' | '>') && self.rest[1..].starts_with('(');
            let is_sign = matches!(letter, ';' | '&' | '|' | '(' | ')' | '<' | '>');
            if letter.is_whitespace() || is_sign && !is_command || end == Some(letter) {
                break;
            }
            self.take();
            match letter {
                '\\' => word.extend(self.take().filter(|letter| *letter != '\n')),
                '\'' => {
                    let (inside, after) = self.rest.split_once('\'')?;
                    word.push_str(inside);
                    self.rest = after;
                }
                '"' => word.push_str(&self.quoted(Some('"'))?),
                '$' if self.take_if("'") => word.push_str(&self.escaped()?),
                '$' if self.rest.starts_with('"') => {}
                '$' => self.dollar(&mut word)?,
                '`' => word.push_str(&self.backticks()?),
                '<' | '>' => {
                    self.take();
                    word.push_str(self.inside(Some(')'))?);
                }
                '{' => word.push(OPEN),
                ',' => word.push(COMMA),
                '}' => word.push(CLOSE),
                _ => word.push(letter),
            }
        }
        spread(word)
    }

    /// Between double quotes. Nothing ends the text of a `<<EOF`.
    fn quoted(&mut self, end: Option<char>) -> Option<String> {
        let mut said = String::new();
        loop {
            let Some(letter) = self.take() else { return end.is_none().then_some(said) };
            match letter {
                _ if end == Some(letter) => return Some(said),
                '\\' => match self.take() {
                    None | Some('\n') => {}
                    Some(letter) if "$`\"\\".contains(letter) => said.push(letter),
                    Some(letter) => said.extend(['\\', letter]),
                },
                '$' => self.dollar(&mut said)?,
                '`' => said.push_str(&self.backticks()?),
                _ => said.push(letter),
            }
        }
    }

    /// `$'...'`, where `\'` does not end it.
    fn escaped(&mut self) -> Option<String> {
        let mut said = String::new();
        loop {
            match self.take()? {
                '\'' => return Some(said),
                '\\' => said.push(match self.take()? {
                    'n' => '\n',
                    't' => '\t',
                    letter => letter,
                }),
                letter => said.push(letter),
            }
        }
    }

    /// What comes after a `$`.
    fn dollar(&mut self, word: &mut String) -> Option<()> {
        if self.rest.starts_with("((") {
            self.take();
            self.arithmetic()?;
            word.push_str(UNKNOWN);
        } else if self.take_if("(") {
            word.push_str(self.inside(Some(')'))?);
        } else if self.take_if("{") {
            word.push_str("${");
            self.deeper(|reader| {
                loop {
                    match reader.take()? {
                        '}' => return Some(()),
                        '$' => reader.dollar(word)?,
                        '`' => word.push_str(&reader.backticks()?),
                        letter => word.push(letter),
                    }
                }
            })?;
            word.push('}');
        } else {
            word.push('$');
        }
        Some(())
    }

    /// Reads up to the bracket as a shell of its own, and tells what stands for it in a word.
    fn inside(&mut self, end: Option<char>) -> Option<&'static str> {
        self.steps.push(Step::Enter);
        let from = self.steps.len();
        self.deeper(|reader| reader.commands(end))?;
        let words: Vec<&str> = match &self.steps[from..] {
            [Step::Run(command)] => command.words.iter().map(String::as_str).collect(),
            _ => Vec::new(),
        };
        let said = match words[..] {
            ["pwd"] => "$PWD",
            ["git", "rev-parse", "--show-toplevel"] => "$REPOSITORY",
            ["mktemp", ..] => "$TMPDIR/made",
            _ => UNKNOWN,
        };
        self.steps.push(Step::Leave);
        Some(said)
    }

    /// An older way to write `$(...)`. Inside, `` \` `` begins another one.
    fn backticks(&mut self) -> Option<String> {
        let mut inside = String::new();
        loop {
            match self.take()? {
                '`' => break,
                '\\' => match self.take()? {
                    letter if "$`\\".contains(letter) => inside.push(letter),
                    letter => inside.extend(['\\', letter]),
                },
                letter => inside.push(letter),
            }
        }
        let mut reader = Reader::new(&inside, self.depth);
        let said = reader.inside(None)?.to_owned();
        self.steps.append(&mut reader.steps);
        Some(said)
    }

    /// `((1 << 3))` is no command, but there may be one in it. The first of the two brackets has been taken.
    fn arithmetic(&mut self) -> Option<()> {
        self.take();
        self.deeper(|reader| {
            let mut open = 1;
            while open > 0 {
                match reader.take()? {
                    '$' => reader.dollar(&mut String::new())?,
                    '`' => _ = reader.backticks()?,
                    '(' => open += 1,
                    ')' => open -= 1,
                    _ => {}
                }
            }
            // `$((a); b)` looks like it and is something else.
            reader.take_if(")").then_some(())
        })
    }
}

// Signs outside of quotes, while a word is being read. No text has these letters.
const OPEN: char = '\u{e000}';
const COMMA: char = '\u{e001}';
const CLOSE: char = '\u{e002}';

/// `src/{a,b}` is two words. Without a comma the brackets are only letters, as in `{}`.
fn spread(word: String) -> Option<Vec<String>> {
    let mut words = vec![word];
    let mut ready = Vec::new();
    while let Some(word) = words.pop() {
        if words.len() + ready.len() > MOST_WORDS {
            return None;
        }
        // The first one that closes, and the last one that opens before it: no other pair stands between them.
        let pair = word.find(CLOSE).and_then(|close| Some((word[..close].rfind(OPEN)?, close)));
        let Some((open, close)) = pair else {
            let word = word.replace(OPEN, "{").replace(COMMA, ",").replace(CLOSE, "}");
            // From the inner pair outwards some words come twice.
            if !ready.contains(&word) {
                ready.push(word);
            }
            continue;
        };
        let (before, after) = (&word[..open], &word[close + CLOSE.len_utf8()..]);
        let inside = &word[open + OPEN.len_utf8()..close];
        if inside.contains(COMMA) {
            words.extend(inside.split(COMMA).rev().map(|one| format!("{before}{one}{after}")));
        } else {
            words.push(format!("{before}{{{inside}}}{after}"));
        }
    }
    Some(ready)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every command in brackets of its own: `[ls][rm -rf dist]`. A shell of its own stands in `(...)`.
    fn seen(text: &str) -> String {
        let Some(steps) = read(text) else { return "unclear".into() };
        let show = |step: &Step| match step {
            Step::Enter => "(".into(),
            Step::Leave => ")".into(),
            Step::Run(Command { words, writes, given, reads, piped }) => {
                let mut all: Vec<String> = piped.then(|| "|".into()).into_iter().chain(words.clone()).collect();
                all.extend(writes.iter().map(|to| format!("> {to}")));
                all.extend(given.iter().map(|text| format!("<< {text}")));
                all.extend(reads.iter().map(|from| format!("< {from}")));
                format!("[{}]", all.join(" "))
            }
        };
        steps.iter().map(show).collect()
    }

    fn check(all: &[(&str, &str)]) {
        for (text, expected) in all {
            assert_eq!(seen(text), *expected, "{text}");
        }
    }

    #[test]
    fn a_command_is_cut_where_the_shell_cuts_it() {
        check(&[
            ("ls -la && git push; pwd", "[ls -la][git push][pwd]"),
            ("a | b |& c || d & e", "[a][| b][| c][d][e]"),
            ("a &&b||c", "[a][b][c]"),
            ("a\nb\n\nc", "[a][b][c]"),
            ("a |\n  b", "[a][| b]"),
            ("(cd web && ls); pwd", "([cd web][ls])[pwd]"),
            ("{ a; b; } > out", "[{ a][b][} > out]"),
            ("if a; then b; fi", "[if a][then b][fi]"),
            ("case \"$1\" in x) a ;; esac", "[case $1 in x][a][esac]"),
            ("f() { a; }; f", "[f]()[{ a][}][f]"),
        ]);
    }

    #[test]
    fn quotes_comments_and_broken_lines_are_what_they_are_in_a_shell() {
        check(&[
            ("a \"b c\" 'd; e' f\\ g", "[a b c d; e f g]"),
            ("a && \\\n  git push", "[a][git push]"),
            ("X=1 \\\ngit push", "[X=1 git push]"),
            ("# Let's go\ngit push", "[git push]"),
            ("a # it's b\nc", "[a][c]"),
            ("a#b", "[a#b]"),
            ("git commit -m $'don\\'t' && git push", "[git commit -m don't][git push]"),
            ("a \"say \\\"hi\\\"; b\" && c", "[a say \"hi\"; b][c]"),
            ("a ''", "[a ]"),
            ("a '", "unclear"),
            ("a \"b", "unclear"),
            ("a $(b", "unclear"),
        ]);
    }

    #[test]
    fn a_command_inside_a_command_runs_first_and_leaves_the_outer_one_whole() {
        check(&[
            ("a $(b c) d", "([b c])[a $() d]"),
            ("a \"x$(b)y\" d", "([b])[a x$()y d]"),
            ("a `b \\`c\\`` d", "(([c])[b $()])[a $() d]"),
            ("a `case x in y) b;; esac`", "([case x in y][b][esac])[a $()]"),
            ("a <(b) d", "([b])[a $() d]"),
            ("a ${X:-$(b)} d", "([b])[a ${X:-$()} d]"),
            (
                "git -C \"$(git rev-parse --show-toplevel)\" x",
                "([git rev-parse --show-toplevel])[git -C $REPOSITORY x]",
            ),
            ("rm -rf $(pwd)/dist", "([pwd])[rm -rf $PWD/dist]"),
            ("echo $((1 << 3)) && a", "[echo $()][a]"),
            ("echo $((1 + $(b)))", "([b])[echo $()]"),
            ("((x > 3)) && a", "[a]"),
            ("a $((b); c)", "unclear"),
        ]);
        for deep in ["$(", "$((", "${", "(", "\"$("] {
            assert_eq!(seen(&deep.repeat(100_000)), "unclear", "{deep}");
        }
    }

    #[test]
    fn what_is_written_to_is_told_apart_from_the_words() {
        check(&[
            ("a > b", "[a > b]"),
            ("a b 2>/dev/null", "[a b > /dev/null]"),
            ("a 2>&1 | b", "[a][| b]"),
            ("a >&2; b", "[a][b]"),
            ("a &> b", "[a > b]"),
            ("a >| b >> c", "[a > b > c]"),
            ("a < b c", "[a c < b]"),
            ("a $(<b)", "([< b])[a $()]"),
            ("a 2 > b", "[a 2 > b]"),
            ("> a", "[> a]"),
            ("[[ $a > $b || (-f x) ]] && c", "[[[ $a $b -f x ]]][c]"),
        ]);
    }

    #[test]
    fn a_text_in_a_command_is_only_a_text() {
        check(&[
            ("cat > a <<'EOF'\nit's $(b)\nEOF\nc", "[cat > a << it's $(b)][c]"),
            ("cat <<EOF\nx $(b)\nEOF\nc", "([b])[cat << x $(b)][c]"),
            ("cat <<'EOF' | bash\ngit push\nEOF", "[cat << git push][| bash]"),
            ("a -m \"$(cat <<'EOF'\ndon't\nEOF\n)\" && b", "([cat << don't])[a -m $()][b]"),
            ("a -m \"$(cat <<'EOF'\nx\nEOF)\" && b", "([cat << x])[a -m $()][b]"),
            ("cat <<-EOF\n\tx\n\tEOF\nb", "[cat << \tx][b]"),
            ("a <<A <<B\n1\nA\n2\nB\nc", "[a << 1 << 2][c]"),
            ("bash <<< 'git push'", "[bash << git push]"),
            ("a -m \"what <<EOF means\"\nb", "[a -m what <<EOF means][b]"),
        ]);
    }

    #[test]
    fn brackets_with_a_comma_are_several_words() {
        check(&[
            ("rm {a,../b}", "[rm a ../b]"),
            ("mkdir -p src/{a,b/{c,d}}/x", "[mkdir -p src/a/x src/b/c/x src/b/d/x]"),
            ("find . -exec a {} +", "[find . -exec a {} +]"),
            ("a '{b,c}' {d}", "[a {b,c} {d}]"),
        ]);
        assert_eq!(seen(&format!("a {}", "{b,c}".repeat(20))), "unclear");
    }
}
