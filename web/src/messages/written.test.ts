import { describe, expect, it } from "vitest";
import { bare, formatted } from "./written";

const ANSWER = `## Что вышло

Починил **корзину** в \`cart.ts\`, это *одна* проверка.
Подробнее в [задаче](https://example.com/12?a=1&b=2), файл [там же](/Users/me/cart.ts).

1. Сначала читаем
   - из памяти
   - потом с диска
2. Потом пишем

- [x] тест
- [ ] выпуск

| Где | Стало |
| --- | --- |
| \`Safari\` | на месте |

\`\`\`ts
if (a < b) {

  write("&");
}
\`\`\`

> И ещё: <img src=x onerror=alert(1)>

![схема](https://example.com/spy.png)`;

describe("only the words of an answer", () => {
  it("have none of the marks, and lists and tables can still be read", () => {
    expect(bare(ANSWER)).toBe(`Что вышло

Починил корзину в cart.ts, это одна проверка. Подробнее в задаче (https://example.com/12?a=1&b=2), файл там же.

1. Сначала читаем
   • из памяти
   • потом с диска
2. Потом пишем

☑ тест
☐ выпуск

Где\tСтало
Safari\tна месте

if (a < b) {

  write("&");
}

И ещё: <img src=x onerror=alert(1)>

схема (https://example.com/spy.png)`);
  });

  it("keep the lines that were broken on purpose, and the numbers of a list that goes on", () => {
    expect(bare("раз  \nдва\nтри\n\n3. третье\n4. четвёртое")).toBe("раз\nдва три\n\n3. третье\n4. четвёртое");
  });

  it("say an address once", () => {
    expect(bare("<https://example.com/a> и me@example.com, www.example.com")).toBe(
      "https://example.com/a и me@example.com, www.example.com",
    );
  });

  it("of a list with room between its lines are the same as without it", () => {
    expect(bare("- раз\n\n- два\n\n  и ещё")).toBe("• раз\n• два\n  и ещё");
  });
});

describe("an answer for a document or a letter", () => {
  const html = formatted(ANSWER);

  it("has its headings, letters in bold, lists, tables and code", () => {
    expect(html).toContain("<h2>Что вышло</h2>");
    expect(html).toContain("<strong>корзину</strong> в <code>cart.ts</code>, это <em>одна</em>");
    expect(html).toMatch(/<ol>\s*<li>Сначала читаем\s*<ul>/);
    expect(html).toMatch(/<table border="1" style="border-collapse: collapse">\s*<thead>\s*<tr>\s*<th>Где<\/th>/);
    expect(html).toContain("<pre><code>if (a &#60; b) {\n\n  write(&#34;&#38;&#34;);\n}</code></pre>");
    expect(formatted("3. раз")).toContain('<ol start="3">');
  });

  it("leads into the web and to nowhere on this Mac", () => {
    expect(html).toContain('<a href="https://example.com/12?a=1&#38;b=2">задаче</a>');
    expect(html).toContain("файл там же");
    expect(html).not.toContain("/Users/me");
  });

  it("never becomes a page: what looks like HTML stays text, and no picture is asked for", () => {
    expect(html).toContain("&#60;img src=x onerror=alert(1)&#62;");
    expect(html).not.toContain("<img");
    expect(html).toContain('<a href="https://example.com/spy.png">схема</a>');
    expect(formatted("[x](javascript:alert(1))")).toBe("<p>x</p>");
  });
});
