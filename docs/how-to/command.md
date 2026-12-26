# A command that is asked about for nothing, or goes through and should not

In the mode “Decides on its own” the core says yes for the person (`crates/core/src/risk.rs`). It asks before what cannot be undone or
leaves the Mac. It is a list of what people regret, and no protection from an agent that wants to do harm and hides it: that is the sandbox
of its program.

What is refused in the mode “Never asks”, and for how long “Just this once” holds, is another matter: `crates/core/src/bounds.rs` (`beyond`,
`let_through`, `allow_once`, `has_answered`) and `crates/core/tests/bounds.rs`.

## Places

1. **The command first, as it was really written** but without names, addresses and folders of anybody, into a list in
   `crates/core/tests/commands`. They are divided by a line `===`.
   - `everyday.txt`: must go on without a question.
   - `asked.txt`: must be asked about.
   - `acts.txt`: the first line says what it does in the names of `Act`, `-` for nothing, then the command. This is what the boundaries of
     the person are compared with.
2. **See the test fail**: `cargo test -p gorynych-core risk::`.
3. **Correct what is read or what is decided**, whichever was wrong:
   - `shell.rs` only reads: which programs would run, with which words, what is written to. Quotes, heredocs, `$(…)`, loops, `xargs`. It
     decides nothing.
   - `risk.rs` decides (`is_risky`): by program and words, and by where it happens. The working copies of the repository are the project,
     `/tmp` and new files in the home folder are fine.
   - `risk/acts.rs` names what it does: commit, push, merge, publish, keys. Whatever it names is asked about by itself, but for a commit, a
     package, a page and a key that stays here (`is_a_reason`), so a program that is new there is written down once.
   - `risk/out.rs` is the list of programs by their names: what is never harmless, like `ssh` and `sudo`, and what publishes or empties something by
     its words, like `shopify theme push`. One more is one line there.
     A word that ends in `:deploy`, `.publish` or `:drop` is known without a line.
4. **Both lists again.** A rule that is wider than its reason makes an everyday command wait for somebody at night.

## What to keep in mind

- What cannot be read is asked about, and is `unclear` for the boundaries. Never the other way round.
- What a program asks by itself comes as a `Need` from its protocol file. A new tool that is not known there is `Need::Other` and is asked
  about.
- Keys and logins are `SECRETS` in `risk.rs`. Another program that keeps one somewhere belongs there.
- Files that give orders are in `crates/core/src/orders.rs`: hooks, servers, what an agent may do without a question. Whoever changes one is
  asked about, however it is written, or an agent could allow itself the rest.
- Whoever has allowed a tool of a connected server for good has said so for its name only (`Need::lasting`).
- Measured on what agents have really run, three to four commands of a hundred were asked about, nearly all of them a push, a pull request
  or something published. If your change moves that, say so.

## An example

`git show ':/risk: texts in a command'`: a heredoc is a text unless a shell gets it.
