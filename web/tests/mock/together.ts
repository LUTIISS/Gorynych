import type { Chat, ChatEvent, Relay, Role, Rule, Skill } from "../../src/api/types.ts";
import { word } from "./language.ts";

/** The parts everybody begins with, as in crates/core/src/roles.rs. Their words are shorter here. */
export const firstRoles = (): Role[] => [
  {
    id: "maker",
    name: word("Исполнитель", "Builder"),
    mode: "auto",
    words: word("Доводи задачу до конца сам: прочитай код вокруг, сделай, проверь запуском и тестами. Не расширяй задачу.", "Finish the task on your own: read the code around it, do the work, check it by running it and with tests. Do not expand the task."),
  },
  {
    id: "checker",
    name: word("Проверяющий", "Reviewer"),
    mode: "auto",
    words: word("Проверяй чужую работу и ничего не правь сам. Смотри на дело, а не на слова о нём.", "Review the work of the others and change nothing yourself. Look at the work, not at what is said about it."),
  },
  {
    id: "planner",
    name: word("Планировщик", "Planner"),
    mode: "plan",
    words: word("Разбирайся и предлагай, файлов не меняй. Начни с цели одной фразой.", "Look into it and propose, but change no files. Start with the goal in one sentence."),
  },
  {
    id: "designer",
    name: word("Дизайнер", "Designer"),
    mode: "auto",
    words: word("Отвечай за то, что видит и делает человек: путь, иерархию, тексты, все состояния экрана.", "You are responsible for what a person sees and does: the flow, the hierarchy, the words, every state of the screen."),
  },
];

const skill = (name: string, description: string, from: Skill["from"], more: Partial<Skill> = {}): Skill => ({
  name,
  description,
  from,
  only: [],
  ...more,
});

/** What lies in the folders of a person who has collected some, the nearest first, and what the programs bring. */
export const someSkills = (): Skill[] => [
  skill("release", word("Собрать версию: номер, список изменений, проверка установки", "Put a release together: version number, changelog, installation check"), "project", { hint: word("<версия>", "<version>") }),
  skill("walk", word("Пройти по всем экранам и сделать снимки", "Go through all screens and take screenshots"), "project"),
  skill("ux-copy", word("Написать или проверить тексты интерфейса: кнопки, ошибки, пустые состояния", "Write or check interface text: buttons, errors, empty states"), "yours", {
    hint: word("<экран или текст>", "<screen or text>"),
  }),
  skill("design-critique", word("Разбор макета: иерархия, единообразие, удобство", "Review a mockup: hierarchy, consistency, ease of use"), "yours", { hint: word("<снимок или ссылка>", "<picture or link>") }),
  skill("geist", "Expert guidance for Geist, Vercel's default typography system", "yours"),
  skill("goal", word("Закрыть ровно одну следующую итерацию плана", "Finish exactly one step of the plan, the next one"), "yours", { hint: word("<файл цели>", "<file with the goal>") }),
  skill("compact", word("Сжать разговор: коротко пересказать начало и освободить память", "Compact the conversation: sum up its beginning and free up memory"), "program", { hint: word("что сохранить", "what to keep") }),
  skill("code-review", "Review the current diff for correctness bugs", "program", {
    hint: "[low|medium|high]",
    only: ["claude"],
  }),
  skill("security-review", "Complete a security review of the pending changes on the current branch", "program", {
    only: ["claude"],
  }),
];

/** As many as a person has who installs everything. */
export const manySkills = (): Skill[] => [
  ...someSkills(),
  ...Array.from({ length: 90 }, (_, place) =>
    skill(`kit-${place + 1}`, word(
        `Приём номер ${place + 1} из большого набора, с описанием на целую строку и ещё немного`,
        `Trick number ${place + 1} of a large set, with a description for a whole line and a little more`,
      ), "yours"),
  ),
];

/** The last line that is a verdict. Written apart from the page's own way, so that a mistake there is not repeated here. */
function saysAgain(answers: string[]): boolean {
  const verdicts = answers.join("\n").split("\n").flatMap((line) => {
    const words = line.toLowerCase().replaceAll(/[^a-zа-яё ]/g, "").trim();
    if (words.length >= 60) return [];
    return /^(принято|approved)/.test(words) ? [false] : /^(доработать|changes requested)/.test(words) ? [true] : [];
  });
  return verdicts.at(-1) ?? false;
}

/** What follows from the end of an answer to the message `said`, as `what_follows` in crates/core/src/relay.rs. */
export function whatFollows(chat: Chat, events: ChatEvent[], memberId: string, said: ChatEvent): Relay | undefined {
  const { check } = chat;
  if (!check || chat.deletedAt) return undefined;
  const since = events.filter((event) => event.chatId === chat.id && event.seq > said.seq);
  if (since.some(({ body }) => body.kind === "user")) return undefined;
  const { body } = said;
  if (memberId === check.by) {
    if (body.kind !== "relay" || body.what !== "check") return undefined;
    const answers = since.flatMap((event) =>
      event.memberId === memberId && event.body.kind === "answer" ? [event.body.text] : [],
    );
    if (!saysAgain(answers) || body.round >= check.rounds) return undefined;
    const text = "<fix>\nYour work has been checked, and something was found.\n</fix>";
    return { kind: "relay", what: "fix", text, to: body.of, of: [memberId], round: body.round, rounds: check.rounds };
  }
  if (body.kind !== "user" && !(body.kind === "relay" && body.what === "fix")) return undefined;
  const round = body.kind === "relay" ? body.round + 1 : 1;
  const authors = body.to.filter((id) => id !== check.by);
  const ends = authors.map((id) => since.findLast((event) => event.memberId === id && event.body.kind === "turn")?.body);
  const statuses = ends.map((end) => (end?.kind === "turn" ? end.status : undefined));
  const isOver = !statuses.includes(undefined) && statuses.includes("done") && !statuses.includes("stopped");
  if (!isOver || round > check.rounds) return undefined;
  const text = "<check>\nThe others are done with their task. Check the work, and change nothing yourself.\n</check>";
  return { kind: "relay", what: "check", text, to: [check.by], of: authors, round, rounds: check.rounds };
}

/** The first moment after `now` that the rule names. */
export function nextTime(rule: Rule, now = new Date()): string {
  if (rule.kind === "every") return new Date(now.getTime() + rule.minutes * 60_000).toISOString();
  const [hours = 0, minutes = 0] = rule.time.split(":").map(Number);
  for (let ahead = 0; ; ahead += 1) {
    const moment = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, hours, minutes);
    if (moment > now && rule.days.includes(moment.getDay() || 7)) return moment.toISOString();
  }
}
