import { describe, expect, it } from "vitest";
import { fitted, namesToHear, withWords } from "./words";

/** The bar is where the cursor stands. */
const put = (text: string, words: string) => {
  const [before = "", after = ""] = text.split("|");
  return before + fitted(before, words, after) + after;
};

describe("spoken words in a text", () => {
  it("get a space where one is needed, and only there", () => {
    expect(put("|", " Привет. ")).toBe("Привет.");
    expect(put("Привет.|", "Как дела?")).toBe("Привет. Как дела?");
    expect(put("Привет. |", "Как дела?")).toBe("Привет. Как дела?");
    expect(put("Список:\n|", "Раз")).toBe("Список:\nРаз");
    expect(put("|и дальше", "Начало")).toBe("Начало и дальше");
    expect(put("Скажи |, и всё", "спасибо")).toBe("Скажи спасибо, и всё");
    expect(put("Скажи|, и всё", "спасибо")).toBe("Скажи спасибо, и всё");
    expect(put("Кнопка «|»", "Готово")).toBe("Кнопка «Готово»");
    expect(put("см. (|)", "ниже")).toBe("см. (ниже)");
    expect(put("раз|два", "и")).toBe("раз и два");
  });

  it("go to the end of a text that nobody looks at", () => {
    expect(withWords("", "Раз.")).toBe("Раз.");
    expect(withWords("Раз.", "Два.")).toBe("Раз. Два.");
  });
});

describe("names that are likely to be said", () => {
  it("are those written down and those of the chat, each once", () => {
    expect(namesToHear("Студия карт, Kartograf\n\n  Марина   Б. ;", ["Claude", "kartograf", "site"])).toBe(
      "Студия карт, Kartograf, Марина Б., Claude, site",
    );
    expect(namesToHear("", [])).toBe("");
  });

  it("are never cut in the middle when there are too many", () => {
    const line = namesToHear(Array.from({ length: 200 }, (_, at) => `имя${at}`).join("\n"), []);
    expect(line.length).toBeLessThanOrEqual(600);
    expect(line).toMatch(/, имя\d+$/);
    expect(line.split(", ").every((name, at) => name === `имя${at}`)).toBe(true);
  });
});
