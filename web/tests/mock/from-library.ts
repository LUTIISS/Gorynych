import type { Provider } from "../../src/api/types.ts";
import type { Books, Files } from "./books.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { earlier } from "./world.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const head = (name: string, description: string, more = "") => `---\nname: ${name}\ndescription: ${description}\n${more}---\n\n`;

const copyText = () =>
  word(
    `# Тексты интерфейса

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
`,
    `# Interface texts

Write so that people understand it the first time and do not have to read it again.

## When to use it

- somebody asks for the text of a button, an error or an empty screen;
- the mockup still has filler text;
- the screen speaks the program’s language, not the person’s.

## How to write

1. Begin with what the person gets.
2. One thought in one sentence.
3. A button names what it does: “Save” and not “OK”.

| Before | After |
| --- | --- |
| An error occurred | Not saved: no connection. Try again |
| Are you sure? | Delete the chat? It stays in the trash for 30 days |

## What not to do

Do not write “please” on every button, do not use exclamation marks, do not promise what the screen does not do.

\`\`\`sh
pnpm test copy
\`\`\`
`,
  );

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

const longWords = () =>
  word(
    "Написать или проверить тексты интерфейса: кнопки, ошибки, пустые состояния, подсказки и письма. Бери, когда просят «напиши текст для кнопки», «проверь, как это звучит», «что сказать, если нет сети», а также когда в макете стоит рыба или экран говорит на языке программы. Сначала смотрит, как здесь пишут уже, и держится этого. Проверяет, что помещается на телефоне, что читают вслух и что поймёт тот, кто видит экран впервые. Не берёт рекламу, письма клиентам и документы: для них есть другие.",
    "Write or check interface text: buttons, errors, empty states, hints and emails. Use it when somebody asks “write the text for a button”, “check how this sounds”, “what do we say without a connection”, and also when a mockup has filler text or a screen speaks the language of the program. First it looks at how texts are written here already, and keeps to that. It checks what fits on a phone, what is read aloud and what somebody understands who sees the screen for the first time. It does not do advertising, letters to customers and documents: there are others for that.",
  );

