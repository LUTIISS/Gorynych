import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { describe, expect, it } from "vitest";
import { githubWords } from "./github-words";

const repository = "https://github.com/studio/site";
const seen = (source: string) =>
  renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, [githubWords, { repository }]] }, source),
  )
    // React tells the browser about a picture beforehand.
    .replace(/\n|<link [^>]*>/g, "");
const task = (n: number) => `<a href="${repository}/issues/${n}">#${n}</a>`;

describe("what people write on GitHub", () => {
  it("leaves out the hints of a template, which nobody sees there either", () => {
    expect(seen("<!--\nThank you!\nFixes #NUMBER\n-->\n\nСделано")).toBe("<p>Сделано</p>");
    expect(seen("До <!-- не для всех --> и после")).toBe("<p>До  и после</p>");
    expect(seen("<!-- never closed\n\nСделано"), "GitHub takes the rest for a comment as well").toBe("");
  });

  it("shows a pasted picture, however it was written", () => {
    const src = "https://github.com/user-attachments/assets/a-1";
    expect(seen(`![Экран](${src})`)).toBe(`<p><img src="${src}" alt="Экран"/></p>`);
    expect(seen(`<img width="1200" height="80" alt="Экран &amp; меню" src="${src}" />`)).toBe(`<p><img src="${src}" alt="Экран &amp; меню"/></p>`);
    expect(seen(`Вот: <img src='${src}'> и всё`)).toBe(`<p>Вот: <img src="${src}" alt=""/> и всё</p>`);
    expect(seen(`<table><tr><td>Было</td><td><img src=${src}></td></tr></table>`)).toBe(`<p>Было<img src="${src}" alt=""/></p>`);
    expect(seen(`[<img src="${src}" alt="Экран">](https://example.com/#12)`)).toBe(
      `<p><a href="https://example.com/#12"><img src="${src}" alt="Экран"/></a></p>`,
    );
  });

  it("keeps the words of everything else, and nothing of it becomes a part of the page", () => {
    expect(seen("<details>\n<summary>Лог</summary>\n\nВсё **упало**\n\n</details>")).toBe("<p>Лог<br/></p><p>Всё <strong>упало</strong></p>");
    expect(seen("Нажми <kbd>Esc</kbd><br>и жди")).toBe("<p>Нажми Esc<br/>и жди</p>");
    for (const bad of ["<script>alert(1)</script>", "<svg onload=alert(1)>", "<a href='javascript:alert(1)'>сюда</a>", "<iframe src=//x>"]) {
      expect(seen(`Раз ${bad} два`), bad).not.toMatch(/<(script|svg|iframe)|javascript:|onload/);
    }
  });

  it("knows a number for a task, but not in code, in a link or in a word", () => {
    expect(seen("Закрывает #18, см. (#24)")).toBe(`<p>Закрывает ${task(18)}, см. (${task(24)})</p>`);
    expect(seen("## #7\n\n- **#8** и #9")).toBe(`<h2>${task(7)}</h2><ul><li><strong>${task(8)}</strong> и ${task(9)}</li></ul>`);
    expect(seen("`#18` [#19](https://example.com) #fff #12abc v#3")).toBe(
      '<p><code>#18</code> <a href="https://example.com">#19</a> #fff #12abc v#3</p>',
    );
    expect(seen("```\n#18\n```")).toBe("<pre><code>#18</code></pre>");
  });

  it("is quick with a text that was written to be slow", () => {
    const since = performance.now();
    for (const bad of ["<a", '<a "', "<!--", "&amp", "#1", "<a '\"", '<img src="']) seen(bad.repeat(20_000));
    expect(performance.now() - since).toBeLessThan(5000);
  });
});
