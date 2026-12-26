import { describe, expect, it } from "vitest";
import { compare, contract, Core, Page } from "../../scripts/contract.ts";

describe("Rust and the page", () => {
  it("write the same shapes down", () => {
    const [page, core] = contract();
    expect(compare(page, core)).toEqual([]);
    expect(page.types.size, "and most of them are looked at").toBeGreaterThan(150);
  });
});

describe("whoever lays them side by side", () => {
  const told = "#[derive(Serialize)]\n";
  const camel = '#[serde(rename_all = "camelCase")]\n';
  const maybe = '#[serde(skip_serializing_if = "Option::is_none")]\n';
  const say = (page: string, rust: string) => compare(new Page(page), new Core([["crates/core/src/model.rs", rust]]));

  it("lets everything pass that is the same", () => {
    const page = `
/** With words above it. */
export interface Copy extends Omit<Named, "id"> {
  isLast: boolean;
  /** And in it. */
  by?: readonly string[];
  how: "made" | "back" | null;
  sizes: [width: number, height: number][];
  said: Said;
}
export interface Named { id: string; name: string }
export type Said = { kind: "words"; text: string; many?: number } | { kind: "nothing" };
export type Wish = "close" | { chat: string };
export type Names = Record<string, Named>;
`;
    const rust = `
${told}${camel}pub struct Copy {
    pub is_last: bool,
    ${maybe}    pub by: Option<Vec<String>>,
    pub how: Option<How>,
    pub sizes: Vec<(f64, f64)>,
    #[serde(flatten)]
    pub name: OnlyName,
    pub said: Box<Said>,
}
${told}pub struct OnlyName { name: String }
#[derive(Clone, Serialize, Deserialize)]
pub struct Named { pub id: String, pub name: String }
${told}#[serde(rename_all = "snake_case")]
pub enum How { Made, Back }
${told}#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Said {
    // Not for everybody.
    Words { text: String, ${maybe} many: Option<u64> },
    Nothing,
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Wish { Close, Chat(String) }
${told}pub struct Names(HashMap<String, Named>);
`;
    expect(say(page, rust)).toEqual([]);
  });

  it.each<[what: string, page: string, rust: string, says: string[]]>([
    [
      "a name in another case",
      "export interface A { asksAgain?: boolean }",
      `${told}struct A { ${maybe} asks_again: Option<bool> }`,
      ["A.asks_again: Rust says it, and the page has never heard of it", "A.asksAgain: the page waits for it, and nobody in Rust says it"],
    ],
    ["one that may be missing", "export interface A { at: string }", `${told}struct A { ${maybe} at: Option<String> }`, ["A.at: may be missing in Rust only"]],
    ["another thing", "export interface A { at: string }", `${told}struct A { at: i64 }`, ["A.at: string on the page and number in Rust"]],
    ["one instead of many", "export interface A { by: string[] }", `${told}struct A { by: String }`, ["A.by: string[] on the page and string in Rust"]],
    ["nothing at all", "export interface A { at: string }", `${told}struct A { at: Option<String> }`, ["A.at: only Rust knows null"]],
    [
      "a word that one of them does not know",
      'export type A = "one" | "two"',
      `${told}#[serde(rename_all = "lowercase")]\nenum A { One, Three }`,
      ['A: only Rust knows "three"', 'A: only the page knows "two"'],
    ],
    [
      "one kind more",
      'export type A = { kind: "one"; at: string } | { kind: "two" }',
      `${told}#[serde(tag = "kind", rename_all = "lowercase")]\nenum A { One { by: String }, Two, Three }`,
      ["A(one).by: Rust says it, and the page has never heard of it", "A(one).at: the page waits for it, and nobody in Rust says it", "A(three): only Rust knows it"],
    ],
    [
      "a wish that nobody hears",
      "export interface A { path?: string; line: number }",
      "#[derive(Deserialize)]\nstruct A { path: String, #[serde(default)] word: String }",
      ["A.path: may be missing on the page only", "A.line: the page says it, and nobody in Rust listens"],
    ],
    ["a shape that Rust does not have", "export interface A { at: string }", "struct A { at: String }", ["A: serde knows no A"]],
  ])("sees %s", (_, page, rust, says) => expect(say(page, rust)).toEqual(says));

  it("says when it cannot read something, and does not guess", () => {
    expect(() => say("export type A = string", `${told}#[serde(from = "String")]\nstruct A(String);`)).toThrow("serde(from)");
    expect(say("export type A = Promise<string>", `${told}struct A(String);`)).toEqual(["A: nobody has taught this to read Promise<…>"]);
  });
});