/** The usual shelf of a person: most skills lie twice and are the same, one has gone apart, one was deleted. */
export function fromLibrary(core: MockCore) {
  const { books } = core;
  const copy = head("ux-copy", longWords(), "license: MIT\nallowed-tools: Read, Grep\n") + copyText();
  both(books, "ux-copy", { "SKILL.md": copy, "references/voice.md": word("# Голос\n\nНа ты, без канцелярита.\n", "# Voice\n\nPlain words, no officialese.\n"), "logo.png": "\0png" }, 21 * DAY);
  const change = (ru: [string, string], en: [string, string]) => word(ru, en);
  const second = copy.replace(
    ...change(
      ["Одна мысль в одной фразе.", "Одна мысль в одной фразе, не длиннее двух строк."],
      ["One thought in one sentence.", "One thought in one sentence, no longer than two lines."],
    ),
  );
  books.write("yours:ux-copy", { "SKILL.md": second }, { at: earlier(9 * DAY), by: "you", note: word("Про длину фразы", "About the length of a sentence") });
  const third = second
    .replace(
      ...change(
        ["не ставь восклицательных знаков,", "не ставь восклицательных знаков и многоточий,"],
        ["do not use exclamation marks,", "do not use exclamation marks and dots,"],
      ),
    )
    .replace(
      ...change(
        ["- в макете стоит рыба;\n", "- в макете стоит рыба;\n- текст не помещается;\n"],
        ["- the mockup still has filler text;\n", "- the mockup still has filler text;\n- the text does not fit;\n"],
      ),
    );
  books.write("yours:ux-copy", { "SKILL.md": third, "references/voice.md": word("# Голос\n\nНа ты, просто.\n", "# Voice\n\nPlain words, simply.\n") }, { at: earlier(2 * DAY) });
  books.write("yours:ux-copy", { "SKILL.md": third.replace(...change(["## Чего не делать", "## Чего избегать"], ["## What not to do", "## What to avoid"])) }, { at: earlier(3 * HOUR), by: "you" });

  const walk = head("walk", word("Пройти по всем экранам и сделать снимки в обеих темах", "Go through all screens and take screenshots in both themes")) + word("# Обход\n\nОткрой каждый экран, посмотри на телефоне и на компьютере.\n", "# The walk\n\nOpen every screen, look at it on a phone and on a computer.\n");
  books.add(
    {
      id: "gorynych:walk",
      folder: "walk",
      projectId: "gorynych",
      spots: [{ path: "/Users/me/Projects/gorynych/.claude/skills/walk", programs: ["claude"], files: { "SKILL.md": walk } }],
    },
    earlier(5 * DAY),
  );

  const critique = head("design-critique", word("Разбор макета: иерархия, единообразие, удобство", "Review a mockup: hierarchy, consistency, ease of use")) + word("# Разбор\n\nСначала скажи, что работает.\n\nПотом назови три главных места, где человек запнётся.\n", "# The look\n\nFirst say what works.\n\nThen name three main places where a person will stumble.\n");
  both(books, "design-critique", { "SKILL.md": critique, "scripts/shots.sh": "#!/bin/sh\n" }, 12 * DAY);
  books.write(
    "yours:design-critique",
    { "SKILL.md": critique.replace(...change(["три главных места", "пять мест"], ["three main places", "five places"])), "scripts/shots.sh": word("#!/bin/sh\necho снимки\n", "#!/bin/sh\necho pictures\n") },
    { at: earlier(DAY), place: "/Users/me/.agents/skills/design-critique" },
  );

  const plain: [string, string][] = [
    ["release", word("Собрать выпуск: номер, список изменений, проверка установки", "Put a release together: version number, changelog, installation check")],
    ["meeting-notes", word("Конспект созвона: решения, задачи, кто и к какому дню", "Notes of a call: decisions, tasks, who and by when")],
    ["tidy", word("Прибраться в коде рядом с изменением и ничего не сломать", "Tidy up the code around a change without breaking anything")],
    ["estimate", word("Оценить задачу в часах и сказать, что в неё не входит", "Estimate a task in hours and say what is not part of it")],
    [word("plain-russian", "plain-english"), word("Переписать текст просто, без канцелярита", "Rewrite a text in plain words")],
    ["screens", "Expert guidance for responsive screens, from a phone to a wide desktop"],
  ];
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
          files: { "SKILL.md": word("Закрой ровно одну следующую итерацию плана из файла $ARGUMENTS и обнови его.\n", "Finish exactly one step of the plan, the next one in the file $ARGUMENTS, and update it.\n") },
        },
      ],
    },
    earlier(40 * DAY),
  );
  const gone = both(books, "old-board", { "SKILL.md": `${head("old-board", word("Вести старую доску задач", "Keep the old board with tasks"))}# ${word("Доска", "Board")}\n` }, 60 * DAY);
  gone.gone = gone.spots;
  gone.spots = [];
}

/** So many more, as somebody has who installs everything. */
export function manyBooks(books: Books, count: number) {
  for (let place = 1; place <= count; place += 1) {
    const programs: Provider[] = place % 3 === 0 ? ["claude"] : ["claude", "codex"];
    const words = word(
      `Приём номер ${place} из большого набора, с описанием на целую строку и ещё немного, чтобы было что обрезать`,
      `Trick number ${place} of a large set, with a description for a whole line and a little more, so that there is something to cut`,
    );
    books.add(
      {
        id: `yours:kit-${place}`,
        folder: `kit-${place}`,
        spots: [{ path: `/Users/me/.claude/skills/kit-${place}`, programs, files: { "SKILL.md": `${head(`kit-${place}`, words)}# ${word("Приём", "Trick")} ${place}\n` } }],
      },
      earlier((70 + place) * DAY),
    );
  }
}
