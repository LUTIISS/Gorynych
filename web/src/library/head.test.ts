import { describe, expect, it } from "vitest";
import { partsOf, withBody, withHead, withValue } from "./head";

const usual = `---
name: ux-copy
description: Тексты интерфейса
license: MIT
metadata:
  version: 3
  tags: [a, b]
---

# Тексты

Пиши коротко.
`;

describe("the head of a skill", () => {
  it("is read apart from the words for the agent", () => {
    expect(partsOf(usual)).toEqual({
      name: "ux-copy",
      description: "Тексты интерфейса",
      head: "name: ux-copy\ndescription: Тексты интерфейса\nlicense: MIT\nmetadata:\n  version: 3\n  tags: [a, b]",
      others: ["license", "metadata"],
      body: "# Тексты\n\nПиши коротко.\n",
    });
  });

  it("is read as people write it: in quotes, in the lines below, with a colon inside", () => {
    const said = (lines: string) => partsOf(`---\n${lines}\nname: a\n---\n`).description;
    expect(said('description: "Он сказал: \\"да\\""')).toBe('Он сказал: "да"');
    expect(said("description: 'it''s: fine'")).toBe("it's: fine");
    expect(said("description: >\n  Танцевать\n  красиво\n\n  И петь")).toBe("Танцевать красиво\n\nИ петь");
    expect(said("description: |-\n  Раз\n    глубже\n  Два\n")).toBe("Раз\n  глубже\nДва");
    expect(said("description: Начало на строке\n  и дальше ниже")).toBe("Начало на строке и дальше ниже");
    expect(said("description: Use when: the user asks # not a comment")).toBe("Use when: the user asks # not a comment");
    expect(said("description:")).toBe("");
  });

  it("does not take a deeper key for its own", () => {
    expect(partsOf("---\nmetadata:\n  name: no\n  description: no\n---\nтекст").name).toBeUndefined();
  });

  it("may be missing, and then all of it is words for the agent", () => {
    for (const text of ["Подними работу\n", "# Заголовок\n---\nname: no\n---\n", "---\nname: нет конца\n", ""]) {
      expect(partsOf(text)).toEqual({ others: [], body: text });
    }
  });
});

describe("a part that is changed", () => {
  it("moves nothing else, not even an empty line", () => {
    expect(withValue(usual, "description", "Кнопки и ошибки")).toBe(usual.replace("Тексты интерфейса", "Кнопки и ошибки"));
    expect(withValue(usual, "name", "copy")).toBe(usual.replace("name: ux-copy", "name: copy"));
    expect(withBody(usual, "Другое")).toBe(`${usual.slice(0, usual.indexOf("# Тексты"))}Другое`);
    expect(withHead(usual, "name: b")).toBe("---\nname: b\n---\n\n# Тексты\n\nПиши коротко.\n");
  });

  it("is the same text again when it says the same", () => {
    const texts = [usual, "Без шапки\n", "﻿---\nname: a\n---", "---\nname: a\n---\n", "---\n---\n\n\nтекст"];
    for (const text of texts) {
      const { name, description, head, body } = partsOf(text);
      expect(withBody(text, body)).toBe(text);
      if (head !== undefined) expect(withHead(text, head)).toBe(text);
      expect(withValue(text, "name", name ?? "")).toBe(text);
      expect(withValue(text, "description", description ?? "")).toBe(text);
    }
  });

  it("leaves no trace when the words are taken back, however they were written", () => {
    const texts = [
      usual,
      "---\nname: a\ndescription: Когда просят: тексты\n---\n\nтекст",
      "---\ndescription: >\n  Раз\n\n  Два\nname: 'a'\n---\nтекст",
      "---\nname: a\n---\nтекст",
      "Без шапки\n",
      "\n\n# Без шапки, и с пустыми строками",
    ];
    for (const text of texts) {
      for (const key of ["name", "description"] as const) {
        const typed = withValue(text, key, "Другое: совсем", text);
        expect(partsOf(typed)[key]).toBe("Другое: совсем");
        expect(withValue(typed, key, partsOf(text)[key] ?? "", text), text).toBe(text);
      }
    }
    // What was changed beside it stays.
    const both = withValue(withValue(usual, "name", "b", usual), "description", "Когда: всегда", usual);
    expect(withValue(both, "name", "ux-copy", usual)).toBe(usual.replace("Тексты интерфейса", '"Когда: всегда"'));
  });

  it("is written so that every program reads the same, whatever is in it", () => {
    for (const value of [
      "Просто слова",
      "Когда: просят тексты # и ещё",
      'Кавычки "внутри" и \\ косая',
      "'в кавычках'",
      "- похоже на список",
      "Две\n\nстроки: и ещё",
      "true",
      "12",
      "",
      "с пробелом в конце ",
      "[a, b]",
    ]) {
      const text = withValue(usual, "description", value);
      expect(partsOf(text).description, value).toBe(value.replace(/\s+$/, value.includes("\n") ? "" : "$&"));
      expect(partsOf(text).others, value).toEqual(["license", "metadata"]);
      expect(partsOf(text).body, value).toBe(partsOf(usual).body);
    }
    // As a person would write it, when nothing speaks against it.
    expect(withValue(usual, "description", "Просто слова, без хитростей")).toContain("\ndescription: Просто слова, без хитростей\n");
  });

  it("takes the place of all the lines it had before", () => {
    const text = "---\ndescription: >\n  Раз\n\n  Два\nname: a\n---\nтекст";
    expect(withValue(text, "description", "Три")).toBe("---\ndescription: Три\nname: a\n---\nтекст");
  });

  it("gets a line of its own when nothing was said about it, and a head when there was none", () => {
    expect(withValue("---\nname: a\nlicense: MIT\n---\nтекст", "description", "Новое")).toBe(
      "---\nname: a\ndescription: Новое\nlicense: MIT\n---\nтекст",
    );
    expect(withValue("Подними работу\n", "description", "Новое")).toBe("---\ndescription: Новое\n---\n\nПодними работу\n");
  });
});
