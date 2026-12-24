import type { Provider } from "../../src/api/types.ts";
import type { Books, Files } from "./books.ts";
import type { MockCore } from "./core.ts";
import { earlier } from "./world.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const head = (name: string, description: string, more = "") => `---\nname: ${name}\ndescription: ${description}\n${more}---\n\n`;

const copyText = `# Тексты интерфейса

Пиши так, чтобы человек понял с первого раза и не вернулся перечитывать.

## Когда браться

- просят текст кнопки, ошибки или пустого экрана;
- в макете стоит рыба;
- экран говорит на языке программы, а не человека.

## Как писать

1. Начни с того, что человек получит.
2. Одна мысль в одной фразе.
3. Кнопка называет действие: «Сохранить», а не «ОК».

| Было | Стало |
| --- | --- |
| Произошла ошибка | Не сохранилось: нет сети. Попробуй ещё раз |
| Вы уверены? | Удалить чат? Он полежит в корзине 30 дней |

## Чего не делать

Не пиши «пожалуйста» на каждой кнопке, не ставь восклицательных знаков, не обещай того, чего экран не делает.

\`\`\`sh
pnpm test copy
\`\`\`
`;

const both = (books: Books, name: string, files: Files, ago: number, projectId?: string) =>
  books.add(
    {
      id: `yours:${name}`,
      folder: name,
      projectId,
      spots: [
        { path: `/Users/me/.claude/skills/${name}`, programs: ["claude"], files: { ...files } },
        { path: `/Users/me/.agents/skills/${name}`, programs: ["codex", "antigravity"], files: { ...files } },
      ],
    },
    earlier(ago),
  );

const longWords =
  "Написать или проверить тексты интерфейса: кнопки, ошибки, пустые состояния, подсказки и письма. Бери, когда просят «напиши текст для кнопки», «проверь, как это звучит», «что сказать, если нет сети», а также когда в макете стоит рыба или экран говорит на языке программы. Сначала смотрит, как здесь пишут уже, и держится этого. Проверяет, что помещается на телефоне, что читают вслух и что поймёт тот, кто видит экран впервые. Не берёт рекламу, письма клиентам и документы: для них есть другие.";

/** The usual shelf of a person: most skills lie twice and are the same, one has gone apart, one was deleted. */
export function fromLibrary(core: MockCore) {
  const { books } = core;
  const copy = head("ux-copy", longWords, "license: MIT\nallowed-tools: Read, Grep\n") + copyText;
  both(books, "ux-copy", { "SKILL.md": copy, "references/voice.md": "# Голос\n\nНа ты, без канцелярита.\n", "logo.png": "\0png" }, 21 * DAY);
  const second = copy.replace("Одна мысль в одной фразе.", "Одна мысль в одной фразе, не длиннее двух строк.");
  books.write("yours:ux-copy", { "SKILL.md": second }, { at: earlier(9 * DAY), by: "you", note: "Про длину фразы" });
  const third = second
    .replace("не ставь восклицательных знаков,", "не ставь восклицательных знаков и многоточий,")
    .replace("- в макете стоит рыба;\n", "- в макете стоит рыба;\n- текст не помещается;\n");
  books.write("yours:ux-copy", { "SKILL.md": third, "references/voice.md": "# Голос\n\nНа ты, просто.\n" }, { at: earlier(2 * DAY) });
  books.write("yours:ux-copy", { "SKILL.md": third.replace("## Чего не делать", "## Чего избегать") }, { at: earlier(3 * HOUR), by: "you" });

  const walk = head("walk", "Пройти по всем экранам и сделать снимки в обеих темах") + "# Обход\n\nОткрой каждый экран, посмотри на телефоне и на компьютере.\n";
  books.add(
    {
      id: "gorynych:walk",
      folder: "walk",
      projectId: "gorynych",
      spots: [{ path: "/Users/me/Projects/gorynych/.claude/skills/walk", programs: ["claude"], files: { "SKILL.md": walk } }],
    },
    earlier(5 * DAY),
  );

  const critique = head("design-critique", "Разбор макета: иерархия, единообразие, удобство") + "# Разбор\n\nСначала скажи, что работает.\n\nПотом назови три главных места, где человек запнётся.\n";
  both(books, "design-critique", { "SKILL.md": critique, "scripts/shots.sh": "#!/bin/sh\n" }, 12 * DAY);
  books.write(
    "yours:design-critique",
    { "SKILL.md": critique.replace("три главных места", "пять мест"), "scripts/shots.sh": "#!/bin/sh\necho снимки\n" },
    { at: earlier(DAY), place: "/Users/me/.agents/skills/design-critique" },
  );

  const plain = [
    ["release", "Собрать выпуск: номер, список изменений, проверка установки"],
    ["meeting-notes", "Конспект созвона: решения, задачи, кто и к какому дню"],
    ["tidy", "Прибраться в коде рядом с изменением и ничего не сломать"],
    ["estimate", "Оценить задачу в часах и сказать, что в неё не входит"],
    ["plain-russian", "Переписать текст просто, без канцелярита"],
    ["screens", "Expert guidance for responsive screens, from a phone to a wide desktop"],
  ] as const;
  plain.forEach(([name, words], place) =>
    both(books, name, { "SKILL.md": `${head(name, words)}# ${name}\n\n${words}.\n` }, (30 + place * 3) * DAY),
  );
  books.add(
    {
      id: "yours:goal.md",
      folder: "goal.md",
      command: true,
      spots: [
        {
          path: "/Users/me/.claude/commands/goal.md",
          programs: ["claude"],
          files: { "SKILL.md": "Закрой ровно одну следующую итерацию плана из файла $ARGUMENTS и обнови его.\n" },
        },
      ],
    },
    earlier(40 * DAY),
  );
  const gone = both(books, "old-board", { "SKILL.md": `${head("old-board", "Вести старую доску задач")}# Доска\n` }, 60 * DAY);
  gone.gone = gone.spots;
  gone.spots = [];
}

/** So many more, as somebody has who installs everything. */
export function manyBooks(books: Books, count: number) {
  for (let place = 1; place <= count; place += 1) {
    const programs: Provider[] = place % 3 === 0 ? ["claude"] : ["claude", "codex"];
    const words = `Приём номер ${place} из большого набора, с описанием на целую строку и ещё немного, чтобы было что обрезать`;
    books.add(
      {
        id: `yours:kit-${place}`,
        folder: `kit-${place}`,
        spots: [{ path: `/Users/me/.claude/skills/kit-${place}`, programs, files: { "SKILL.md": `${head(`kit-${place}`, words)}# Приём ${place}\n` } }],
      },
      earlier((70 + place) * DAY),
    );
  }
}
